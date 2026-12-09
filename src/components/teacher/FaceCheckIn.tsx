/**
 * FaceCheckIn Component
 * Teacher check-in interface with face recognition and QR code fallback
 *
 * Primary: Face Recognition (server-side verification)
 * Fallback: QR Code scanning (always available)
 *
 * SECURITY NOTES:
 * - Face verification is performed SERVER-SIDE
 * - Never trust client-provided confidence scores
 * - QR code is always available as fallback
 */

'use client';

import { DEFAULT_LIVENESS_CONFIG, dualEyeEAR } from '@/lib/face-liveness';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  QrCode,
  ScanFace,
  X,
} from 'lucide-react';
import { useAuthContext } from '@/lib/authContext';
import { FaceScanner } from '@/components/shared/FaceScanner';
import { QRScanner } from '@/components/shared/QRScanner';
import type { FaceDetectionResult, FaceVerifyResponse } from '@/types';
import { announceLessonChanged } from '@/components/shell/LiveLessonBar';
import { useFaceRecognitionAvailability } from '@/hooks/useFaceRecognitionAvailability';

type VerificationMethod = 'face' | 'qr';
type CheckInStep =
  | 'select_method'
  | 'select_student'
  | 'scanning'
  | 'verifying'
  | 'result'
  | 'processing'
  | 'success'
  | 'error';

/** Best-effort phone location: recorded with the session, never required. */
function getLocation(): Promise<
  { latitude: number; longitude: number; accuracy: number } | undefined
> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(undefined);
  }
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(undefined), 5000);
    navigator.geolocation.getCurrentPosition(
      pos => {
        clearTimeout(timer);
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
      },
      () => {
        clearTimeout(timer);
        resolve(undefined);
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 }
    );
  });
}

/** Frames averaged into the face sent for matching. */
const VERIFY_FRAMES = 3;

interface Student {
  id: string;
  name: string;
  grade: string;
  hasFaceEnrolled: boolean;
  hasActiveSession: boolean;
}

interface FaceCheckInProps {
  onSuccess?: (sessionId: string, action: 'check_in' | 'check_out') => void;
  onError?: (error: string) => void;
}

/**
 * FaceCheckIn - Face recognition check-in with QR code fallback
 */
export function FaceCheckIn({ onSuccess, onError }: FaceCheckInProps) {
  const { user } = useAuthContext();
  const { canUseFaceRecognition, isSecureContext, unavailableReason } =
    useFaceRecognitionAvailability();
  const [method, setMethod] = useState<VerificationMethod>('face');
  const [step, setStep] = useState<CheckInStep>('select_method');
  const [students, setStudents] = useState<Student[]>([]);
  const [studentsLoaded, setStudentsLoaded] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [verifyResult, setVerifyResult] = useState<FaceVerifyResponse | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState(
    'Session recorded successfully'
  );
  const [activeSession, setActiveSession] = useState<{
    id: string;
    studentId: string;
  } | null>(null);

  // Load assigned students
  useEffect(() => {
    if (user?.id) {
      loadStudents();
      checkActiveSession();
    }
  }, [user]);

  const loadStudents = async () => {
    try {
      const response = await fetch('/api/teacher/assigned-students');
      const data = await response.json();

      if (response.ok && data.data?.students) {
        setStudents(data.data.students);
      }
    } catch (err) {
      console.error('Failed to load students:', err);
    } finally {
      setStudentsLoaded(true);
    }
  };

  const checkActiveSession = async () => {
    if (!user?.id) {
      return;
    }

    try {
      const response = await fetch(
        `/api/teacher-sessions/active?userId=${user.id}`
      );
      const data = await response.json();

      if (data.activeSession) {
        setActiveSession({
          id: data.activeSession.id,
          studentId: data.activeSession.student_id,
        });
      } else {
        setActiveSession(null);
      }
    } catch (err) {
      console.error('Failed to check active session:', err);
    }
  };

  // Go straight to the camera when the child is obvious: the child of the
  // lesson now running (to check out), or the only child set up for face
  // check. Otherwise go to the list of children. Once, when the screen opens.
  const autoRoutedRef = useRef(false);
  useEffect(() => {
    if (
      autoRoutedRef.current ||
      !canUseFaceRecognition ||
      !studentsLoaded ||
      step !== 'select_method'
    ) {
      return;
    }
    autoRoutedRef.current = true;
    const enrolled = students.filter(st => st.hasFaceEnrolled);
    const obvious =
      enrolled.find(st => st.id === activeSession?.studentId) ??
      (enrolled.length === 1 ? enrolled[0] : undefined);
    setMethod('face');
    if (obvious) {
      setSelectedStudent(obvious);
      setStep('scanning');
    } else {
      setStep('select_student');
    }
  }, [canUseFaceRecognition, studentsLoaded, students, activeSession, step]);

  // Auto-fallback: if face recognition is unavailable, switch to QR immediately
  useEffect(() => {
    if (!canUseFaceRecognition && step === 'select_method') {
      setMethod('qr');
      setStep('scanning');
    }
  }, [canUseFaceRecognition, step]);

  // Frames gathered for one verification, and a lock so one scan sends
  // one request (two used to go out within half a second).
  const framesRef = useRef<FaceDetectionResult[]>([]);
  const lastFrameAt = useRef(0);
  const sendingRef = useRef(false);
  const [framesTaken, setFramesTaken] = useState(0);
  useEffect(() => {
    if (step === 'scanning') {
      framesRef.current = [];
      sendingRef.current = false;
      setFramesTaken(0);
    }
  }, [step]);

  // Load the face models as soon as this screen opens, so the first scan
  // does not wait for the download.
  useEffect(() => {
    if (!canUseFaceRecognition) {
      return;
    }
    void import('@/services/face-recognition.service')
      .then(({ FaceRecognitionService }) =>
        FaceRecognitionService.getInstance().loadModels()
      )
      .catch(() => undefined);
  }, [canUseFaceRecognition]);

  // Handle face detection
  const handleFaceDetected = useCallback(
    async (frame: FaceDetectionResult) => {
      if (!selectedStudent || step !== 'scanning' || sendingRef.current) {
        return;
      }
      // Take frames with the eyes open – the first frames after the blink
      // can still be mid-blink – a moment apart, then match their average.
      // One frame is easily thrown by a blink, a blur or a turn.
      const positions = frame.landmarks?.positions;
      const ear = positions ? dualEyeEAR(positions) : null;
      // Not mid-blink. (The fixed "open" level was above some people's
      // open eyes, so their frames were skipped.)
      if (ear === null || ear < DEFAULT_LIVENESS_CONFIG.closedThreshold) {
        return;
      }
      if (frame.qualityScore < 0.7) {
        return;
      }
      const now = Date.now();
      if (now - lastFrameAt.current < 120) {
        return;
      }
      lastFrameAt.current = now;
      framesRef.current = [...framesRef.current, frame];
      setFramesTaken(framesRef.current.length);
      if (framesRef.current.length < VERIFY_FRAMES) {
        return;
      }
      sendingRef.current = true;
      const frames = framesRef.current;
      const result = {
        ...frame,
        descriptor: (frames[0]?.descriptor ?? []).map(
          (_, i) =>
            frames.reduce((sum, f) => sum + (f.descriptor[i] ?? 0), 0) /
            frames.length
        ),
      };

      setStep('verifying');

      try {
        // Send descriptor to server for verification with timeout for mobile networks
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 15000);

        const response = await fetch('/api/teacher-sessions/verify-face', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId: selectedStudent.id,
            capturedDescriptor: result.descriptor,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        const data: FaceVerifyResponse = await response.json();
        setVerifyResult(data);
        if (data.matched) {
          // A match is the check-in or check-out: no extra button to press.
          await recordFaceSessionRef.current(selectedStudent);
        } else {
          setStep('result');
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Face verification failed';
        setError(
          err instanceof DOMException && err.name === 'AbortError'
            ? 'Verification timed out. Please check your connection and try again.'
            : message
        );
        setStep('error');
      }
    },
    [selectedStudent, step]
  );

  // Memoize face scanner error handler to prevent re-render loops in FaceScanner
  const handleFaceScannerError = useCallback(
    (err: { code: string; message: string }) => {
      setError(err.message);
      setStep('error');
    },
    []
  );

  // Handle QR scan
  const handleQRScan = async (data: string) => {
    setStep('processing');
    setError(null);

    try {
      // The server checks in, or checks out of the open session, from its
      // own records.
      const response = await fetch('/api/teacher-sessions/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qrData: data,
          sessionType: 'auto',
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || 'QR scan failed');
      }

      setStep('success');
      await checkActiveSession();
      setSuccessMessage(result.message || 'Session recorded successfully');
      onSuccess?.(
        result.session.id,
        result.action === 'check_out' ? 'check_out' : 'check_in'
      );

      setTimeout(() => resetFlow(), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QR scan failed');
      setStep('error');
      onError?.(err instanceof Error ? err.message : 'QR scan failed');
    }
  };

  // Handle face check-in/out
  const recordFaceSession = async (student: Student) => {
    setStep('processing');

    try {
      const location = await getLocation();
      const response = await fetch('/api/teacher-sessions/check-in-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // 'auto': the server checks in, or checks out of this child's open
        // session, from its own records.
        body: JSON.stringify({
          studentId: student.id,
          action: 'auto',
          ...(location ? { location } : {}),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Check-in failed');
      }

      const action: 'check_in' | 'check_out' =
        data.action === 'check_out' ? 'check_out' : 'check_in';
      setStep('success');
      setSuccessMessage(data.message || 'Session recorded successfully');
      await checkActiveSession();
      await loadStudents();
      onSuccess?.(data.sessionId, action);

      setTimeout(() => resetFlow(), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-in failed');
      setStep('error');
      onError?.(err instanceof Error ? err.message : 'Check-in failed');
    }
  };
  const recordFaceSessionRef = useRef(recordFaceSession);
  recordFaceSessionRef.current = recordFaceSession;

  // Reset flow
  // Let the live-lesson bar at the top update straight away.
  useEffect(() => {
    if (step === 'success') {
      announceLessonChanged();
    }
  }, [step]);

  const resetFlow = () => {
    setStep(canUseFaceRecognition ? 'select_student' : 'select_method');
    setSelectedStudent(null);
    setVerifyResult(null);
    setError(null);
  };

  // Switch to QR fallback
  const switchToQRFallback = () => {
    setMethod('qr');
    setStep('scanning');
    setError(null);
  };

  const activeChildName = activeSession
    ? students.find(s => s.id === activeSession.studentId)?.name
    : undefined;
  const primaryBtn =
    'inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gk-brand px-5 font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover';
  const secondaryBtn =
    'inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-gk-line bg-white px-5 font-semibold text-gk-ink transition-colors duration-150 hover:bg-slate-50';
  const fade = {
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -6 },
    transition: { duration: 0.18 },
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      {/* A lesson is running: this scan will check out */}
      {activeSession && (
        <div className="flex items-center gap-3 rounded-2xl border border-gk-line bg-white px-4 py-3">
          <span className="relative flex h-3 w-3 flex-none">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#E8A317] opacity-60 motion-reduce:hidden" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-[#E8A317]" />
          </span>
          <p className="text-sm text-gk-ink">
            <span className="font-semibold">
              Lesson running with {activeChildName ?? 'your student'}.
            </span>{' '}
            <span className="text-gk-muted">
              Scan their face or QR code to check out.
            </span>
          </p>
        </div>
      )}

      {/* Error Message */}
      <AnimatePresence>
        {error && step !== 'error' && (
          <motion.div
            {...fade}
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-gk-err-bg p-4"
          >
            <p className="text-sm text-gk-err-fg">{error}</p>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss"
              className="flex h-8 w-8 flex-none items-center justify-center rounded-lg text-gk-err-fg hover:bg-white/60"
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="rounded-2xl border border-gk-line bg-white p-5 sm:p-6">
        <AnimatePresence mode="wait">
          {/* Step: Select Method */}
          {step === 'select_method' && (
            <motion.div key="select_method" {...fade} className="space-y-5">
              <h3 className="font-display text-lg font-bold text-gk-ink">
                How will you check in?
              </h3>

              {!isSecureContext && (
                <p className="rounded-xl bg-gk-wait-bg p-3 text-sm text-gk-wait-fg">
                  Face check needs a secure (https) connection. Use the QR code
                  on this connection.
                </p>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    if (canUseFaceRecognition) {
                      setMethod('face');
                      setStep('select_student');
                    }
                  }}
                  disabled={!canUseFaceRecognition}
                  className="flex flex-col items-start gap-2 rounded-xl border-2 border-gk-brand bg-gk-brand-tint p-4 text-left transition-colors duration-150 hover:bg-[#dbe8e0] disabled:cursor-not-allowed disabled:border-gk-line disabled:bg-slate-50 disabled:opacity-70"
                >
                  <ScanFace
                    size={28}
                    strokeWidth={1.75}
                    className="text-gk-brand"
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-gk-ink">
                    Child&apos;s face
                  </span>
                  <span className="text-sm text-gk-muted">
                    {canUseFaceRecognition
                      ? 'Quickest – about 5 seconds'
                      : (unavailableReason ?? 'Not available here')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMethod('qr');
                    setStep('scanning');
                  }}
                  className="flex flex-col items-start gap-2 rounded-xl border border-gk-line p-4 text-left transition-colors duration-150 hover:bg-slate-50"
                >
                  <QrCode
                    size={28}
                    strokeWidth={1.75}
                    className="text-gk-ink"
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-gk-ink">QR code</span>
                  <span className="text-sm text-gk-muted">
                    The family&apos;s code – always works
                  </span>
                </button>
              </div>
            </motion.div>
          )}

          {/* Step: Select Student (for Face Recognition) */}
          {step === 'select_student' && method === 'face' && (
            <motion.div key="select_student" {...fade} className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-bold text-gk-ink">
                  Who are you teaching?
                </h3>
                <button
                  type="button"
                  onClick={switchToQRFallback}
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-gk-brand"
                >
                  <QrCode size={16} strokeWidth={2} aria-hidden="true" />
                  Use QR code
                </button>
              </div>

              <ul className="divide-y divide-gk-line overflow-hidden rounded-xl border border-gk-line">
                {students.map(student => (
                  <li key={student.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStudent(student);
                        setStep('scanning');
                      }}
                      disabled={!student.hasFaceEnrolled}
                      className="flex min-h-[64px] w-full items-center gap-3 px-4 text-left transition-colors duration-150 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-gk-brand-tint font-display font-bold text-gk-brand"
                      >
                        {student.name.charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-gk-ink">
                          {student.name}
                        </span>
                        <span className="block text-sm text-gk-muted">
                          {student.hasActiveSession
                            ? 'Lesson running – scan to check out'
                            : student.hasFaceEnrolled
                              ? student.grade
                              : 'Face check not set up – use the QR code'}
                        </span>
                      </span>
                      {student.hasFaceEnrolled && (
                        <ChevronRight
                          size={20}
                          strokeWidth={1.75}
                          className="text-gk-subtle"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  </li>
                ))}
                {students.length === 0 && (
                  <li className="px-4 py-8 text-center text-gk-muted">
                    No students are assigned to you yet. The parent assigns you
                    from their Home page.
                  </li>
                )}
              </ul>
            </motion.div>
          )}

          {/* Step: Scanning (Face) */}
          {step === 'scanning' && method === 'face' && selectedStudent && (
            <motion.div key="scanning_face" {...fade} className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-gk-ink">
                    {activeSession?.studentId === selectedStudent.id
                      ? 'Check out'
                      : 'Check in'}{' '}
                    · {selectedStudent.name}
                  </h3>
                  <p className="mt-0.5 text-sm text-gk-muted">
                    Hold the phone at {selectedStudent.name}&apos;s eye level,
                    about an arm&apos;s length away.
                    {framesTaken > 0 &&
                      ` Capturing ${Math.min(framesTaken, VERIFY_FRAMES)} of ${VERIFY_FRAMES}…`}
                  </p>
                </div>
              </div>

              <FaceScanner
                mode="verify"
                onFaceDetected={handleFaceDetected}
                onError={handleFaceScannerError}
                minQualityScore={0.6}
                enabled={step === 'scanning'}
              />

              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={switchToQRFallback}
                  className={secondaryBtn}
                >
                  <QrCode size={18} strokeWidth={1.75} aria-hidden="true" />
                  Use the QR code instead
                </button>
                <button
                  type="button"
                  onClick={() => setStep('select_student')}
                  className={secondaryBtn}
                >
                  Choose another child
                </button>
              </div>
            </motion.div>
          )}

          {/* Step: Scanning (QR) */}
          {step === 'scanning' && method === 'qr' && (
            <motion.div key="scanning_qr" {...fade} className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-bold text-gk-ink">
                  Scan the family&apos;s QR code
                </h3>
                {canUseFaceRecognition && (
                  <button
                    type="button"
                    onClick={() => {
                      setMethod('face');
                      setStep('select_student');
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-gk-brand"
                  >
                    <ScanFace size={16} strokeWidth={2} aria-hidden="true" />
                    Use face check
                  </button>
                )}
              </div>

              <div className="overflow-hidden rounded-2xl">
                <QRScanner
                  onScan={handleQRScan}
                  onError={err => {
                    setError(err);
                    setStep('error');
                  }}
                  width={Math.min(
                    typeof window !== 'undefined'
                      ? window.innerWidth - 48
                      : 400,
                    400
                  )}
                  qrbox={Math.min(
                    typeof window !== 'undefined'
                      ? window.innerWidth - 96
                      : 250,
                    250
                  )}
                  fps={10}
                />
              </div>

              <button
                type="button"
                onClick={resetFlow}
                className={secondaryBtn}
              >
                Cancel
              </button>
            </motion.div>
          )}

          {/* Step: Verifying / Processing */}
          {(step === 'verifying' || step === 'processing') && (
            <motion.div
              key="working"
              {...fade}
              className="flex flex-col items-center py-12 text-center"
              role="status"
              aria-live="polite"
            >
              <div className="mb-5 h-12 w-12 animate-spin rounded-full border-[3px] border-gk-brand-tint border-t-gk-brand" />
              <p className="font-display text-lg font-bold text-gk-ink">
                {step === 'verifying'
                  ? 'Matching the face…'
                  : 'Recording the visit…'}
              </p>
              <p className="mt-1 text-sm text-gk-muted">
                {step === 'verifying'
                  ? 'Checked on our server, not on this phone.'
                  : 'Saving the time and place.'}
              </p>
            </motion.div>
          )}

          {/* Step: Result (no match) */}
          {step === 'result' && verifyResult && selectedStudent && (
            <motion.div key="result" {...fade} className="space-y-5">
              {verifyResult.matched ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <CircleCheck
                    size={56}
                    strokeWidth={1.75}
                    className="text-gk-brand"
                    aria-hidden="true"
                  />
                  <p className="mt-3 font-display text-lg font-bold">
                    Face matched
                  </p>
                  <p className="mt-1 text-sm text-gk-muted">
                    Recording the visit…
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-col items-center text-center">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gk-wait-bg">
                      <CircleAlert
                        size={30}
                        strokeWidth={1.75}
                        className="text-gk-wait-fg"
                        aria-hidden="true"
                      />
                    </span>
                    <p className="mt-3 font-display text-lg font-bold text-gk-ink">
                      That didn&apos;t match {selectedStudent.name}
                    </p>
                    <p className="mt-1 max-w-sm text-sm text-gk-muted">
                      Try again at eye level in good light, with the whole face
                      in the oval. If it keeps failing, the parent can redo face
                      set-up on {selectedStudent.name}&apos;s card.
                    </p>
                  </div>
                  <div className="grid gap-2">
                    <button
                      type="button"
                      onClick={() => setStep('scanning')}
                      className={primaryBtn}
                    >
                      Try again
                    </button>
                    <button
                      type="button"
                      onClick={switchToQRFallback}
                      className={secondaryBtn}
                    >
                      <QrCode size={18} strokeWidth={1.75} aria-hidden="true" />
                      Use the QR code instead
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          )}

          {/* Step: Success */}
          {step === 'success' && (
            <motion.div
              key="success"
              {...fade}
              className="flex flex-col items-center py-10 text-center"
              role="status"
              aria-live="polite"
            >
              <motion.svg
                width="88"
                height="88"
                viewBox="0 0 88 88"
                aria-hidden="true"
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 260, damping: 18 }}
              >
                <circle
                  cx="44"
                  cy="44"
                  r="40"
                  fill="#E7EFEA"
                  stroke="#1E4D3B"
                  strokeWidth="6"
                />
                <motion.path
                  d="M28 45 L39 56 L61 33"
                  fill="none"
                  stroke="#1E4D3B"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.35, delay: 0.15 }}
                />
              </motion.svg>
              <p className="mt-4 font-display text-2xl font-bold text-gk-ink">
                Visit recorded
              </p>
              <p className="mt-1 text-gk-muted">{successMessage}</p>
            </motion.div>
          )}

          {/* Step: Error */}
          {step === 'error' && (
            <motion.div key="error" {...fade} className="space-y-5">
              <div className="flex flex-col items-center text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gk-err-bg">
                  <CircleAlert
                    size={30}
                    strokeWidth={1.75}
                    className="text-gk-err-fg"
                    aria-hidden="true"
                  />
                </span>
                <p className="mt-3 font-display text-lg font-bold text-gk-ink">
                  That didn&apos;t go through
                </p>
                <p role="alert" className="mt-1 max-w-sm text-sm text-gk-muted">
                  {error}
                </p>
              </div>
              <div className="grid gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(method === 'face' ? 'scanning' : 'select_method');
                  }}
                  className={primaryBtn}
                >
                  Try again
                </button>
                <button
                  type="button"
                  onClick={switchToQRFallback}
                  className={secondaryBtn}
                >
                  <QrCode size={18} strokeWidth={1.75} aria-hidden="true" />
                  Use the QR code instead
                </button>
                <button
                  type="button"
                  onClick={resetFlow}
                  className="min-h-[44px] text-sm font-semibold text-gk-muted hover:text-gk-ink"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

export default FaceCheckIn;
