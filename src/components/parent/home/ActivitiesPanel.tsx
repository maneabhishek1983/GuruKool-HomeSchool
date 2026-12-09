'use client';

import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import type { StudentProfile } from '@/types';
import { ACTIVITY_GROUPS, type ActivityField } from '@/lib/activity-options';
import type { ChildTone } from './tones';

const STROKE = 1.75;

type Selection = Record<ActivityField, string[]>;

function selectionOf(student: StudentProfile): Selection {
  const out = {} as Selection;
  ACTIVITY_GROUPS.forEach(g => {
    out[g.field] = [...((student[g.field] as string[] | undefined) ?? [])];
  });
  return out;
}

interface ActivitiesPanelProps {
  student: StudentProfile;
  tone: ChildTone;
  /** Saves the six activity lists on the student; resolves false on failure. */
  onSave: (updates: Selection) => Promise<boolean>;
  /** Footer style: no border, a counter pill instead of a sentence. */
  bare?: boolean;
}

/**
 * "What tutors record": the parent picks (or types) the activities that
 * appear on every lesson's notes. The tutor then marks each one done, rates
 * cooperation and behaviour and adds a comment.
 */
export default function ActivitiesPanel({
  student,
  tone,
  onSave,
  bare = false,
}: ActivitiesPanelProps) {
  const saved = useMemo(() => selectionOf(student), [student]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Selection>(saved);
  const [group, setGroup] = useState<ActivityField>(ACTIVITY_GROUPS[0].field);
  const [custom, setCustom] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle'
  );

  const chosen = ACTIVITY_GROUPS.flatMap(g =>
    saved[g.field].map(name => ({ name, label: g.label }))
  );
  const draftCount = ACTIVITY_GROUPS.reduce(
    (n, g) => n + draft[g.field].length,
    0
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const current = ACTIVITY_GROUPS.find(g => g.field === group)!;
  const options = [
    ...current.options,
    ...draft[group].filter(
      n => !(current.options as readonly string[]).includes(n)
    ),
  ];

  const toggle = (name: string) => {
    setState('idle');
    setDraft(d => ({
      ...d,
      [group]: d[group].includes(name)
        ? d[group].filter(n => n !== name)
        : [...d[group], name],
    }));
  };

  const addCustom = () => {
    const name = custom.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!name) return;
    setState('idle');
    setDraft(d =>
      d[group].some(n => n.toLowerCase() === name.toLowerCase())
        ? d
        : { ...d, [group]: [...d[group], name] }
    );
    setCustom('');
  };

  const save = async () => {
    setState('saving');
    const ok = await onSave(draft);
    setState(ok ? 'saved' : 'error');
    if (ok) setOpen(false);
  };

  return (
    <section className={bare ? '' : 'rounded-xl border border-gk-line'}>
      <button
        type="button"
        onClick={() => {
          setDraft(saved);
          setState('idle');
          setOpen(v => !v);
        }}
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-3 text-left ${bare ? 'min-h-[44px]' : 'min-h-[52px] px-4'}`}
      >
        {bare ? (
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="text-sm font-semibold text-gk-ink">
              What tutors record
            </span>
            <span
              className={`tabular rounded-full px-2 py-0.5 text-xs font-semibold ${
                chosen.length === 0
                  ? 'bg-gk-ochre-tint text-gk-wait-fg'
                  : 'bg-white text-gk-muted ring-1 ring-inset ring-slate-200'
              }`}
            >
              {chosen.length === 0
                ? 'None chosen'
                : `${chosen.length} ${chosen.length === 1 ? 'activity' : 'activities'}`}
            </span>
          </span>
        ) : (
          <span>
            <span className="block text-sm font-semibold text-gk-ink">
              What tutors record
            </span>
            <span className="block text-sm text-gk-muted">
              {chosen.length === 0
                ? 'Nothing chosen yet – lesson notes stay empty'
                : `${chosen.length} ${chosen.length === 1 ? 'activity' : 'activities'} on each lesson's notes`}
            </span>
          </span>
        )}
        <ChevronDown
          size={18}
          strokeWidth={STROKE}
          aria-hidden="true"
          className={`flex-none text-gk-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {!bare && !open && chosen.length > 0 && (
        <ul
          className="flex flex-wrap gap-1.5 px-4 pb-4"
          aria-label="Activities tutors record"
        >
          {chosen.slice(0, 8).map(a => (
            <li
              key={`${a.label}-${a.name}`}
              className="rounded-full px-2.5 py-1 text-xs font-medium"
              style={{ background: tone.bg, color: tone.fg }}
            >
              {a.name}
            </li>
          ))}
          {chosen.length > 8 && (
            <li className="px-1 py-1 text-xs text-gk-subtle">
              +{chosen.length - 8} more
            </li>
          )}
        </ul>
      )}

      {open && (
        <div className={bare ? 'pb-2 pt-1' : 'border-t border-gk-line p-4'}>
          <p className="text-sm text-gk-muted">
            Choose what {student.name.split(' ')[0]}&apos;s tutor should note
            after each lesson. For each one they mark it done, rate cooperation
            and behaviour, and add a comment.
          </p>

          <div
            role="tablist"
            aria-label="Activity groups"
            className="-mx-1 mt-4 flex gap-1 overflow-x-auto px-1 pb-1"
          >
            {ACTIVITY_GROUPS.map(g => {
              const n = draft[g.field].length;
              const active = g.field === group;
              return (
                <button
                  key={g.field}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setGroup(g.field)}
                  className={`inline-flex min-h-[40px] flex-none items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors duration-150 ${
                    active
                      ? 'bg-gk-ink text-white'
                      : 'bg-slate-100 text-gk-muted hover:text-gk-ink'
                  }`}
                >
                  {g.label}
                  {n > 0 && (
                    <span
                      className={`tabular rounded-full px-1.5 text-xs ${active ? 'bg-white/20' : 'bg-white'}`}
                    >
                      {n}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <ul className="mt-3 flex flex-wrap gap-2" role="tabpanel">
            {options.map(name => {
              const on = draft[group].includes(name);
              return (
                <li key={name}>
                  <button
                    type="button"
                    onClick={() => toggle(name)}
                    aria-pressed={on}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 text-sm transition-colors duration-150"
                    style={
                      on
                        ? {
                            background: tone.bg,
                            color: tone.fg,
                            borderColor: tone.edge,
                          }
                        : { borderColor: '#E2E8F0', color: '#475569' }
                    }
                  >
                    {on && (
                      <Check size={14} strokeWidth={2.25} aria-hidden="true" />
                    )}
                    {name}
                  </button>
                </li>
              );
            })}
          </ul>

          <form
            className="mt-3 flex gap-2"
            onSubmit={e => {
              e.preventDefault();
              addCustom();
            }}
          >
            <label className="sr-only" htmlFor={`custom-${student.id}`}>
              Add your own {current.label.toLowerCase()} activity
            </label>
            <input
              id={`custom-${student.id}`}
              value={custom}
              onChange={e => setCustom(e.target.value)}
              placeholder={`Add your own, e.g. "Times tables to 12"`}
              maxLength={80}
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-gk-line px-3 text-sm text-gk-ink placeholder:text-gk-subtle focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20"
            />
            <button
              type="submit"
              disabled={!custom.trim()}
              className="inline-flex min-h-[44px] flex-none items-center gap-1.5 rounded-xl border border-gk-line px-3 text-sm font-semibold text-gk-ink transition-colors duration-150 hover:bg-slate-50 disabled:opacity-50"
            >
              <Plus size={16} strokeWidth={2} aria-hidden="true" />
              Add
            </button>
          </form>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-gk-line pt-4">
            <p className="tabular text-sm text-gk-muted" aria-live="polite">
              {state === 'error'
                ? "Couldn't save. Check your connection and try again."
                : `${draftCount} chosen`}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-gk-muted hover:text-gk-ink"
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={!dirty || state === 'saving'}
                className="inline-flex min-h-[44px] items-center rounded-xl bg-gk-brand px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover disabled:opacity-50"
              >
                {state === 'saving' ? 'Saving…' : 'Save activities'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
