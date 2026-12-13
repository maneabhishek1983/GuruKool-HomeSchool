'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import {
  defaultEndTime,
  describeLength,
  toLocalInputValue,
} from '@/lib/visits/forgotten';

/**
 * Asks when the tutor left and ends the visit at that time. Used from the
 * Visits list and from Home when a visit was never checked out of.
 */
export function EndVisitForm({
  sessionId,
  checkInTime,
  onEnded,
  onCancel,
  compact = false,
  hideCancel = false,
  question = 'When did the tutor leave?',
}: {
  sessionId: string;
  checkInTime: string;
  onEnded: () => void;
  onCancel: () => void;
  compact?: boolean;
  hideCancel?: boolean;
  /** The label above the time box. */
  question?: string;
}) {
  const [value, setValue] = useState(() =>
    toLocalInputValue(defaultEndTime(checkInTime))
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const endedAt = new Date(value);
    if (Number.isNaN(endedAt.getTime())) {
      setError('Enter a valid date and time.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const response = await apiFetch(`/api/teacher-sessions/${sessionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endedAt: endedAt.toISOString() }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(
          data.message || data.error || 'Could not end the visit'
        );
      }
      onEnded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not end the visit');
    } finally {
      setIsSaving(false);
    }
  };

  const fieldId = `end-visit-${sessionId}`;
  return (
    <div
      className={`flex flex-wrap items-end gap-2 rounded-xl ${compact ? 'bg-slate-50 p-3' : ''}`}
    >
      <label htmlFor={fieldId} className="text-sm font-semibold text-gk-ink">
        {question}
        <input
          id={fieldId}
          type="datetime-local"
          value={value}
          min={toLocalInputValue(new Date(checkInTime))}
          max={toLocalInputValue(new Date())}
          onChange={event => setValue(event.target.value)}
          className="mt-1 block min-h-[44px] rounded-lg border border-gk-line bg-white px-3 text-[15px] font-normal text-neutral-900"
        />
      </label>
      <button
        type="button"
        onClick={() => void save()}
        disabled={isSaving}
        className="min-h-[44px] rounded-lg bg-gk-brand px-4 text-sm font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-60"
      >
        {isSaving ? 'Saving…' : 'End the visit'}
      </button>
      {!hideCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] rounded-lg px-3 text-sm font-semibold text-gk-muted hover:bg-slate-100"
        >
          Cancel
        </button>
      )}
      <p className="w-full text-sm text-gk-muted">
        {describeLength(checkInTime, value)}
      </p>
      {error && (
        <p role="alert" className="w-full text-sm text-gk-err-fg">
          {error}
        </p>
      )}
    </div>
  );
}
