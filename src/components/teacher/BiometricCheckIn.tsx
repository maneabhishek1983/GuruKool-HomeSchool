'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { BiometricService } from '@/services/biometric.service';

interface StudentOption {
  id: string;
  name: string;
}

interface ActiveSession {
  id: string;
  studentId: string;
  studentName: string;
  startedAt: string;
}

interface BiometricCheckInProps {
  /** Students the teacher is assigned to. */
  students: StudentOption[];
  onSuccess?: (sessionId: string, action: 'check_in' | 'check_out') => void;
  onError?: (message: string) => void;
}

type Stage = 'loading' | 'unsupported' | 'needs_setup' | 'ready';

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('This device cannot share its location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0,
    });
  });
}

function describeLocationError(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as GeolocationPositionError).code === 'number'
  ) {
    const code = (error as GeolocationPositionError).code;
    if (code === 1) {
      return 'Location permission was refused. Allow location for this site, or scan the QR code instead.';
    }
    if (code === 3) {
      return 'Finding your location took too long. Try again near a window, or scan the QR code instead.';
    }
    return 'Your location is not available right now. Try again, or scan the QR code instead.';
  }
  return error instanceof Error ? error.message : 'Location is not available.';
}

/**
 * Check in or out with the phone's own fingerprint / face sensor.
 *
 * The parent's QR code is not needed: the biometric proves who is holding
 * the phone and the phone's location proves they are at the student's home.
 * Both are checked on the server.
 */
export function BiometricCheckIn({
  students,
  onSuccess,
  onError,
}: BiometricCheckInProps) {
  const [stage, setStage] = useState<Stage>('loading');
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(
    null
  );
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const sensorName = BiometricService.getBiometricTypeDescription();

  const loadActiveSession = useCallback(async () => {
    try {
      const response = await apiFetch('/api/teacher-sessions/active');
      if (!response.ok) {
        return;
      }
      const data = await response.json();
      const session = data.activeSession;
      setActiveSession(
        session
          ? {
              id: session.id,
              studentId: session.student_id,
              studentName: session.student_name || 'your student',
              startedAt: session.session_start || session.check_in_time,
            }
          : null
      );
    } catch {
      // Leave the previous state; the server re-checks on every action.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const available =
        await BiometricService.isPlatformAuthenticatorAvailable();
      if (cancelled) {
        return;
      }
      if (!available) {
        setStage('unsupported');
        return;
      }
      const [devices] = await Promise.all([
        BiometricService.listCredentials(),
        loadActiveSession(),
      ]);
      if (cancelled) {
        return;
      }
      setStage(
        devices.some(device => device.isActive !== false)
          ? 'ready'
          : 'needs_setup'
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [loadActiveSession]);

  useEffect(() => {
    if (!selectedStudentId && students.length === 1 && students[0]) {
      setSelectedStudentId(students[0].id);
    }
  }, [students, selectedStudentId]);

  const fail = (message: string) => {
    setError(message);
    onError?.(message);
  };

  const registerDevice = async () => {
    setBusy('Waiting for your device…');
    setError(null);
    setNotice(null);
    try {
      await BiometricService.register();
      setStage('ready');
      setNotice('This device is set up. You can now check in with it.');
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not set up this device');
    } finally {
      setBusy(null);
    }
  };

  const run = async (action: 'check_in' | 'check_out') => {
    if (action === 'check_in' && !selectedStudentId) {
      fail('Choose a student first.');
      return;
    }
    setError(null);
    setNotice(null);

    try {
      setBusy('Finding your location…');
      let position: GeolocationPosition;
      try {
        position = await getPosition();
      } catch (locationError) {
        fail(describeLocationError(locationError));
        return;
      }

      setBusy(`Waiting for ${sensorName}…`);
      const assertion = await BiometricService.authenticate();

      setBusy(action === 'check_in' ? 'Checking in…' : 'Checking out…');
      const response = await apiFetch(
        '/api/teacher-sessions/check-in-biometric',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            ...(action === 'check_in' ? { studentId: selectedStudentId } : {}),
            response: assertion.response,
            challengeToken: assertion.challengeToken,
            location: {
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              accuracy: position.coords.accuracy,
            },
          }),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        fail(data.message || data.error || 'The check-in was not recorded.');
        return;
      }

      setNotice(data.message || 'Done.');
      await loadActiveSession();
      onSuccess?.(data.sessionId, action);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold text-neutral-900 mb-2">
          Check in with {sensorName}
        </h2>
        <p className="text-neutral-600">
          No QR code needed. Your phone confirms it is you, and that you are at
          the student&apos;s home.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-green-200 bg-green-50 p-4 text-green-800"
        >
          {notice}
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-soft border border-neutral-200 p-6 space-y-4">
        {stage === 'loading' && (
          <p className="text-center text-neutral-600">Checking this device…</p>
        )}

        {stage === 'unsupported' && (
          <p className="text-neutral-700">
            This browser has no fingerprint or face sensor available. Use the QR
            code tab to check in.
          </p>
        )}

        {stage === 'needs_setup' && (
          <>
            <p className="text-neutral-700">
              Set this device up once. Your fingerprint or face stays on the
              device; GuruKool only receives a confirmation that it matched.
            </p>
            <button
              type="button"
              onClick={registerDevice}
              disabled={busy !== null}
              className="w-full px-6 py-3 bg-primary-600 hover:bg-primary-700 text-white font-medium rounded-xl transition-colors disabled:opacity-60"
            >
              {busy ?? `Set up ${sensorName}`}
            </button>
          </>
        )}

        {stage === 'ready' && activeSession && (
          <>
            <div className="rounded-xl border border-green-200 bg-green-50 p-4">
              <p className="font-semibold text-green-800">
                Checked in with {activeSession.studentName}
              </p>
              <p className="text-sm text-green-700">
                Since {new Date(activeSession.startedAt).toLocaleTimeString()}
              </p>
            </div>
            <button
              type="button"
              onClick={() => run('check_out')}
              disabled={busy !== null}
              className="w-full px-6 py-3 bg-neutral-900 hover:bg-neutral-800 text-white font-medium rounded-xl transition-colors disabled:opacity-60"
            >
              {busy ?? 'Check out'}
            </button>
          </>
        )}

        {stage === 'ready' && !activeSession && (
          <>
            {students.length === 0 ? (
              <p className="text-neutral-700">
                You have no students assigned yet.
              </p>
            ) : (
              <>
                <label className="block text-sm font-medium text-neutral-800">
                  Student
                  <select
                    value={selectedStudentId}
                    onChange={event => setSelectedStudentId(event.target.value)}
                    className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-2 text-base"
                  >
                    <option value="">Choose a student</option>
                    {students.map(student => (
                      <option key={student.id} value={student.id}>
                        {student.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => run('check_in')}
                  disabled={busy !== null || !selectedStudentId}
                  className="w-full px-6 py-3 bg-primary-600 hover:bg-primary-700 text-white font-medium rounded-xl transition-colors disabled:opacity-60"
                >
                  {busy ?? 'Check in'}
                </button>
              </>
            )}
          </>
        )}
      </div>

      <p className="text-xs text-neutral-500 text-center">
        Works only where the parent has set the student&apos;s home location.
        Otherwise use the QR code.
      </p>
    </div>
  );
}

export default BiometricCheckIn;
