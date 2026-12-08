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
import { useAuthContext } from '@/lib/authContext';
import { FaceScanner } from '@/components/shared/FaceScanner';
import { QRScanner } from '@/components/shared/QRScanner';
import type { FaceDetectionResult, FaceVerifyResponse } from '@/types';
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
  const resetFlow = () => {
    setStep('select_method');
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

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div className="text-center">
        <h2 className="text-2xl font-bold text-neutral-900 mb-2">
          Teacher Check-In/Out
        </h2>
        <p className="text-neutral-600">
          Verify student attendance using face recognition or QR code
        </p>
      </div>

      {/* Active Session Banner */}
      {activeSession && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-green-50 border border-green-200 rounded-xl p-4"
        >
          <div className="flex items-center space-x-3">
            <div className="w-3 h-3 bg-green-500 rounded-full animate-pulse" />
            <div>
              <h3 className="font-semibold text-green-800">
                Active Session in Progress
              </h3>
              <p className="text-sm text-green-600">
                Student:{' '}
                {students.find(s => s.id === activeSession.studentId)?.name ||
                  'Unknown'}
              </p>
              <p className="text-sm text-green-700 mt-1">
                To check out, scan the child&apos;s face or the QR code again.
              </p>
            </div>
          </div>
        </motion.div>
      )}

      {/* Error Message */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-red-50 border border-red-200 rounded-xl p-4"
          >
            <div className="flex items-center justify-between">
              <p className="text-red-700">{error}</p>
              <button
                onClick={() => setError(null)}
                className="text-red-500 hover:text-red-700"
              >
                &#10005;
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="bg-white rounded-2xl shadow-soft border border-neutral-200 p-6">
        <AnimatePresence mode="wait">
          {/* Step: Select Method */}
          {step === 'select_method' && (
            <motion.div
              key="select_method"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              <h3 className="text-lg font-semibold text-neutral-900 text-center">
                Choose Verification Method
              </h3>

              {/* HTTPS warning banner */}
              {!isSecureContext && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                  <p className="text-sm text-amber-800">
                    Face recognition requires HTTPS. Use QR code on this
                    connection, or switch to a secure (HTTPS) connection for
                    face scanning.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                {/* Face Recognition Option */}
                <motion.button
                  onClick={() => {
                    if (canUseFaceRecognition) {
                      setMethod('face');
                      setStep('select_student');
                    }
                  }}
                  disabled={!canUseFaceRecognition}
                  className={`p-6 border-2 rounded-xl transition-colors text-center ${
                    canUseFaceRecognition
                      ? 'bg-purple-50 hover:bg-purple-100 border-purple-200'
                      : 'bg-neutral-100 border-neutral-200 cursor-not-allowed opacity-60'
                  }`}
                  {...(canUseFaceRecognition
                    ? { whileHover: { scale: 1.02 }, whileTap: { scale: 0.98 } }
                    : {})}
                >
                  <div className="text-4xl mb-3">&#128100;</div>
                  <h4
                    className={`font-semibold mb-1 ${
                      canUseFaceRecognition
                        ? 'text-purple-800'
                        : 'text-neutral-500'
                    }`}
                  >
                    Face Scan
                  </h4>
                  <p
                    className={`text-xs ${
                      canUseFaceRecognition
                        ? 'text-purple-600'
                        : 'text-neutral-400'
                    }`}
                  >
                    {canUseFaceRecognition
                      ? 'Verify with face recognition'
                      : (unavailableReason ?? 'Unavailable')}
                  </p>
                  {canUseFaceRecognition && (
                    <span className="inline-block mt-2 px-2 py-1 bg-purple-200 text-purple-800 text-xs rounded-full">
                      Recommended
                    </span>
                  )}
                </motion.button>

                {/* QR Code Option (Always Available) */}
                <motion.button
                  onClick={() => {
                    setMethod('qr');
                    setStep('scanning');
                  }}
                  className="p-6 bg-blue-50 hover:bg-blue-100 border-2 border-blue-200 rounded-xl transition-colors text-center"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                >
                  <div className="text-4xl mb-3">&#128247;</div>
                  <h4 className="font-semibold text-blue-800 mb-1">QR Code</h4>
                  <p className="text-xs text-blue-600">
                    Scan parent&apos;s QR code
                  </p>
                  <span className="inline-block mt-2 px-2 py-1 bg-blue-200 text-blue-800 text-xs rounded-full">
                    {canUseFaceRecognition ? 'Fallback' : 'Available'}
                  </span>
                </motion.button>
              </div>
            </motion.div>
          )}

          {/* Step: Select Student (for Face Recognition) */}
          {step === 'select_student' && method === 'face' && (
            <motion.div
              key="select_student"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-neutral-900">
                  Select Student
                </h3>
                <button
                  onClick={switchToQRFallback}
                  className="text-sm text-blue-600 hover:text-blue-800"
                >
                  Switch to QR Code &#8594;
                </button>
              </div>

              <div className="grid gap-3 max-h-80 overflow-y-auto">
                {students.map(student => (
                  <motion.button
                    key={student.id}
                    onClick={() => {
                      setSelectedStudent(student);
                      setStep('scanning');
                    }}
                    disabled={!student.hasFaceEnrolled}
                    className={`p-4 rounded-xl border-2 text-left transition-colors ${
                      student.hasFaceEnrolled
                        ? 'bg-white hover:bg-neutral-50 border-neutral-200'
                        : 'bg-neutral-100 border-neutral-200 cursor-not-allowed opacity-60'
                    }`}
                    whileHover={student.hasFaceEnrolled ? { scale: 1.01 } : {}}
                    whileTap={student.hasFaceEnrolled ? { scale: 0.99 } : {}}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-semibold text-neutral-900">
                          {student.name}
                        </h4>
                        <p className="text-sm text-neutral-500">
                          {student.grade}
                        </p>
                      </div>
                      <div className="flex items-center space-x-2">
                        {student.hasActiveSession && (
                          <span className="px-2 py-1 bg-green-100 text-green-800 text-xs rounded-full">
                            Active
                          </span>
                        )}
                        {student.hasFaceEnrolled ? (
                          <span className="text-green-500">&#10004;</span>
                        ) : (
                          <span className="text-xs text-neutral-400">
                            No face enrolled
                          </span>
                        )}
                      </div>
                    </div>
                  </motion.button>
                ))}

                {students.length === 0 && (
                  <div className="text-center py-8 text-neutral-500">
                    <p>No assigned students found</p>
                  </div>
                )}
              </div>

              <button
                onClick={resetFlow}
                className="w-full px-6 py-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-xl transition-colors"
              >
                Back
              </button>
            </motion.div>
          )}

          {/* Step: Scanning (Face) */}
          {step === 'scanning' && method === 'face' && selectedStudent && (
            <motion.div
              key="scanning_face"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-semibold text-neutral-900">
                    Verify: {selectedStudent.name}
                  </h3>
                  <ol className="mt-1 space-y-0.5 text-sm text-neutral-600">
                    <li>1. Hold the phone at the child&apos;s eye level.</li>
                    <li>
                      2. Ask them to <strong>blink</strong>, or turn their head
                      a little and back.
                    </li>
                    <li>
                      3. Then <strong>look at the camera and keep still</strong>{' '}
                      for a second
                      {framesTaken > 0
                        ? ` (${Math.min(framesTaken, VERIFY_FRAMES)} of ${VERIFY_FRAMES})`
                        : ''}
                      .
                    </li>
                  </ol>
                </div>
                <button
                  onClick={switchToQRFallback}
                  className="text-sm text-blue-600 hover:text-blue-800"
                >
                  Use QR Instead
                </button>
              </div>

              <FaceScanner
                mode="verify"
                onFaceDetected={handleFaceDetected}
                onError={handleFaceScannerError}
                minQualityScore={0.6}
                enabled={step === 'scanning'}
              />

              <button
                onClick={() => setStep('select_student')}
                className="w-full px-6 py-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-xl transition-colors"
              >
                Back to Student Selection
              </button>
            </motion.div>
          )}

          {/* Step: Scanning (QR) */}
          {step === 'scanning' && method === 'qr' && (
            <motion.div
              key="scanning_qr"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-neutral-900">
                  Scan QR Code
                </h3>
                <button
                  onClick={() => {
                    setMethod('face');
                    setStep('select_student');
                  }}
                  className="text-sm text-purple-600 hover:text-purple-800"
                >
                  Use Face Scan &#8594;
                </button>
              </div>

              <QRScanner
                onScan={handleQRScan}
                onError={err => {
                  setError(err);
                  setStep('error');
                }}
                width={Math.min(
                  typeof window !== 'undefined' ? window.innerWidth - 48 : 400,
                  400
                )}
                qrbox={Math.min(
                  typeof window !== 'undefined' ? window.innerWidth - 96 : 250,
                  250
                )}
                fps={10}
              />

              <button
                onClick={resetFlow}
                className="w-full px-6 py-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-medium rounded-xl transition-colors"
              >
                Cancel
              </button>
            </motion.div>
          )}

          {/* Step: Verifying */}
          {step === 'verifying' && (
            <motion.div
              key="verifying"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="text-center py-12"
            >
              <div className="w-16 h-16 border-4 border-purple-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-neutral-900 mb-2">
                Verifying Face...
              </h3>
              <p className="text-neutral-600">
                Checking against enrolled face data
              </p>
              <p className="text-xs text-neutral-400 mt-2">
                Server-side verification in progress
              </p>
            </motion.div>
          )}

          {/* Step: Result */}
          {step === 'result' && verifyResult && selectedStudent && (
            <motion.div
              key="result"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              <div className="text-center">
                <div
                  className={`w-20 h-20 mx-auto rounded-full flex items-center justify-center mb-4 ${
                    verifyResult.matched ? 'bg-green-100' : 'bg-red-100'
                  }`}
                >
                  <span className="text-4xl">
                    {verifyResult.matched ? '✔' : '✖'}
                  </span>
                </div>
                <h3
                  className={`text-xl font-bold mb-2 ${
                    verifyResult.matched ? 'text-green-800' : 'text-red-800'
                  }`}
                >
                  {verifyResult.matched
                    ? 'Face Verified!'
                    : 'Face Does Not Match'}
                </h3>
                <p className="text-neutral-600">
                  {Math.round(verifyResult.confidence * 100)}% confidence
                </p>
                <span className="inline-block mt-2 px-3 py-1 bg-purple-100 text-purple-800 text-xs rounded-full">
                  Server Verified
                </span>
              </div>

              {verifyResult.matched ? (
                <p className="text-center text-neutral-600">
                  Recording the session…
                </p>
              ) : (
                <div className="space-y-3">
                  <p className="text-center text-neutral-600">
                    The captured face does not match the enrolled face for this
                    student. Hold the phone at face height in good light and try
                    again. If it keeps failing, the parent can redo face set-up
                    on the student&apos;s card.
                  </p>
                  <div className="flex flex-col space-y-2">
                    <button
                      onClick={() => setStep('scanning')}
                      className="w-full px-6 py-3 bg-purple-600 hover:bg-purple-700 text-white font-medium rounded-xl transition-colors"
                    >
                      Try Again
                    </button>
                    <button
                      onClick={switchToQRFallback}
                      className="w-full px-6 py-3 bg-blue-100 hover:bg-blue-200 text-blue-700 font-medium rounded-xl transition-colors"
                    >
                      Use QR Code Instead
                    </button>
                  </div>
                </div>
              )}

              <button
                onClick={resetFlow}
                className="w-full px-6 py-2 text-neutral-600 hover:text-neutral-800 text-sm"
              >
                Start Over
              </button>
            </motion.div>
          )}

          {/* Step: Processing */}
          {step === 'processing' && (
            <motion.div
              key="processing"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="text-center py-12"
            >
              <div className="w-16 h-16 border-4 border-primary-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-neutral-900 mb-2">
                Processing...
              </h3>
              <p className="text-neutral-600">Recording session</p>
            </motion.div>
          )}

          {/* Step: Success */}
          {step === 'success' && (
            <motion.div
              key="success"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="text-center py-12"
            >
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 200, damping: 15 }}
                className="w-20 h-20 mx-auto bg-green-100 rounded-full flex items-center justify-center mb-4"
              >
                <span className="text-5xl">&#10004;</span>
              </motion.div>
              <h3 className="text-2xl font-bold text-green-800 mb-2">
                Success!
              </h3>
              <p className="text-neutral-600">{successMessage}</p>
            </motion.div>
          )}

          {/* Step: Error */}
          {step === 'error' && (
            <motion.div
              key="error"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              <div className="text-center">
                <div className="w-16 h-16 mx-auto bg-red-100 rounded-full flex items-center justify-center mb-4">
                  <span className="text-3xl">&#10006;</span>
                </div>
                <h3 className="text-xl font-bold text-red-800 mb-2">Error</h3>
                <p className="text-red-600">{error}</p>
              </div>

              <div className="flex flex-col space-y-3">
                <button
                  onClick={() => {
                    setError(null);
                    setStep(method === 'face' ? 'scanning' : 'select_method');
                  }}
                  className="w-full px-6 py-3 bg-primary-600 hover:bg-primary-700 text-white font-medium rounded-xl transition-colors"
                >
                  Try Again
                </button>
                <button
                  onClick={switchToQRFallback}
                  className="w-full px-6 py-3 bg-blue-100 hover:bg-blue-200 text-blue-700 font-medium rounded-xl transition-colors"
                >
                  Switch to QR Code
                </button>
                <button
                  onClick={resetFlow}
                  className="text-sm text-neutral-500 hover:text-neutral-700"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Instructions */}
      <div className="bg-primary-50 border border-primary-200 rounded-xl p-4">
        <h4 className="font-semibold text-primary-800 mb-2">How it works:</h4>
        <ul className="text-sm text-primary-700 space-y-1">
          <li>
            <strong>Face Scan:</strong> Select student, then verify their face
            via camera
          </li>
          <li>
            <strong>QR Code:</strong> Scan the parent's QR code (always
            available as fallback)
          </li>
          <li>All face verification happens securely on our servers</li>
        </ul>
      </div>
    </div>
  );
}

export default FaceCheckIn;
