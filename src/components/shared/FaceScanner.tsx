/**
 * FaceScanner Component
 * Camera component with real-time face detection for enrollment and verification
 *
 * SECURITY NOTES:
 * - This component ONLY handles detection and descriptor extraction
 * - ALL matching is done SERVER-SIDE - never trust client-side matching
 * - Descriptors are sent to the server for verification
 */

'use client';

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useFaceRecognition } from '@/hooks/useFaceRecognition';
import type { FaceDetectionResult } from '@/types';
import {
  BlinkDetector,
  dualEyeEAR,
  estimateYaw,
  type Point2D,
} from '@/lib/face-liveness';

/**
 * Liveness defaults to ON in 'verify' mode, OFF in 'enroll' mode.
 * Emergency disable via NEXT_PUBLIC_FACE_LIVENESS_REQUIRED=false.
 */
type CameraFacing = 'user' | 'environment';

const round2 = (n: number) => Math.round(n * 100) / 100;
const FACING_STORAGE_KEY = 'gk-face-camera';

function readSavedFacing(fallback: CameraFacing): CameraFacing {
  try {
    const saved = window.localStorage.getItem(FACING_STORAGE_KEY);
    return saved === 'user' || saved === 'environment' ? saved : fallback;
  } catch {
    return fallback;
  }
}

const LIVENESS_DISABLED_VIA_ENV =
  process.env.NEXT_PUBLIC_FACE_LIVENESS_REQUIRED === 'false';

export interface FaceScannerError {
  code:
    | 'CAMERA_DENIED'
    | 'NO_FACE'
    | 'MULTIPLE_FACES'
    | 'MODEL_LOAD_FAILED'
    | 'LOW_QUALITY'
    | 'SERVER_VERIFY_FAILED';
  message: string;
}

export interface FaceScannerProps {
  /** Mode of operation */
  mode: 'enroll' | 'verify';
  /** Callback when a face is detected with sufficient quality */
  onFaceDetected: (result: FaceDetectionResult) => void;
  /** Callback on error */
  onError: (error: FaceScannerError) => void;
  /** Minimum quality score for callback (0-1, default 0.6) */
  minQualityScore?: number;
  /** Show debug information */
  showDebug?: boolean;
  /** Whether scanning is enabled */
  enabled?: boolean;
  /**
   * Whether to require a detected blink before firing onFaceDetected.
   * Defaults: true in verify mode, false in enroll mode. Can be force-disabled
   * globally via NEXT_PUBLIC_FACE_LIVENESS_REQUIRED=false.
   */
  requireLiveness?: boolean;
}

/**
 * FaceScanner - Camera component with real-time face detection
 *
 * @example
 * <FaceScanner
 *   mode="verify"
 *   onFaceDetected={(result) => {
 *     // Send to server for verification
 *     verifyFace(studentId, result.descriptor);
 *   }}
 *   onError={(err) => console.error(err)}
 * />
 */
export function FaceScanner({
  mode,
  onFaceDetected,
  onError,
  minQualityScore = 0.6,
  showDebug = false,
  enabled = true,
  requireLiveness,
}: FaceScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number | null>(null);
  const lastDetectionRef = useRef<number>(0);
  const cameraStartingRef = useRef(false);
  const canvasDimsRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const blinkDetectorRef = useRef<BlinkDetector>(new BlinkDetector());
  /**
   * Recent head-turn readings. Children often blink too fast or not on
   * cue, so a small turn away and back also counts as a live face.
   */
  const yawHistoryRef = useRef<{ yaw: number; at: number }[]>([]);

  // Resolve liveness requirement: explicit prop > mode default. Env can force-off.
  const livenessRequired =
    !LIVENESS_DISABLED_VIA_ENV && (requireLiveness ?? mode === 'verify');

  const [cameraReady, setCameraReady] = useState(false);
  /**
   * Which camera to use. A teacher checking a child in points the phone at
   * the child, so check-in starts on the back camera; set-up starts on the
   * front. The last choice is remembered on this device.
   */
  const [facing, setFacing] = useState<CameraFacing>(() =>
    readSavedFacing(mode === 'verify' ? 'environment' : 'user')
  );
  const [hasTwoCameras, setHasTwoCameras] = useState(false);
  /** The camera's own shape, so the frame shows the whole picture. */
  const [videoAspect, setVideoAspect] = useState<string | null>(null);
  const [currentDetection, setCurrentDetection] =
    useState<FaceDetectionResult | null>(null);
  const [statusMessage, setStatusMessage] = useState('Initializing...');
  /** False until the first picture has been checked for a face. */
  const [firstFrameDone, setFirstFrameDone] = useState(false);
  const firstFrameDoneRef = useRef(false);
  const [, setLivenessState] = useState(!livenessRequired);

  // The detection loop reads these through refs, so it always sees the
  // latest values. (It used to capture them in a closure: an in-flight frame
  // kept running the old loop with the old values, so a blink or a new
  // capture step could be ignored and the scanner looked stuck.)
  const livenessRef = useRef(!livenessRequired);
  const setLivenessSatisfied = useCallback((value: boolean) => {
    livenessRef.current = value;
    setLivenessState(value);
  }, []);
  const onFaceDetectedRef = useRef(onFaceDetected);
  onFaceDetectedRef.current = onFaceDetected;
  const minQualityRef = useRef(minQualityScore);
  minQualityRef.current = minQualityScore;
  /** Each start of the loop gets a number; an older loop stops itself. */
  const loopGenRef = useRef(0);
  /** Frames in a row with no face; a moment's miss (turning the head) is fine. */
  const missedFramesRef = useRef(0);
  const detectionErrorReportedRef = useRef(false);
  /**
   * Running counts for the periodic report: how often a face was found,
   * how good it was, how big, and whether it was ever passed on.
   */
  const statsRef = useRef({
    since: Date.now(),
    frames: 0,
    faces: 0,
    passed: 0,
    qualitySum: 0,
    shareSum: 0,
    belowQuality: 0,
    waitingForLiveness: 0,
    earMin: Infinity,
    earMax: -Infinity,
    yawMin: Infinity,
    yawMax: -Infinity,
  });

  // Memoize error handler to prevent infinite re-render loop.
  // Without this, a new function reference is created every render,
  // causing loadModels in useFaceRecognition to be recreated,
  // which triggers the initialization useEffect to re-fire continuously.
  const handleModelError = useCallback(
    (err: Error) => {
      onError({
        code: 'MODEL_LOAD_FAILED',
        message: err.message,
      });
    },
    [onError]
  );

  const {
    isLoading,
    isReady,
    error,
    loadProgress,
    loadModels,
    detectFace,
    assessQuality,
  } = useFaceRecognition({
    onError: handleModelError,
  });

  /**
   * Tells the server, without any image or face data, what state the camera
   * is in when no face has been found for a while, so problems on a phone
   * show up in the logs.
   */
  const reportScannerState = useCallback(
    (reason: string, extra?: Record<string, unknown>) => {
      try {
        const video = videoRef.current;
        const track = streamRef.current?.getVideoTracks()[0];
        const settings = track?.getSettings();
        void fetch('/api/client-diagnostics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            area: 'face-scanner',
            reason,
            mode,
            video: video
              ? {
                  w: video.videoWidth,
                  h: video.videoHeight,
                  readyState: video.readyState,
                  paused: video.paused,
                  clientW: video.clientWidth,
                  clientH: video.clientHeight,
                }
              : null,
            track: track
              ? {
                  readyState: track.readyState,
                  muted: track.muted,
                  enabled: track.enabled,
                  width: settings?.width,
                  height: settings?.height,
                  frameRate: settings?.frameRate,
                }
              : null,
            ...extra,
          }),
        }).catch(() => undefined);
      } catch {
        // diagnostics must never break the scanner
      }
    },
    [mode]
  );

  const markCameraReady = useCallback(() => {
    const video = videoRef.current;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      setVideoAspect(`${video.videoWidth} / ${video.videoHeight}`);
    }
    setCameraReady(true);
    setStatusMessage('Camera ready');
  }, []);

  // Start camera (with re-entrancy guard to prevent concurrent getUserMedia calls)
  const startCamera = useCallback(async () => {
    if (cameraStartingRef.current) {
      return;
    }
    cameraStartingRef.current = true;
    try {
      setStatusMessage('Requesting camera access...');

      // Check for secure context (HTTPS) - required on mobile browsers
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        onError({
          code: 'CAMERA_DENIED',
          message:
            window.isSecureContext === false
              ? 'Camera requires a secure connection (HTTPS). Please access this page over HTTPS.'
              : 'Camera API not available on this browser. Please use a modern browser like Chrome, Safari, or Firefox.',
        });
        return;
      }

      // Use flexible constraints that work across mobile devices
      // Avoid fixed dimensions that some mobile cameras can't satisfy
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 640, min: 320 },
          height: { ideal: 480, min: 240 },
        },
        audio: false,
      });

      streamRef.current = stream;

      if (videoRef.current) {
        // Set webkit-playsinline for older iOS Safari (enables inline video)
        videoRef.current.setAttribute('webkit-playsinline', 'true');
        videoRef.current.srcObject = stream;

        // Start playback first: iOS may not load the stream's metadata until
        // the video plays, so waiting for metadata before play() could hang
        // until the timeout while the picture was already showing.
        const video = videoRef.current;
        video.play().catch(() => undefined);
        await new Promise<void>((resolve, reject) => {
          const started = Date.now();
          const poll = setInterval(() => {
            if (video.videoWidth > 0) {
              clearInterval(poll);
              resolve();
            } else if (Date.now() - started > 10000) {
              clearInterval(poll);
              reject(new Error('Camera stream timed out. Please try again.'));
            }
          }, 100);
        });
        markCameraReady();
      }
    } catch (err) {
      console.error('[FaceScanner] Camera error:', err);

      const errorMessage = err instanceof Error ? err.message : String(err);
      let userMessage = 'Camera access denied. Please allow camera access.';

      if (
        errorMessage.includes('NotAllowedError') ||
        errorMessage.includes('Permission')
      ) {
        userMessage =
          'Camera permission denied. Please allow camera access in your browser settings and reload the page.';
      } else if (errorMessage.includes('NotFoundError')) {
        userMessage = 'No camera found on this device.';
      } else if (
        errorMessage.includes('NotReadableError') ||
        errorMessage.includes('TrackStartError')
      ) {
        userMessage =
          'Camera is in use by another app. Please close other apps using the camera and try again.';
      } else if (errorMessage.includes('OverconstrainedError')) {
        userMessage =
          'Camera does not support the required settings. Please try a different device.';
      } else if (errorMessage.includes('timed out')) {
        userMessage = errorMessage;
      }

      onError({
        code: 'CAMERA_DENIED',
        message: userMessage,
      });
    } finally {
      cameraStartingRef.current = false;
    }
  }, [onError, facing]);

  // Stop camera
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    setCameraReady(false);
  }, []);

  // Offer the switch only on devices with more than one camera.
  useEffect(() => {
    if (!cameraReady || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    navigator.mediaDevices
      .enumerateDevices()
      .then(devices =>
        setHasTwoCameras(
          devices.filter(d => d.kind === 'videoinput').length > 1
        )
      )
      .catch(() => undefined);
  }, [cameraReady]);

  const switchCamera = useCallback(() => {
    const next: CameraFacing = facing === 'user' ? 'environment' : 'user';
    try {
      window.localStorage.setItem(FACING_STORAGE_KEY, next);
    } catch {
      // storage unavailable: the choice lasts for this visit only
    }
    // startCamera depends on `facing`, so the start-up effect stops the
    // current camera and opens the other one.
    setFacing(next);
  }, [facing]);

  // Detection loop
  const runDetection = useCallback(
    async (gen: number = ++loopGenRef.current) => {
      if (gen !== loopGenRef.current) {
        return; // a newer loop has taken over
      }
      if (!videoRef.current || !canvasRef.current || !isReady || !enabled) {
        return;
      }
      const next = () => {
        if (gen === loopGenRef.current) {
          animationRef.current = requestAnimationFrame(
            () => void runDetection(gen)
          );
        }
      };

      const now = Date.now();
      // Throttle detection to every 200ms for performance
      if (now - lastDetectionRef.current < 100) {
        next();
        return;
      }
      lastDetectionRef.current = now;

      // iOS can pause an inline camera video (for example when a dialog opens
      // over it); a paused video keeps showing its last frame but gives
      // nothing new to detect.
      if (videoRef.current.paused) {
        videoRef.current.play().catch(() => undefined);
      }

      try {
        // Until the blink or head turn is seen, skip the descriptor: frames
        // come about twice as often, so a quick blink is less likely to fall
        // between two of them. Nothing is passed on in that time anyway.
        const waitingForLiveness = livenessRequired && !livenessRef.current;
        const detection = await detectFace(videoRef.current, {
          withDescriptor: !waitingForLiveness,
        });
        // The scanner may have closed (for example after a match) or a
        // newer loop taken over while this frame was being read.
        if (
          gen !== loopGenRef.current ||
          !videoRef.current ||
          !canvasRef.current
        ) {
          return;
        }
        if (!firstFrameDoneRef.current) {
          firstFrameDoneRef.current = true;
          setFirstFrameDone(true);
        }
        const stats = statsRef.current;
        stats.frames += 1;
        if (Date.now() - stats.since > 6000) {
          // Every 6 seconds of scanning, report what the scanner has seen.
          reportScannerState('stats', {
            frames: stats.frames,
            faces: stats.faces,
            passed: stats.passed,
            avgQuality: stats.faces
              ? Math.round((stats.qualitySum / stats.faces) * 100) / 100
              : null,
            avgFaceShare: stats.faces
              ? Math.round((stats.shareSum / stats.faces) * 100) / 100
              : null,
            belowQuality: stats.belowQuality,
            waitingForLiveness: stats.waitingForLiveness,
            minQuality: minQualityRef.current,
            facing,
            // Eye openness and head turn seen, to tune the blink and turn
            // checks (numbers only, no picture).
            ear: Number.isFinite(stats.earMin)
              ? [round2(stats.earMin), round2(stats.earMax)]
              : null,
            yaw: Number.isFinite(stats.yawMin)
              ? [round2(stats.yawMin), round2(stats.yawMax)]
              : null,
          });
          statsRef.current = {
            since: Date.now(),
            frames: 0,
            faces: 0,
            passed: 0,
            qualitySum: 0,
            shareSum: 0,
            belowQuality: 0,
            waitingForLiveness: 0,
            earMin: Infinity,
            earMax: -Infinity,
            yawMin: Infinity,
            yawMax: -Infinity,
          };
        }
        setCurrentDetection(detection);

        // Draw detection box
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (ctx && videoRef.current) {
          // Only reassign canvas dimensions when they change.
          // On iOS WebKit, each reassignment tears down and recreates the
          // 2D context, causing a memory leak when done every 200ms.
          const vw = videoRef.current.videoWidth;
          const vh = videoRef.current.videoHeight;
          if (
            canvasDimsRef.current.w !== vw ||
            canvasDimsRef.current.h !== vh
          ) {
            canvas.width = vw;
            canvas.height = vh;
            canvasDimsRef.current = { w: vw, h: vh };
          }
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          if (detection) {
            const { boundingBox, qualityScore } = detection;
            const quality = assessQuality(qualityScore, detection);

            // Draw face box
            ctx.strokeStyle =
              quality.level === 'excellent' || quality.level === 'good'
                ? '#22c55e'
                : quality.level === 'fair'
                  ? '#eab308'
                  : '#ef4444';
            ctx.lineWidth = 3;
            ctx.strokeRect(
              boundingBox.x,
              boundingBox.y,
              boundingBox.width,
              boundingBox.height
            );

            // Liveness: feed eye landmarks to the blink detector.
            if (livenessRequired && detection.landmarks) {
              const positions = (
                detection.landmarks as { positions?: Point2D[] }
              ).positions;
              const ear = positions ? dualEyeEAR(positions) : null;
              if (ear !== null) {
                const st = statsRef.current;
                st.earMin = Math.min(st.earMin, ear);
                st.earMax = Math.max(st.earMax, ear);
              }
              if (blinkDetectorRef.current.push(ear)) {
                setLivenessSatisfied(true);
              }
              // Or: head turned at least a little to one side and back to
              // the middle within about two seconds.
              const yaw = positions ? estimateYaw(positions) : null;
              if (yaw !== null) {
                const st = statsRef.current;
                st.yawMin = Math.min(st.yawMin, yaw);
                st.yawMax = Math.max(st.yawMax, yaw);
              }
              if (yaw !== null && !livenessRef.current) {
                const recent = [
                  ...yawHistoryRef.current.filter(h => now - h.at < 2000),
                  { yaw, at: now },
                ];
                yawHistoryRef.current = recent;
                // Measured from where the head started, not from straight
                // ahead: a phone held a little to one side makes "facing
                // the camera" read as slightly turned.
                const start = recent[0]?.yaw ?? yaw;
                const furthest = Math.max(
                  ...recent.map(h => Math.abs(h.yaw - start))
                );
                if (furthest >= 0.06 && Math.abs(yaw - start) <= 0.03) {
                  setLivenessSatisfied(true);
                  yawHistoryRef.current = [];
                }
              }
            }

            const statsFrameWidth = videoRef.current?.videoWidth || 0;
            const faceShare = statsFrameWidth
              ? detection.boundingBox.width / statsFrameWidth
              : 0.4;
            missedFramesRef.current = 0;
            const stats = statsRef.current;
            stats.faces += 1;
            stats.qualitySum += qualityScore;
            stats.shareSum += faceShare;
            if (qualityScore < minQualityRef.current) {
              stats.belowQuality += 1;
            }
            if (livenessRequired && !livenessRef.current) {
              stats.waitingForLiveness += 1;
            }

            // Distance hint: how much of the picture's width the face takes.
            const distanceHint =
              faceShare > 0.6
                ? 'Too close – move the phone back a little'
                : faceShare < 0.2
                  ? 'Too far – move the phone a little closer'
                  : null;

            // Update status — distance first, then liveness, then quality.
            if (distanceHint) {
              setStatusMessage(distanceHint);
            } else if (livenessRequired && !livenessRef.current) {
              setStatusMessage(
                'Blink slowly, or turn your head a little and back'
              );
            } else {
              setStatusMessage(quality.message);
            }

            // Callback only when quality is sufficient AND liveness was satisfied.
            // A quick frame (taken while waiting for the blink) has no
            // descriptor, so it is never passed on.
            if (
              detection.descriptor.length > 0 &&
              qualityScore >= minQualityRef.current &&
              (livenessRef.current || !livenessRequired)
            ) {
              statsRef.current.passed += 1;
              onFaceDetectedRef.current(detection);
            }
          } else {
            // A face very close to the lens (head or chin cut off) is the
            // usual reason no face is found while one is plainly on screen.
            setStatusMessage(
              missedFramesRef.current < 10
                ? 'Looking for a face…'
                : 'Can’t find a face – hold the phone further away so the whole head fits in the oval'
            );
            // Face gone for over a second → require a fresh blink, so a blink
            // by one person cannot vouch for whoever appears next. A frame or
            // two lost while the head turns does not count.
            missedFramesRef.current += 1;
            if (missedFramesRef.current === 25) {
              reportScannerState('no-face-5s');
            }
            if (livenessRequired) {
              blinkDetectorRef.current.push(null);
              yawHistoryRef.current = [];
              if (missedFramesRef.current >= 6 && livenessRef.current) {
                setLivenessSatisfied(false);
              }
            }
          }
        }
      } catch (err) {
        console.error('[FaceScanner] Detection error:', err);
        if (!detectionErrorReportedRef.current) {
          detectionErrorReportedRef.current = true;
          reportScannerState('detection-error', {
            message:
              err instanceof Error ? err.message.slice(0, 200) : 'unknown',
          });
        }
      }

      // Continue loop
      next();
    },
    [
      isReady,
      enabled,
      detectFace,
      assessQuality,
      livenessRequired,
      setLivenessSatisfied,
    ]
  );

  // Initialize: load models first, then start camera.
  // Uses cancellation flag to prevent starting camera if component
  // unmounted or effect was cleaned up during model loading.
  useEffect(() => {
    let cancelled = false;

    if (enabled) {
      const init = async () => {
        await loadModels();
        if (!cancelled) {
          await startCamera();
        }
      };
      init().catch(err => {
        if (!cancelled) {
          console.error('[FaceScanner] Initialization failed:', err);
        }
      });
    }

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [enabled, loadModels, startCamera, stopCamera]);

  // Watchdog: frames are arriving but the camera was never marked ready
  // (a start that stalled or was interrupted) – mark it ready now.
  useEffect(() => {
    if (!enabled || cameraReady) {
      return;
    }
    const timer = setInterval(() => {
      const video = videoRef.current;
      const live = streamRef.current
        ?.getTracks()
        .some(track => track.readyState === 'live');
      if (video && live && video.videoWidth > 0) {
        markCameraReady();
      }
    }, 700);
    return () => clearInterval(timer);
  }, [enabled, cameraReady, markCameraReady]);

  // Start detection when ready
  useEffect(() => {
    if (cameraReady && isReady && enabled) {
      // Count the report's six seconds from when scanning starts, not from
      // when the screen opened (model loading and camera start-up).
      statsRef.current.since = Date.now();
      if (!firstFrameDoneRef.current) {
        setStatusMessage('Starting face detection…');
      }
      runDetection();
    }

    return () => {
      loopGenRef.current += 1; // stop any frame still in flight
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [cameraReady, isReady, enabled, runDetection]);

  // Handle page visibility changes (iOS PWA background/foreground).
  // iOS Safari kills the MediaStream when the PWA is backgrounded.
  // When the user returns, we detect the dead stream and restart the camera.
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        // Pause detection loop when backgrounded (saves battery)
        loopGenRef.current += 1;
        if (animationRef.current) {
          cancelAnimationFrame(animationRef.current);
          animationRef.current = null;
        }
      } else if (document.visibilityState === 'visible' && enabled) {
        // Check if stream tracks are still alive (iOS kills them on background)
        const stream = streamRef.current;
        const tracksAlive = stream
          ?.getTracks()
          .some(t => t.readyState === 'live');

        if (!tracksAlive && cameraReady) {
          // Stream died while backgrounded — restart camera
          stopCamera();
          startCamera();
        } else if (isReady && cameraReady) {
          // Stream still alive — resume detection loop
          runDetection();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enabled, cameraReady, isReady, stopCamera, startCamera, runDetection]);

  // Quality assessment for current detection
  const quality = assessQuality(
    currentDetection?.qualityScore ?? 0,
    currentDetection
  );
  // "Poor" is only shown for a face that was found and is poor. Before the
  // first check, or while no face is in view, say so plainly instead.
  const qualityLabel = !firstFrameDone
    ? 'Starting…'
    : !currentDetection
      ? 'No face yet'
      : quality.level.charAt(0).toUpperCase() + quality.level.slice(1);
  const qualityMessage = !firstFrameDone
    ? 'Getting the face detector ready – this takes a moment the first time.'
    : quality.message;

  const mirrorStyle =
    facing === 'user' ? { transform: 'scaleX(-1)' } : undefined;

  return (
    <div className="relative w-full max-w-lg mx-auto">
      {/* Loading State */}
      <AnimatePresence>
        {isLoading && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-neutral-900/80 flex flex-col items-center justify-center z-20 rounded-xl"
          >
            <div className="text-white text-center">
              <div className="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
              <p className="font-medium">Loading face detection...</p>
              <p className="text-sm text-neutral-400 mt-1">
                {Math.round(loadProgress)}%
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Error State */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-4">
          <p className="text-red-700 text-sm">{error}</p>
          <button
            onClick={loadModels}
            className="mt-2 text-sm text-red-600 underline"
          >
            Try again
          </button>
        </div>
      )}

      {/* Video Container */}
      {/* The front camera is shown mirrored, like a mirror; the back camera
          is shown as it is. */}
      <div
        className="relative mx-auto aspect-[4/3] max-h-[60vh] max-w-full bg-neutral-900 rounded-xl overflow-hidden"
        style={videoAspect ? { aspectRatio: videoAspect } : undefined}
      >
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover"
          style={mirrorStyle}
        />
        {/* Same mirroring and cropping as the video, so the box sits on the face. */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full object-cover"
          style={mirrorStyle}
        />

        {hasTwoCameras && (
          <button
            type="button"
            onClick={switchCamera}
            disabled={!cameraReady}
            className="absolute right-3 top-3 z-10 rounded-full bg-black/60 px-3 py-2 text-sm font-medium text-white backdrop-blur disabled:opacity-50"
            aria-label={
              facing === 'user'
                ? 'Switch to the back camera'
                : 'Switch to the front camera'
            }
          >
            🔄 {facing === 'user' ? 'Back camera' : 'Front camera'}
          </button>
        )}

        {/* Scan Guide Overlay */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute inset-0 flex items-center justify-center">
            {/* Sized so a head inside it is far enough from the lens for
                the face detector (it misses faces that fill the frame). */}
            <div className="h-[58%] w-[46%] border-2 border-dashed border-white/50 rounded-full" />
          </div>
        </div>

        {/* Status Bar */}
        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <div
                className={`w-3 h-3 rounded-full ${
                  quality.level === 'excellent'
                    ? 'bg-green-500'
                    : quality.level === 'good'
                      ? 'bg-green-400'
                      : quality.level === 'fair'
                        ? 'bg-yellow-500'
                        : 'bg-red-500'
                } ${currentDetection ? 'animate-pulse' : ''}`}
              />
              <span className="text-white text-sm">{statusMessage}</span>
            </div>
            {currentDetection && (
              <span className="text-white/80 text-xs">
                {Math.round((currentDetection.qualityScore ?? 0) * 100)}%
                quality
              </span>
            )}
          </div>
        </div>

        {/* Mode Badge */}
        <div className="absolute top-4 left-4">
          <span
            className={`px-3 py-1 rounded-full text-xs font-medium ${
              mode === 'enroll'
                ? 'bg-blue-500 text-white'
                : 'bg-purple-500 text-white'
            }`}
          >
            {mode === 'enroll' ? 'Enrollment' : 'Verification'}
          </span>
        </div>
      </div>

      {/* Quality Indicator */}
      <div className="mt-4 p-4 bg-neutral-50 rounded-xl">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-neutral-700">
            Face Quality
          </span>
          <span
            className={`text-sm font-medium ${
              !currentDetection
                ? 'text-neutral-500'
                : quality.level === 'excellent'
                  ? 'text-green-600'
                  : quality.level === 'good'
                    ? 'text-green-500'
                    : quality.level === 'fair'
                      ? 'text-yellow-600'
                      : 'text-red-600'
            }`}
          >
            {qualityLabel}
          </span>
        </div>
        <div className="h-2 bg-neutral-200 rounded-full overflow-hidden">
          <motion.div
            className={`h-full ${
              quality.level === 'excellent'
                ? 'bg-green-500'
                : quality.level === 'good'
                  ? 'bg-green-400'
                  : quality.level === 'fair'
                    ? 'bg-yellow-500'
                    : 'bg-red-500'
            }`}
            initial={{ width: 0 }}
            animate={{
              width: `${(currentDetection?.qualityScore ?? 0) * 100}%`,
            }}
            transition={{ duration: 0.3 }}
          />
        </div>
        <p className="text-xs text-neutral-500 mt-2">{qualityMessage}</p>
      </div>

      {/* Debug Info */}
      {showDebug && currentDetection && (
        <div className="mt-4 p-4 bg-neutral-100 rounded-xl text-xs font-mono">
          <pre>
            {JSON.stringify(
              {
                boundingBox: currentDetection.boundingBox,
                qualityScore: currentDetection.qualityScore,
                descriptorLength: currentDetection.descriptor.length,
              },
              null,
              2
            )}
          </pre>
        </div>
      )}
    </div>
  );
}
