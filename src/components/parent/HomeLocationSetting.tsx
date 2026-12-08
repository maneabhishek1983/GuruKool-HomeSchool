'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

interface HomeLocationSettingProps {
  studentId: string;
  studentName: string;
}

const RADIUS_OPTIONS = [
  { value: 50, label: '50 m – flat or terraced house' },
  { value: 100, label: '100 m – most homes' },
  { value: 200, label: '200 m – large or rural property' },
];

/**
 * Lets a parent record where lessons take place, by standing there and
 * pressing one button. Teachers can then check in with their fingerprint or
 * Face ID instead of the QR code, and the app checks they are at this spot.
 *
 * Saved straight to the student's row; RLS only lets the student's own
 * parent change it.
 */
export default function HomeLocationSetting({
  studentId,
  studentName,
}: HomeLocationSettingProps) {
  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [radius, setRadius] = useState(100);
  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('students')
        .select('home_latitude, home_longitude, geofence_radius_meters')
        .eq('id', studentId)
        .maybeSingle();
      if (cancelled) {
        return;
      }
      setIsSet(
        Boolean(
          data && data.home_latitude !== null && data.home_longitude !== null
        )
      );
      if (data?.geofence_radius_meters) {
        setRadius(Number(data.geofence_radius_meters));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  const save = async (
    values: Record<string, number | null>,
    successMessage: string
  ) => {
    const { error: updateError } = await supabase
      .from('students')
      .update(values)
      .eq('id', studentId);
    if (updateError) {
      throw new Error('Could not save the home location.');
    }
    setMessage(successMessage);
  };

  const useCurrentLocation = () => {
    setError(null);
    setMessage(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('This device cannot share its location.');
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      async position => {
        try {
          // Computers locate by Wi-Fi to within a couple of hundred metres;
          // a phone at the lesson spot is far more exact.
          if (position.coords.accuracy > 200) {
            setError(
              `The location reading was too vague (within ${Math.round(position.coords.accuracy)} m). Try again by a window or outside.`
            );
            return;
          }
          await save(
            {
              home_latitude: position.coords.latitude,
              home_longitude: position.coords.longitude,
              // A vague reading widens the circle so the teacher is not
              // wrongly turned away.
              geofence_radius_meters: Math.max(
                radius,
                Math.min(200, Math.round(position.coords.accuracy))
              ),
            },
            position.coords.accuracy > 60
              ? `Home location saved (accurate to about ${Math.round(position.coords.accuracy)} m). For a more exact spot, save it again from a phone where lessons happen.`
              : 'Home location saved from where you are now.'
          );
          setIsSet(true);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not save.');
        } finally {
          setBusy(false);
        }
      },
      positionError => {
        setBusy(false);
        setError(
          positionError.code === 1
            ? 'Location permission was refused. Allow location for this site and try again.'
            : 'Your location is not available right now. Try again.'
        );
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  const changeRadius = async (value: number) => {
    setRadius(value);
    if (!isSet) {
      return;
    }
    setError(null);
    try {
      await save({ geofence_radius_meters: value }, 'Distance updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    }
  };

  const clear = async () => {
    setError(null);
    setBusy(true);
    try {
      await save(
        { home_latitude: null, home_longitude: null },
        'Home location removed. Teachers will need the QR code.'
      );
      setIsSet(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-white/80 p-3 text-sm">
      <button
        type="button"
        onClick={() => setIsOpen(open => !open)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="font-medium text-slate-800">
          Home location for check-in
        </span>
        <span className={isSet ? 'text-emerald-700' : 'text-slate-500'}>
          {isSet === null ? '…' : isSet ? 'Set' : 'Not set'}
        </span>
      </button>

      {isOpen && (
        <div className="mt-3 space-y-3">
          <p className="text-slate-600">
            Stand where {studentName}&apos;s lessons happen and save the
            location. Teachers can then check in with their fingerprint or Face
            ID, and the app confirms they are here. Without it they scan your QR
            code.
          </p>

          <label className="block text-slate-700">
            <span className="mb-1 block font-medium">
              How close must the teacher be?
            </span>
            <select
              value={radius}
              onChange={event => changeRadius(Number(event.target.value))}
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
            >
              {RADIUS_OPTIONS.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
              {!RADIUS_OPTIONS.some(option => option.value === radius) && (
                <option value={radius}>{radius} m</option>
              )}
            </select>
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={useCurrentLocation}
              disabled={busy}
              className="rounded-lg bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-700 disabled:opacity-60"
            >
              {busy
                ? 'Working…'
                : isSet
                  ? 'Update to where I am now'
                  : 'Use where I am now'}
            </button>
            {isSet && (
              <button
                type="button"
                onClick={clear}
                disabled={busy}
                className="rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-60"
              >
                Remove
              </button>
            )}
          </div>

          {message && (
            <p role="status" className="text-emerald-700">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
