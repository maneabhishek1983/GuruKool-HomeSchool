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
import { Check, RefreshCw } from 'lucide-react';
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
  const [livenessDone, setLivenessState] = useState(!livenessRequired);

  /**
   * Where the face box should be (from the last detection) and where it is
   * drawn now. A separate animation loop glides the drawn box towards the
   * target at screen rate, so it follows the face smoothly instead of
   * jumping each time a detection lands (a few times a second).
   */
  const targetBoxRef = useRef<{
    x: number;
    y: number;
    w: number;
    h: number;
    color: string;
  } | null>(null);
  const drawnBoxRef = useRef<{
    x: number;
    y: number;
    w: number;
    h: number;
    color: string;
    alpha: number;
  } | null>(null);

  /**
   * Status text that holds still: a new message replaces the shown one only
   * after it has been up for 700 ms, so hints do not flicker frame to frame.
   */
  const shownStatusRef = useRef({ text: 'Initializing...', at: 0 });
  const showStatus = useCallback((text: string, force = false) => {
    const now = Date.now();
    const shown = shownStatusRef.current;
    if (text === shown.text) {
      return;
    }
    if (!force && now - shown.at < 700) {
      return;
    }
    shownStatusRef.current = { text, at: now };
    setStatusMessage(text);
  }, []);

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
    showStatus('Camera ready', true);
  }, []);

  // Start camera (with re-entrancy guard to prevent concurrent getUserMedia calls)
  const startCamera = useCallback(async () => {
    if (cameraStartingRef.current) {
      return;
    }
    cameraStartingRef.current = true;
    try {
      showStatus('Opening the camera…', true);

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
          if (detection) {
            const { boundingBox, qualityScore } = detection;
            const quality = assessQuality(qualityScore, detection);

            // Where the face box should glide to (drawn by the animation
            // loop): white while the picture is not good enough, marigold
            // while waiting for the blink, green when ready.
            targetBoxRef.current = {
              x: boundingBox.x,
              y: boundingBox.y,
              w: boundingBox.width,
              h: boundingBox.height,
              color:
                qualityScore < minQualityRef.current
                  ? '#FFFFFF'
                  : livenessRequired && !livenessRef.current
                    ? '#E8A317'
                    : '#22C55E',
            };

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
              showStatus(distanceHint);
            } else if (livenessRequired && !livenessRef.current) {
              showStatus('Blink slowly, or turn your head a little and back');
            } else if (qualityScore >= minQualityRef.current) {
              showStatus('Keep still…');
            } else {
              showStatus(quality.message);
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
            targetBoxRef.current = null;
            // A face very close to the lens (head or chin cut off) is the
            // usual reason no face is found while one is plainly on screen.
            showStatus(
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
        showStatus('Starting face detection…', true);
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

  // Draw the face box at screen rate, gliding towards the latest detection
  // and fading in and out, as rounded corner marks rather than a rectangle.
  useEffect(() => {
    if (!cameraReady) {
      return;
    }
    let frame = 0;
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const follow = reduceMotion ? 1 : 0.3;

    const draw = () => {
      frame = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !canvas.width) {
        return;
      }
      const target = targetBoxRef.current;
      let box = drawnBoxRef.current;
      if (target) {
        if (!box) {
          box = { ...target, alpha: reduceMotion ? 1 : 0 };
        } else {
          box.x += (target.x - box.x) * follow;
          box.y += (target.y - box.y) * follow;
          box.w += (target.w - box.w) * follow;
          box.h += (target.h - box.h) * follow;
          box.color = target.color;
          box.alpha = Math.min(1, box.alpha + 0.15);
        }
      } else if (box) {
        box.alpha -= 0.12;
        if (box.alpha <= 0) {
          box = null;
        }
      }
      drawnBoxRef.current = box;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!box) {
        return;
      }
      // A little room around the face, then a corner mark at each corner.
      const pad = box.w * 0.08;
      const x = box.x - pad;
      const y = box.y - pad * 1.4;
      const w = box.w + pad * 2;
      const h = box.h + pad * 2.4;
      const len = Math.min(w, h) * 0.24;
      const r = Math.min(w, h) * 0.08;
      ctx.globalAlpha = Math.max(0, box.alpha);
      ctx.strokeStyle = box.color;
      ctx.lineWidth = Math.max(3, w * 0.022);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      // top left
      ctx.moveTo(x, y + len);
      ctx.arcTo(x, y, x + len, y, r);
      ctx.lineTo(x + len, y);
      // top right
      ctx.moveTo(x + w - len, y);
      ctx.arcTo(x + w, y, x + w, y + len, r);
      ctx.lineTo(x + w, y + len);
      // bottom right
      ctx.moveTo(x + w, y + h - len);
      ctx.arcTo(x + w, y + h, x + w - len, y + h, r);
      ctx.lineTo(x + w - len, y + h);
      // bottom left
      ctx.moveTo(x + len, y + h);
      ctx.arcTo(x, y + h, x, y + h - len, r);
      ctx.lineTo(x, y + h - len);
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [cameraReady]);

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
  const faceOk =
    !!currentDetection &&
    (currentDetection.qualityScore ?? 0) >= minQualityScore;

  /** The guide oval and status dot follow the step the person is on. */
  const guide: 'search' | 'blink' | 'ready' = !faceOk
    ? 'search'
    : livenessRequired && !livenessDone
      ? 'blink'
      : 'ready';
  const guideClass =
    guide === 'ready'
      ? 'border-[#22C55E] border-solid'
      : guide === 'blink'
        ? 'border-[#E8A317] border-solid'
        : 'border-white/70 border-dashed';
  const dotClass =
    guide === 'ready'
      ? 'bg-[#22C55E]'
      : guide === 'blink'
        ? 'bg-[#E8A317]'
        : 'bg-white/80';

  const steps = [
    { label: 'Face in the oval', done: faceOk },
    ...(livenessRequired
      ? [{ label: 'Blink slowly', done: livenessDone && faceOk }]
      : []),
    { label: 'Keep still', done: false },
  ];
  const current = steps.findIndex(step => !step.done);

  const mirrorStyle =
    facing === 'user' ? { transform: 'scaleX(-1)' } : undefined;

  return (
    <div className="relative mx-auto w-full max-w-lg">
      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-gk-err-bg p-4"
        >
          <p className="text-sm text-gk-err-fg">{error}</p>
          <button
            type="button"
            onClick={loadModels}
            className="mt-2 min-h-[44px] text-sm font-semibold text-gk-err-fg underline underline-offset-4"
          >
            Try again
          </button>
        </div>
      )}

      {/* Video Container */}
      {/* The front camera is shown mirrored, like a mirror; the back camera
          is shown as it is. */}
      <div
        className="relative mx-auto aspect-[4/3] max-h-[60vh] max-w-full overflow-hidden rounded-2xl bg-[#0F172A]"
        style={videoAspect ? { aspectRatio: videoAspect } : undefined}
      >
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 h-full w-full object-cover"
          style={mirrorStyle}
        />
        {/* Same mirroring and cropping as the video, so the box sits on the face. */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full object-cover"
          style={mirrorStyle}
        />

        {/* Loading: models, then camera */}
        <AnimatePresence>
          {(isLoading || !cameraReady) && !error && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0F172A]/85 text-white"
            >
              <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-[3px] border-white/25 border-t-white" />
              <p className="font-medium">
                {isLoading ? 'Getting face check ready' : 'Opening the camera'}
              </p>
              {isLoading && (
                <p className="tabular mt-1 text-sm text-white/70">
                  {Math.round(loadProgress)}%
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {hasTwoCameras && (
          <button
            type="button"
            onClick={switchCamera}
            disabled={!cameraReady}
            className="absolute right-3 top-3 z-10 flex min-h-[44px] items-center gap-2 rounded-full bg-black/55 px-3.5 text-sm font-semibold text-white backdrop-blur transition-colors duration-150 hover:bg-black/70 disabled:opacity-50"
            aria-label={
              facing === 'user'
                ? 'Switch to the back camera'
                : 'Switch to the front camera'
            }
          >
            <RefreshCw size={16} strokeWidth={2} aria-hidden="true" />
            {facing === 'user' ? 'Back camera' : 'Front camera'}
          </button>
        )}

        {/* Scan guide: dashed while looking, marigold while waiting for the
            blink, green when ready. Sized so a head inside it is far enough
            from the lens for the detector (it misses faces that fill the
            frame). */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            className={`h-[58%] w-[46%] rounded-full border-[3px] transition-colors duration-300 ${guideClass}`}
          />
        </div>

        {/* Status: one steady line */}
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center">
          <p
            role="status"
            aria-live="polite"
            className="flex max-w-full items-center gap-2 rounded-full bg-black/65 px-4 py-2 text-center text-[15px] font-medium leading-snug text-white backdrop-blur"
          >
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 flex-none rounded-full transition-colors duration-300 ${dotClass}`}
            />
            {!firstFrameDone && cameraReady && isReady
              ? 'Starting face detection…'
              : statusMessage}
          </p>
        </div>
      </div>

      {/* Steps */}
      <ol
        className="mt-4 flex items-start justify-between gap-2"
        aria-label="Face check steps"
      >
        {steps.map((step, i) => {
          const isCurrent = i === current;
          return (
            <li
              key={step.label}
              aria-current={isCurrent ? 'step' : undefined}
              className="flex flex-1 flex-col items-center gap-1.5 text-center"
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold transition-colors duration-300 ${
                  step.done
                    ? 'bg-gk-brand text-white'
                    : isCurrent
                      ? 'bg-[#E8A317] text-gk-ink'
                      : 'border-2 border-gk-line-strong text-gk-subtle'
                }`}
              >
                {step.done ? (
                  <Check size={16} strokeWidth={3} aria-hidden="true" />
                ) : (
                  i + 1
                )}
              </span>
              <span
                className={`text-sm ${
                  step.done
                    ? 'text-gk-brand'
                    : isCurrent
                      ? 'font-semibold text-gk-ink'
                      : 'text-gk-subtle'
                }`}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
      {firstFrameDone && currentDetection && !faceOk && (
        <p className="mt-2 text-center text-sm text-gk-muted">
          {quality.message}
        </p>
      )}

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
