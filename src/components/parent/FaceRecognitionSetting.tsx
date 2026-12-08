'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { FaceEnrollment } from '@/components/parent/FaceEnrollment';
import { useFaceRecognitionAvailability } from '@/hooks/useFaceRecognitionAvailability';

interface FaceRecognitionSettingProps {
  studentId: string;
  studentName: string;
}

interface EnrolmentStatus {
  hasEnrollment: boolean;
  enrolledAt: string | null;
}

/**
 * Student-card control for face check-in: shows whether the child's face is
 * set up, and lets the parent set it up (with consent), redo it, or erase it.
 */
export default function FaceRecognitionSetting({
  studentId,
  studentName,
}: FaceRecognitionSettingProps) {
  const availability = useFaceRecognitionAvailability();
  const [status, setStatus] = useState<EnrolmentStatus | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(
        `/api/student/face-enroll?studentId=${encodeURIComponent(studentId)}`
      );
      const body = (await res.json()) as {
        success?: boolean;
        data?: EnrolmentStatus;
      };
      if (res.ok && body.data) {
        setStatus(body.data);
      } else {
        setError('Could not check face set-up.');
      }
    } catch {
      setError('Could not check face set-up.');
    }
  }, [studentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const erase = async () => {
    if (
      !window.confirm(
        `Delete ${studentName}'s face data? Teachers will need the QR code until you set it up again.`
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(
        `/api/student/face-enroll?studentId=${encodeURIComponent(studentId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        throw new Error();
      }
      await load();
    } catch {
      setError('Could not delete the face data. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const label =
    status === null
      ? 'Checking…'
      : status.hasEnrollment
        ? `Set up ${status.enrolledAt ? new Date(status.enrolledAt).toLocaleDateString('en-GB') : ''}`
        : 'Not set up';

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-white/80 p-3 text-sm">
      <button
        type="button"
        onClick={() => setIsOpen(o => !o)}
        className="flex w-full items-center justify-between text-left"
        aria-expanded={isOpen}
      >
        <span className="font-medium text-slate-800">🙂 Face check-in</span>
        <span
          className={
            status?.hasEnrollment ? 'text-green-700' : 'text-slate-500'
          }
        >
          {label}
        </span>
      </button>

      {isOpen && (
        <div className="mt-3 space-y-3">
          <p className="text-slate-600">
            The teacher points their phone at {studentName} to check in and out
            – no code to find. The QR code keeps working as a back-up.
          </p>

          {!availability.canUseFaceRecognition &&
            availability.unavailableReason && (
              <p className="rounded-lg bg-amber-50 p-2 text-amber-800">
                {availability.unavailableReason}
              </p>
            )}

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 p-2 text-red-700">
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!availability.canUseFaceRecognition || busy}
              onClick={() => setEnrolling(true)}
              className="rounded-lg bg-primary-600 px-3 py-2 font-medium text-white hover:bg-primary-700 disabled:bg-slate-300"
            >
              {status?.hasEnrollment ? 'Redo face set-up' : 'Set up face'}
            </button>
            {status?.hasEnrollment && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void erase()}
                className="rounded-lg border border-red-300 px-3 py-2 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                {busy ? 'Deleting…' : 'Delete face data'}
              </button>
            )}
          </div>
        </div>
      )}

      {enrolling && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Face set-up for ${studentName}`}
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4"
        >
          <div className="my-8 w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <FaceEnrollment
              studentId={studentId}
              studentName={studentName}
              onSuccess={() => {
                setEnrolling(false);
                void load();
              }}
              onCancel={() => setEnrolling(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
