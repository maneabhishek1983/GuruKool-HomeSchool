'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ChevronRight,
  Circle,
  CircleCheck,
  Plus,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { ACTIVITY_GROUPS } from '@/lib/activity-options';
import type { StudentProfile, TeacherProfile } from '@/types';
import type { TimesheetEntry } from '@/services/timesheet.service';
import { formatDay, formatMinutes, startOfWeek, visitMinutes } from './format';
import { toneFor } from './tones';

interface ParentHomeProps {
  students: StudentProfile[];
  teachers: TeacherProfile[];
  sessions: TimesheetEntry[];
  onAddStudent: () => void;
  onAddTeacher: () => void;
  onAssignTeachers: () => void;
  /** Opens a child's lesson notes. */
  onOpenNotes?: (student: StudentProfile) => void;
}

/** The parts of a lesson-notes sheet the feed uses. */
interface LessonSheet {
  id: string;
  studentId: string;
  date: string;
  title: string;
  isTemplate?: boolean;
  activities: {
    activityName: string;
    completed?: boolean;
    observations?: string;
  }[];
}

const STROKE = 1.75;

function nameOf<T extends { id: string; name: string; userId?: string }>(
  list: T[],
  id: string
): string | undefined {
  return list.find(x => x.id === id || x.userId === id)?.name;
}

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * Monday to Sunday, with a dot in each child's colour for every day a tutor
 * visited them. Today is ringed.
 */
function WeekStrip({
  weekStart,
  now,
  visits,
  students,
}: {
  weekStart: number;
  now: number;
  visits: TimesheetEntry[];
  students: StudentProfile[];
}) {
  const dayMs = 24 * 60 * 60 * 1000;
  const today = Math.floor((now - weekStart) / dayMs);
  const days = DAY_LETTERS.map((letter, i) => {
    const from = new Date(weekStart);
    from.setDate(from.getDate() + i);
    const to = new Date(from);
    to.setDate(to.getDate() + 1);
    const kids = students
      .map((student, index) => ({ student, index }))
      .filter(({ student }) =>
        visits.some(v => {
          const t = new Date(v.check_in_time).getTime();
          return (
            v.student_id === student.id &&
            t >= from.getTime() &&
            t < to.getTime()
          );
        })
      );
    const dayVisits = visits.filter(v => {
      const t = new Date(v.check_in_time).getTime();
      return t >= from.getTime() && t < to.getTime();
    });
    const minutes = dayVisits.reduce((m, v) => m + visitMinutes(v, now), 0);
    return { letter, date: from, kids, count: dayVisits.length, minutes };
  });

  return (
    <ol
      className="mt-5 grid grid-cols-7 gap-1"
      aria-label="Visits by day this week"
    >
      {days.map((d, i) => {
        const label = d.date.toLocaleDateString('en-GB', {
          weekday: 'long',
        });
        const names = d.kids.map(k => k.student.name.split(' ')[0]);
        return (
          <li
            key={i}
            title={
              d.count
                ? `${label}: ${d.count} ${d.count === 1 ? 'visit' : 'visits'} · ${formatMinutes(d.minutes)}`
                : `${label}: no visits`
            }
            className="group flex flex-col items-center gap-1.5"
            aria-label={
              names.length
                ? `${label}: visit for ${names.join(' and ')}`
                : `${label}: no visit`
            }
          >
            <span
              className={`text-xs font-semibold ${i === today ? 'text-gk-ink' : 'text-gk-subtle'}`}
              aria-hidden="true"
            >
              {d.letter}
            </span>
            <span
              aria-hidden="true"
              className={`flex h-9 w-full max-w-[34px] items-center justify-center gap-0.5 rounded-full transition-colors duration-150 group-hover:bg-slate-100 ${
                i === today
                  ? 'bg-gk-ochre-tint ring-1 ring-gk-ochre'
                  : i > today
                    ? 'bg-transparent'
                    : 'bg-gk-canvas'
              }`}
            >
              {d.kids.slice(0, 3).map(k => (
                <span
                  key={k.student.id}
                  className="h-2 w-2 rounded-full"
                  style={{ background: toneFor(k.index).edge }}
                />
              ))}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The top of the parent's Home: who is here now, what needs doing, this
 * week's visits and the latest notes from tutors. Uses only data the page
 * already loads.
 */
export default function ParentHome({
  students,
  teachers,
  sessions,
  onAddStudent,
  onAddTeacher,
  onAssignTeachers,
  onOpenNotes,
}: ParentHomeProps) {
  // Re-render each half minute so the live timer moves.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const live = sessions.filter(s => s.status === 'checked_in');
  const weekStart = startOfWeek(new Date(now)).getTime();
  const thisWeek = sessions.filter(
    s => new Date(s.check_in_time).getTime() >= weekStart
  );
  const weekMinutes = thisWeek.reduce(
    (sum, s) => sum + visitMinutes(s, now),
    0
  );

  const steps = [
    {
      done: students.length > 0,
      label: 'Add your child',
      hint: 'Name, age and what they are learning',
      action: { label: 'Add child', onClick: onAddStudent, icon: Plus },
    },
    {
      done: teachers.length > 0,
      label: 'Add a tutor',
      hint: 'They sign in with their own account',
      action: { label: 'Add tutor', onClick: onAddTeacher, icon: UserPlus },
    },
    {
      done: sessions.length > 0,
      label: 'First visit recorded',
      hint: 'Assign the tutor to your child, then they check in at your home',
      action: { label: 'Assign tutors', onClick: onAssignTeachers, icon: Plus },
    },
  ];
  const stepsDone = steps.filter(s => s.done).length;
  const nextStep = steps.find(s => !s.done);

  // Lesson notes for the feed and for "no notes yet" reminders.
  const [sheets, setSheets] = useState<LessonSheet[] | null>(null);
  const studentKey = students.map(s => s.id).join(',');
  useEffect(() => {
    let cancelled = false;
    if (!studentKey) {
      setSheets([]);
      return;
    }
    Promise.all(
      studentKey.split(',').map(async id => {
        try {
          const res = await apiFetch(
            `/api/data-sheets/student?studentId=${id}`
          );
          if (!res.ok) return [];
          const body = await res.json();
          return (Array.isArray(body) ? body : []) as LessonSheet[];
        } catch {
          return [];
        }
      })
    ).then(lists => {
      if (!cancelled) setSheets(lists.flat().filter(s => !s.isTemplate));
    });
    return () => {
      cancelled = true;
    };
  }, [studentKey]);

  const lastWeekStart = weekStart - 7 * 24 * 60 * 60 * 1000;
  const lastWeekMinutes = sessions
    .filter(s => {
      const t = new Date(s.check_in_time).getTime();
      return t >= lastWeekStart && t < weekStart;
    })
    .reduce((sum, s) => sum + visitMinutes(s, now), 0);
  const diff = weekMinutes - lastWeekMinutes;

  const dayKey = (iso: string) => new Date(iso).toDateString();
  const visitDays = new Set(
    sessions
      .filter(s => s.status === 'checked_out')
      .map(s => `${s.student_id}|${dayKey(s.check_in_time)}`)
  );

  const feed = (sheets ?? [])
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);

  // Things that need the parent, from data already on the page.
  const attention: {
    key: string;
    tone: 'live' | 'todo';
    text: string;
    href?: string;
    onClick?: () => void;
  }[] = [];
  live.forEach(v =>
    attention.push({
      key: `live-${v.id}`,
      tone: 'live',
      text: `${nameOf(teachers, v.teacher_id) ?? 'Tutor'} is with ${
        nameOf(students, v.student_id)?.split(' ')[0] ?? 'your child'
      } now · ${formatMinutes(visitMinutes(v, now))}`,
    })
  );
  students.forEach(s => {
    const first = s.name.split(' ')[0];
    if (!(s.assignedTeachers ?? []).length) {
      attention.push({
        key: `tutor-${s.id}`,
        tone: 'todo',
        text: `${first} has no tutor yet`,
        onClick: onAssignTeachers,
      });
    }
    const chosen = ACTIVITY_GROUPS.reduce(
      (n, g) => n + ((s[g.field] as string[] | undefined)?.length ?? 0),
      0
    );
    if (chosen === 0) {
      attention.push({
        key: `acts-${s.id}`,
        tone: 'todo',
        text: `Choose what tutors record for ${first}`,
        href: `#child-${s.id}`,
      });
    }
  });
  if (sheets) {
    // A finished visit in the last week with no lesson notes that day.
    const noted = new Set(
      sheets.map(sh => `${sh.studentId}|${new Date(sh.date).toDateString()}`)
    );
    const missing = sessions
      .filter(
        s =>
          s.status === 'checked_out' &&
          now - new Date(s.check_in_time).getTime() < 7 * 24 * 60 * 60 * 1000 &&
          !noted.has(`${s.student_id}|${dayKey(s.check_in_time)}`)
      )
      .sort((a, b) => b.check_in_time.localeCompare(a.check_in_time));
    const seen = new Set<string>();
    missing.forEach(s => {
      const k = `${s.student_id}|${dayKey(s.check_in_time)}`;
      if (seen.has(k) || seen.size >= 2) return;
      seen.add(k);
      attention.push({
        key: `notes-${k}`,
        tone: 'todo',
        text: `No lesson notes for ${
          nameOf(students, s.student_id)?.split(' ')[0] ?? 'your child'
        } on ${formatDay(s.check_in_time)}`,
      });
    });
  }

  const card =
    'min-w-0 rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card sm:p-6';

  return (
    <div className="mb-10 grid gap-4 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1.35fr]">
      {/* Weekly pulse */}
      <section
        className={`${card} flex flex-col`}
        aria-labelledby="pulse-title"
      >
        <h2 id="pulse-title" className="text-sm font-medium text-gk-muted">
          This week
        </h2>
        <p className="tabular mt-2 font-display text-[32px] font-semibold leading-none tracking-tight text-gk-ink">
          {formatMinutes(weekMinutes)}
        </p>
        <p className="tabular mt-2 text-sm text-gk-muted">
          {thisWeek.length} {thisWeek.length === 1 ? 'visit' : 'visits'}
        </p>
        {(lastWeekMinutes > 0 || weekMinutes > 0) && (
          <p
            className={`tabular mt-0.5 text-xs font-medium ${
              diff > 0
                ? 'text-gk-ok-fg'
                : diff < 0
                  ? 'text-gk-wait-fg'
                  : 'text-gk-subtle'
            }`}
          >
            {diff === 0
              ? 'Same as last week'
              : `${diff > 0 ? '+' : '−'}${formatMinutes(Math.abs(diff))} vs last week`}
          </p>
        )}
        <WeekStrip
          weekStart={weekStart}
          now={now}
          visits={thisWeek}
          students={students}
        />
        <Link
          href="/parent/dashboard?tab=sessions"
          className="mt-auto inline-flex min-h-[44px] items-center gap-1 pt-4 text-sm font-semibold text-gk-brand underline-offset-4 hover:underline"
        >
          View all visits
          <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
        </Link>
      </section>

      {/* Needs your attention, or setup while it isn't finished */}
      <section className={card} aria-labelledby="attention-title">
        {nextStep ? (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <h2
                id="attention-title"
                className="font-display text-base font-semibold text-gk-ink"
              >
                Finish setting up
              </h2>
              <span className="tabular text-sm text-gk-muted">
                {stepsDone} of {steps.length}
              </span>
            </div>
            <ol className="mt-3 space-y-1">
              {steps.map(step => {
                const Icon = step.action.icon;
                const isNext = step === nextStep;
                return (
                  <li key={step.label} className="flex items-center gap-3 py-2">
                    {step.done ? (
                      <CircleCheck
                        size={20}
                        strokeWidth={STROKE}
                        className="flex-none text-gk-ok-fg"
                        aria-label="Done"
                      />
                    ) : (
                      <Circle
                        size={20}
                        strokeWidth={STROKE}
                        className="flex-none text-gk-line-strong"
                        aria-label="Not done yet"
                      />
                    )}
                    <span
                      className={`min-w-0 flex-1 text-sm ${step.done ? 'text-gk-subtle line-through' : 'font-medium text-gk-ink'}`}
                    >
                      {step.label}
                    </span>
                    {isNext && (
                      <button
                        type="button"
                        onClick={step.action.onClick}
                        className="inline-flex min-h-[40px] flex-none items-center gap-1.5 rounded-xl bg-gk-brand px-3 text-sm font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover"
                      >
                        <Icon
                          size={16}
                          strokeWidth={STROKE}
                          aria-hidden="true"
                        />
                        {step.action.label}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <h2
                id="attention-title"
                className="font-display text-base font-semibold text-gk-ink"
              >
                Needs your attention
              </h2>
              {attention.length > 0 && (
                <span className="tabular rounded-full bg-gk-ochre-tint px-2 py-0.5 text-xs font-semibold text-gk-wait-fg">
                  {attention.length}
                </span>
              )}
            </div>
            {attention.length === 0 ? (
              <div className="mt-6 flex flex-col items-center text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gk-sage-tint">
                  <CircleCheck
                    size={22}
                    strokeWidth={STROKE}
                    className="text-gk-brand"
                    aria-hidden="true"
                  />
                </span>
                <p className="mt-3 font-medium text-gk-ink">All set</p>
                <p className="mt-0.5 text-sm text-gk-muted">
                  Nothing needs you right now.
                </p>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-gk-hairline">
                {attention.slice(0, 5).map(item => {
                  const body = (
                    <>
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 h-2 w-2 flex-none rounded-full ${
                          item.tone === 'live' ? 'bg-[#3F9E66]' : 'bg-gk-ochre'
                        }`}
                      />
                      <span className="min-w-0 flex-1 text-sm text-gk-ink">
                        {item.text}
                      </span>
                      {(item.href || item.onClick) && (
                        <ChevronRight
                          size={16}
                          strokeWidth={STROKE}
                          className="mt-0.5 flex-none text-gk-subtle"
                          aria-hidden="true"
                        />
                      )}
                    </>
                  );
                  const cls = 'flex w-full items-start gap-3 py-2.5 text-left';
                  return (
                    <li key={item.key}>
                      {item.href ? (
                        <a
                          href={item.href}
                          className={`${cls} rounded-lg hover:bg-slate-50`}
                        >
                          {body}
                        </a>
                      ) : item.onClick ? (
                        <button
                          type="button"
                          onClick={item.onClick}
                          className={`${cls} rounded-lg hover:bg-slate-50`}
                        >
                          {body}
                        </button>
                      ) : (
                        <div className={cls}>{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </section>

      {/* Latest lesson notes */}
      <section
        className={`${card} md:col-span-2 xl:col-span-1`}
        aria-labelledby="notes-title"
      >
        <h2
          id="notes-title"
          className="font-display text-base font-semibold text-gk-ink"
        >
          Latest lesson notes
        </h2>
        {sheets === null ? (
          <div className="mt-4 space-y-3" aria-busy="true">
            {[0, 1].map(i => (
              <div
                key={i}
                className="h-12 animate-pulse rounded-xl bg-slate-100"
              />
            ))}
          </div>
        ) : feed.length === 0 ? (
          <p className="mt-3 text-sm text-gk-muted">
            No lesson notes yet. After each lesson the tutor notes what was
            covered and how it went; it appears here.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-gk-hairline">
            {feed.map(sheet => {
              const student = students.find(s => s.id === sheet.studentId);
              const done = sheet.activities.filter(a => a.completed !== false);
              const comment = done.find(a =>
                a.observations?.trim()
              )?.observations;
              const names = done.map(a => a.activityName);
              const headline =
                names.length > 2
                  ? `${names.slice(0, 2).join(', ')} +${names.length - 2}`
                  : names.join(', ') || sheet.title;
              const verified = visitDays.has(
                `${sheet.studentId}|${new Date(sheet.date).toDateString()}`
              );
              return (
                <li key={sheet.id}>
                  <button
                    type="button"
                    onClick={() => student && onOpenNotes?.(student)}
                    className="flex w-full items-start gap-3 rounded-lg py-3 text-left transition-colors duration-150 hover:bg-slate-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-gk-ink">
                        {headline}
                      </span>
                      {comment && (
                        <span className="mt-0.5 line-clamp-1 block text-sm text-gk-muted">
                          “{comment}”
                        </span>
                      )}
                      <span className="tabular mt-1 block text-xs text-gk-subtle">
                        {student?.name.split(' ')[0] ?? 'Child'} ·{' '}
                        {formatDay(sheet.date)} · {done.length}{' '}
                        {done.length === 1 ? 'activity' : 'activities'}
                      </span>
                    </span>
                    {verified && (
                      <span className="inline-flex flex-none items-center gap-1 rounded-full bg-gk-ok-bg px-2 py-0.5 text-xs font-semibold text-gk-ok-fg">
                        <ShieldCheck
                          size={13}
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        Verified
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
