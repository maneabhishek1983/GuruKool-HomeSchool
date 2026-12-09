'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, MessageSquareQuote, NotebookPen, X } from 'lucide-react';
import {
  COOPERATION_SCALE,
  behaviourOf,
  categoryLabel,
  cooperationOf,
} from '@/lib/lesson-notes';

const STROKE = 1.75;

interface DataSheet {
  id: string;
  studentId: string;
  teacherId?: string;
  parentId: string;
  date: string;
  title: string;
  description?: string;
  activities: DataSheetActivity[];
  progressSummary?: {
    overallProgress: number;
    areasOfStrength: string[];
    areasForImprovement: string[];
  };
  challenges?: { description: string }[];
  prompts?: unknown[];
  notes?: string;
  isTemplate?: boolean;
  templateName?: string;
  createdAt: string;
  updatedAt: string;
}

interface DataSheetActivity {
  activityId?: string;
  activityName: string;
  activityType: string;
  completed?: boolean;
  cooperationLevel?: string;
  behaviour?: string;
  observations?: string;
  status?: string;
  description?: string;
  rating?: number;
}

interface DataSheetsViewerProps {
  studentId: string;
  studentName: string;
  onClose: () => void;
}

function longDay(date: string): string {
  return new Date(date).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function CooperationPill({ value }: { value?: string | undefined }) {
  const c = cooperationOf(value);
  if (!c) return null;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold"
      style={{ background: c.bg, color: c.fg }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: c.dot }}
        aria-hidden="true"
      />
      {c.label}
    </span>
  );
}

/** One lesson's notes. */
function LessonCard({
  sheet,
  open,
  onToggle,
}: {
  sheet: DataSheet;
  open: boolean;
  onToggle: () => void;
}) {
  const done = sheet.activities.filter(a => a.completed !== false);
  const withComments = done.filter(a => a.observations?.trim()).length;

  return (
    <li className="rounded-2xl border border-gk-line bg-white">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-start justify-between gap-3 p-4 text-left sm:p-5"
      >
        <span className="min-w-0">
          <span className="block font-display font-bold text-gk-ink">
            {longDay(sheet.date)}
          </span>
          <span className="tabular mt-0.5 block text-sm text-gk-muted">
            {done.length} {done.length === 1 ? 'activity' : 'activities'}
            {withComments > 0 &&
              ` · ${withComments} ${withComments === 1 ? 'comment' : 'comments'}`}
          </span>
          {!open && done.length > 0 && (
            <span className="mt-2 flex gap-1" aria-hidden="true">
              {done.slice(0, 12).map((a, i) => (
                <span
                  key={i}
                  className="h-2 w-2 rounded-full"
                  style={{
                    background:
                      cooperationOf(a.cooperationLevel)?.dot ?? '#CBD5E1',
                  }}
                />
              ))}
            </span>
          )}
        </span>
        <ChevronDown
          size={20}
          strokeWidth={STROKE}
          aria-hidden="true"
          className={`mt-1 flex-none text-gk-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="border-t border-gk-line px-4 pb-4 sm:px-5">
          <ul className="divide-y divide-gk-line">
            {done.map((a, i) => {
              const b = behaviourOf(a.behaviour);
              return (
                <li
                  key={`${a.activityId ?? a.activityName}-${i}`}
                  className="py-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="font-semibold text-gk-ink">
                      {a.activityName}
                      <span className="ml-2 text-xs font-normal text-gk-subtle">
                        {categoryLabel(a.activityType)}
                      </span>
                    </p>
                    <CooperationPill value={a.cooperationLevel} />
                  </div>
                  {b && <p className="mt-1 text-sm text-gk-muted">{b.label}</p>}
                  {(a.observations || a.description) && (
                    <p className="mt-2 flex gap-2 rounded-xl bg-gk-canvas p-3 text-sm text-gk-ink">
                      <MessageSquareQuote
                        size={16}
                        strokeWidth={STROKE}
                        className="mt-0.5 flex-none text-gk-subtle"
                        aria-hidden="true"
                      />
                      {a.observations || a.description}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>

          {sheet.notes && (
            <div className="mt-2 rounded-xl bg-gk-brand-tint p-3 text-sm text-gk-ink">
              <p className="font-semibold">Tutor&apos;s note</p>
              <p className="mt-1">{sheet.notes}</p>
            </div>
          )}
          {sheet.challenges && sheet.challenges.length > 0 && (
            <div className="mt-2 rounded-xl bg-gk-wait-bg p-3 text-sm text-gk-wait-fg">
              <p className="font-semibold">Challenges</p>
              <ul className="mt-1 list-disc pl-5">
                {sheet.challenges.map((c, i) => (
                  <li key={i}>{c.description}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * A child's lesson notes as a slide-over: how co-operation has gone overall,
 * what has been practised most (with the last five lessons as dots), then
 * each lesson, newest first.
 */
export const DataSheetsViewer: React.FC<DataSheetsViewerProps> = ({
  studentId,
  studentName,
  onClose,
}) => {
  const [dataSheets, setDataSheets] = useState<DataSheet[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDataSheets = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(
        `/api/data-sheets/student?studentId=${studentId}`
      );
      if (response.ok) {
        const sheets: DataSheet[] = await response.json();
        setDataSheets(sheets);
        if (sheets[0]) setOpenId(sheets[0].id);
      } else {
        console.error('Failed to fetch data sheets');
      }
    } catch (error) {
      console.error('Error loading data sheets:', error);
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    loadDataSheets();
  }, [loadDataSheets]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const sheets = useMemo(
    () =>
      dataSheets
        .filter(s => !s.isTemplate)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [dataSheets]
  );
  const all = sheets.flatMap(s =>
    s.activities
      .filter(a => a.completed !== false)
      .map(a => ({ ...a, date: s.date }))
  );
  const mix = COOPERATION_SCALE.map(c => ({
    ...c,
    count: all.filter(a => a.cooperationLevel === c.value).length,
  }));
  const rated = mix.reduce((n, c) => n + c.count, 0);

  // Most practised: name → cooperation of each time, oldest first.
  const practised = useMemo(() => {
    const byName = new Map<
      string,
      { type: string; levels: (string | undefined)[] }
    >();
    [...all].reverse().forEach(a => {
      const entry = byName.get(a.activityName) ?? {
        type: a.activityType,
        levels: [],
      };
      entry.levels.push(a.cooperationLevel);
      byName.set(a.activityName, entry);
    });
    return [...byName.entries()]
      .sort((a, b) => b[1].levels.length - a[1].levels.length)
      .slice(0, 5);
  }, [all]);

  const firstName = studentName.split(' ')[0];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <motion.div
        className="absolute inset-0 bg-gk-ink/30 backdrop-blur-[2px]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        onClick={onClose}
        aria-hidden="true"
      />
      <motion.aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="lesson-notes-title"
        initial={{ x: 40, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        className="relative flex h-full w-full max-w-xl flex-col border-l border-white/60 bg-white/90 shadow-gk-pop backdrop-blur-md"
      >
        <header className="flex items-start justify-between gap-3 border-b border-gk-hairline px-5 py-4 sm:px-6">
          <div>
            <h2
              id="lesson-notes-title"
              className="font-display text-xl font-bold text-gk-ink"
            >
              Lesson notes
            </h2>
            <p className="text-sm text-gk-muted">{studentName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-xl text-gk-muted hover:bg-slate-100 hover:text-gk-ink"
          >
            <X size={20} strokeWidth={STROKE} aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {loading ? (
            <div className="space-y-3" aria-busy="true" aria-label="Loading">
              {[0, 1, 2].map(i => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-2xl bg-white"
                />
              ))}
            </div>
          ) : sheets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gk-line-strong bg-white p-8 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gk-brand-tint">
                <NotebookPen
                  size={22}
                  strokeWidth={STROKE}
                  className="text-gk-brand"
                  aria-hidden="true"
                />
              </span>
              <p className="mt-3 font-display text-lg font-bold text-gk-ink">
                No lesson notes yet
              </p>
              <ol className="mx-auto mt-3 max-w-xs space-y-2 text-left text-sm text-gk-muted">
                <li>
                  <span className="font-semibold text-gk-ink">1.</span> On{' '}
                  {firstName}&apos;s card, open &ldquo;What tutors record&rdquo;
                  and choose the activities.
                </li>
                <li>
                  <span className="font-semibold text-gk-ink">2.</span> After
                  each lesson the tutor notes how each one went. It shows up
                  here.
                </li>
              </ol>
            </div>
          ) : (
            <>
              {/* How it's going */}
              <section className="rounded-2xl border border-gk-line bg-white p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-display font-bold text-gk-ink">
                    How it&apos;s going
                  </h3>
                  <p className="tabular text-sm text-gk-muted">
                    {sheets.length} {sheets.length === 1 ? 'lesson' : 'lessons'}{' '}
                    · {all.length}{' '}
                    {all.length === 1 ? 'activity' : 'activities'}
                  </p>
                </div>
                {rated > 0 ? (
                  <>
                    <div
                      className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-100"
                      role="img"
                      aria-label={`Co-operation across all activities: ${mix
                        .filter(c => c.count)
                        .map(c => `${c.label} ${c.count}`)
                        .join(', ')}`}
                    >
                      {mix.map(c =>
                        c.count ? (
                          <span
                            key={c.value}
                            style={{
                              width: `${(c.count / rated) * 100}%`,
                              background: c.dot,
                            }}
                          />
                        ) : null
                      )}
                    </div>
                    <ul
                      className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gk-muted"
                      aria-hidden="true"
                    >
                      {mix
                        .filter(c => c.count)
                        .reverse()
                        .map(c => (
                          <li
                            key={c.value}
                            className="flex items-center gap-1.5"
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ background: c.dot }}
                            />
                            {c.label}
                            <span className="tabular font-semibold text-gk-ink">
                              {c.count}
                            </span>
                          </li>
                        ))}
                    </ul>
                  </>
                ) : (
                  <p className="mt-2 text-sm text-gk-muted">
                    No co-operation ratings yet.
                  </p>
                )}

                {practised.length > 0 && (
                  <>
                    <h4 className="mt-5 text-sm font-semibold text-gk-muted">
                      Practised most
                    </h4>
                    <ul className="mt-2 divide-y divide-gk-line">
                      {practised.map(([name, { type, levels }]) => (
                        <li
                          key={name}
                          className="flex items-center justify-between gap-3 py-2"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-gk-ink">
                              {name}
                            </span>
                            <span className="text-xs text-gk-subtle">
                              {categoryLabel(type)} ·{' '}
                              <span className="tabular">{levels.length}×</span>
                            </span>
                          </span>
                          <span
                            className="flex flex-none items-center gap-1"
                            role="img"
                            aria-label={`Last ${Math.min(5, levels.length)} times: ${levels
                              .slice(-5)
                              .map(l => cooperationOf(l)?.label ?? 'not rated')
                              .join(', ')}`}
                          >
                            {levels.slice(-5).map((l, i) => (
                              <span
                                key={i}
                                className="h-2.5 w-2.5 rounded-full"
                                style={{
                                  background:
                                    cooperationOf(l)?.dot ?? '#CBD5E1',
                                }}
                              />
                            ))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>

              {/* Lessons */}
              <h3 className="mb-3 mt-6 font-display font-bold text-gk-ink">
                Lessons
              </h3>
              <ul className="space-y-3">
                <AnimatePresence initial={false}>
                  {sheets.map(sheet => (
                    <LessonCard
                      key={sheet.id}
                      sheet={sheet}
                      open={openId === sheet.id}
                      onToggle={() =>
                        setOpenId(id => (id === sheet.id ? null : sheet.id))
                      }
                    />
                  ))}
                </AnimatePresence>
              </ul>
            </>
          )}
        </div>
      </motion.aside>
    </div>
  );
};

export default DataSheetsViewer;
