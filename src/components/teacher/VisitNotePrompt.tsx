'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, NotebookPen } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

interface RecentVisit {
  id: string;
  studentName: string | null;
  startedAt: string;
  endedAt: string;
  minutes: number | null;
  note: string | null;
  noteUpdatedAt: string | null;
}

interface NotesResponse {
  maxLength: number;
  windowHours: number;
  visits: RecentVisit[];
}

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
  });
}

function dayOf(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const fmt = (x: Date) =>
    x.toLocaleDateString('en-GB', { timeZone: 'Europe/London' });
  if (fmt(d) === fmt(today)) {
    return 'today';
  }
  const yesterday = new Date(today.getTime() - 86400000);
  if (fmt(d) === fmt(yesterday)) {
    return 'yesterday';
  }
  return d.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/London',
  });
}

/**
 * Asks the tutor for a short note on each visit that ended in the last
 * 48 hours. The note goes to the family and into the monthly report.
 * Works the same whichever way the tutor checked out.
 */
export function VisitNotePrompt({
  refreshKey = 0,
  className = '',
}: {
  /** Change it to reload, for example after a check-out. */
  refreshKey?: number;
  className?: string;
}) {
  const [data, setData] = useState<NotesResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/teacher-sessions/notes');
      if (!res.ok) {
        return;
      }
      const json = (await res.json()) as NotesResponse;
      setData(json);
      setDrafts(prev => {
        const next = { ...prev };
        for (const v of json.visits) {
          if (next[v.id] === undefined) {
            next[v.id] = v.note ?? '';
          }
        }
        return next;
      });
    } catch {
      // The prompt is optional; stay hidden if it cannot load.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (!data || data.visits.length === 0) {
    return null;
  }

  const save = async (visit: RecentVisit) => {
    const note = drafts[visit.id] ?? '';
    setSaving(visit.id);
    setErrors(e => ({ ...e, [visit.id]: '' }));
    try {
      const res = await apiFetch(`/api/teacher-sessions/${visit.id}/note`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        note?: string | null;
        noteUpdatedAt?: string | null;
      };
      if (!res.ok) {
        setErrors(e => ({
          ...e,
          [visit.id]: json.error ?? 'Could not save the note. Try again.',
        }));
        return;
      }
      setData(d =>
        d
          ? {
              ...d,
              visits: d.visits.map(v =>
                v.id === visit.id
                  ? {
                      ...v,
                      note: json.note ?? null,
                      noteUpdatedAt: json.noteUpdatedAt ?? null,
                    }
                  : v
              ),
            }
          : d
      );
      setSaved(s => ({ ...s, [visit.id]: true }));
      setEditing(e => ({ ...e, [visit.id]: false }));
    } catch {
      setErrors(e => ({
        ...e,
        [visit.id]: 'Could not save the note. Check your connection.',
      }));
    } finally {
      setSaving(null);
    }
  };

  return (
    <section
      aria-labelledby="visit-notes-heading"
      className={`rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card ${className}`}
    >
      <h2
        id="visit-notes-heading"
        className="flex items-center gap-2 font-display text-lg font-semibold text-gk-ink"
      >
        <NotebookPen className="h-5 w-5 text-gk-brand" strokeWidth={1.75} />
        Notes on your recent visits
      </h2>
      <p className="mt-1 text-sm text-gk-muted">
        The family sees your note, and it goes in their monthly report. You can
        add or change it for {data.windowHours} hours after the visit.
      </p>

      <ul className="mt-4 space-y-4">
        {data.visits.map(visit => {
          const draft = drafts[visit.id] ?? '';
          const hasNote = !!visit.note;
          const open = !hasNote || editing[visit.id];
          const fieldId = `visit-note-${visit.id}`;
          const label = `${visit.studentName ?? 'Visit'}, ${dayOf(
            visit.endedAt
          )} ${timeOf(visit.startedAt)}–${timeOf(visit.endedAt)}`;
          return (
            <li
              key={visit.id}
              className="border-t border-gk-hairline pt-4 first:border-0 first:pt-0"
            >
              <label
                htmlFor={fieldId}
                className="block text-sm font-semibold text-gk-ink"
              >
                {label}
              </label>
              {open ? (
                <>
                  <textarea
                    id={fieldId}
                    value={draft}
                    maxLength={data.maxLength}
                    rows={3}
                    onChange={e =>
                      setDrafts(d => ({ ...d, [visit.id]: e.target.value }))
                    }
                    placeholder="What you covered, how it went, anything the family should know."
                    className="mt-2 w-full rounded-lg border border-gk-line bg-white px-3 py-2 text-[15px] text-neutral-900 placeholder:text-gk-subtle focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/30"
                  />
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="tabular text-xs text-gk-subtle">
                      {draft.length}/{data.maxLength}
                    </span>
                    <button
                      type="button"
                      onClick={() => void save(visit)}
                      disabled={
                        saving === visit.id || (!hasNote && draft.trim() === '')
                      }
                      className="rounded-lg bg-gk-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-gk-brand-hover disabled:opacity-50"
                    >
                      {saving === visit.id ? 'Saving…' : 'Save note'}
                    </button>
                  </div>
                </>
              ) : (
                <div className="mt-2 flex items-start justify-between gap-3">
                  <p className="whitespace-pre-line text-[15px] text-gk-ink">
                    {visit.note}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setEditing(e => ({ ...e, [visit.id]: true }))
                    }
                    className="flex-none text-sm font-semibold text-gk-brand hover:underline"
                  >
                    Change
                  </button>
                </div>
              )}
              {saved[visit.id] && !open && (
                <p className="mt-1 flex items-center gap-1 text-xs text-gk-ok-fg">
                  <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Saved. The family can see it.
                </p>
              )}
              {errors[visit.id] && (
                <p role="alert" className="mt-1 text-sm text-gk-err-fg">
                  {errors[visit.id]}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
