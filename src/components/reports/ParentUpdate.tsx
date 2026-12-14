'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

/**
 * The parent's own account of the term: written by the parent, read by
 * anyone the report is shared with, printed with the report.
 */
export function ParentUpdate({
  studentId,
  term,
  initial,
  canWrite,
}: {
  studentId: string;
  term: string;
  initial: string;
  canWrite: boolean;
}) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [editing, setEditing] = useState(canWrite && !initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [draftSource, setDraftSource] = useState<'template' | 'ai' | null>(
    null
  );

  const helpMeWrite = async () => {
    if (
      draft.trim() &&
      !window.confirm('Replace what you have written with a new draft?')
    ) {
      return;
    }
    setDrafting(true);
    setError(null);
    try {
      const res = await apiFetch('/api/parent/education-updates/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, term }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        draft?: string;
        source?: 'template' | 'ai';
        error?: string;
      };
      if (!res.ok || !body.draft) {
        setError(body.error ?? 'Could not make a draft. Try again.');
        return;
      }
      setDraft(body.draft);
      setDraftSource(body.source ?? 'template');
    } finally {
      setDrafting(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch('/api/parent/education-updates', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, term, body: draft }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? 'Could not save your update. Try again.');
        return;
      }
      setSaved(draft.trim());
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  if (!canWrite && !saved) {
    return null;
  }
  return (
    <section className="mt-8 break-inside-avoid">
      <h2 className="font-display text-lg font-semibold">
        Parent&rsquo;s update, {term}
      </h2>
      {editing ? (
        <div className="print:hidden">
          <label
            htmlFor="parent-update"
            className="mt-2 block text-sm text-gk-muted"
          >
            In your own words: what your child is learning this term, how it is
            going and what comes next. Anyone you share this report with reads
            it.
          </label>
          <textarea
            id="parent-update"
            value={draft}
            maxLength={4000}
            rows={6}
            onChange={e => setDraft(e.target.value)}
            className="mt-2 w-full rounded-lg border border-gk-line bg-white px-3 py-2 text-[15px] text-neutral-900"
          />
          {draftSource && (
            <p className="mt-2 text-xs text-gk-muted">
              {draftSource === 'ai'
                ? 'Draft worded with AI from your recorded visits; the figures were checked against your records.'
                : 'Draft made from your recorded visits.'}{' '}
              Check it, finish the last three lines in your own words, then
              save.
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void helpMeWrite()}
              disabled={drafting || busy}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-gk-line px-4 text-sm font-semibold text-gk-ink hover:bg-gk-sage-tint disabled:opacity-50"
            >
              <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
              {drafting ? 'Drafting…' : 'Help me write this'}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy}
              className="min-h-[44px] rounded-lg bg-gk-brand px-4 text-sm font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Save update'}
            </button>
            {saved && (
              <button
                type="button"
                onClick={() => {
                  setDraft(saved);
                  setEditing(false);
                }}
                className="min-h-[44px] rounded-lg px-3 text-sm font-semibold text-gk-muted hover:bg-slate-100"
              >
                Cancel
              </button>
            )}
            <span className="tabular ml-auto text-xs text-gk-subtle">
              {draft.length}/4000
            </span>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-gk-err-fg">
              {error}
            </p>
          )}
        </div>
      ) : (
        <>
          <p className="mt-2 whitespace-pre-line text-[15px]">{saved}</p>
          {canWrite && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="mt-2 text-sm font-semibold text-gk-brand hover:underline print:hidden"
            >
              Change
            </button>
          )}
        </>
      )}
    </section>
  );
}
