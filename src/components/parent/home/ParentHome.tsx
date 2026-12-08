'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CircleCheck, Circle, NotebookPen, Plus, UserPlus } from 'lucide-react';
import type { StudentProfile, TeacherProfile } from '@/types';
import type { TimesheetEntry } from '@/services/timesheet.service';
import {
  formatClock,
  formatDay,
  formatMinutes,
  startOfWeek,
  visitMinutes,
} from './format';

interface ParentHomeProps {
  students: StudentProfile[];
  teachers: TeacherProfile[];
  sessions: TimesheetEntry[];
  onAddStudent: () => void;
  onAddTeacher: () => void;
  onAssignTeachers: () => void;
}

const STROKE = 1.75;

function nameOf<T extends { id: string; name: string; userId?: string }>(
  list: T[],
  id: string
): string | undefined {
  return list.find(x => x.id === id || x.userId === id)?.name;
}

/** The live ring: how much of a 90-minute lesson has gone. */
function PresenceRing({ minutes }: { minutes: number }) {
  const r = 30;
  const circ = 2 * Math.PI * r;
  const frac = Math.min(1, minutes / 90);
  return (
    <div className="relative flex h-[76px] w-[76px] flex-none items-center justify-center">
      <svg
        width="76"
        height="76"
        viewBox="0 0 76 76"
        className="absolute inset-0"
        aria-hidden="true"
      >
        <circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          stroke="#E7EFEA"
          strokeWidth="7"
        />
        <circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          stroke="#1E4D3B"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${circ * frac} ${circ}`}
          transform="rotate(-90 38 38)"
        />
      </svg>
      <span className="tabular font-display text-base font-bold text-gk-ink">
        {Math.floor(minutes / 60)}:
        {String(Math.floor(minutes % 60)).padStart(2, '0')}
      </span>
    </div>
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

  const notes = useMemo(
    () =>
      sessions
        .filter(s => s.notes && s.notes.trim().length > 0)
        .sort(
          (a, b) =>
            new Date(b.check_in_time).getTime() -
            new Date(a.check_in_time).getTime()
        )
        .slice(0, 3),
    [sessions]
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

  return (
    <div className="mb-10 flex flex-col gap-6">
      {/* Here now */}
      {live.map(visit => {
        const minutes = visitMinutes(visit, now);
        const tutor = nameOf(teachers, visit.teacher_id) ?? 'Your tutor';
        const child = nameOf(students, visit.student_id) ?? 'your child';
        return (
          <section
            key={visit.id}
            aria-label="Happening now"
            className="flex items-center gap-5 rounded-2xl border border-gk-line bg-white p-5 sm:p-6"
          >
            <PresenceRing minutes={minutes} />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gk-brand">Here now</p>
              <p className="mt-0.5 font-display text-lg font-bold text-gk-ink sm:text-xl">
                {tutor} is with {child}
              </p>
              <p className="tabular mt-0.5 text-sm text-gk-muted">
                Since {formatClock(visit.check_in_time)} ·{' '}
                {formatMinutes(minutes)} so far
              </p>
            </div>
          </section>
        );
      })}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* This week */}
        <section className="rounded-2xl border border-gk-line bg-white p-6">
          <h2 className="text-sm font-semibold text-gk-muted">This week</h2>
          <p className="tabular mt-2 font-display text-3xl font-bold text-gk-ink">
            {formatMinutes(weekMinutes)}
          </p>
          <p className="tabular mt-1 text-sm text-gk-muted">
            {thisWeek.length} {thisWeek.length === 1 ? 'visit' : 'visits'}
          </p>
          <Link
            href="/parent/dashboard?tab=sessions"
            className="mt-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-gk-brand underline-offset-4 hover:underline"
          >
            See all visits
          </Link>
        </section>

        {/* Next step, or the setup checklist */}
        <section className="rounded-2xl border border-gk-line bg-white p-6 lg:col-span-2">
          {nextStep ? (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-lg font-bold text-gk-ink">
                  Finish setting up
                </h2>
                <span className="tabular text-sm text-gk-muted">
                  {stepsDone} of {steps.length} done
                </span>
              </div>
              <ol className="mt-3 divide-y divide-gk-line">
                {steps.map(step => {
                  const Icon = step.action.icon;
                  const isNext = step === nextStep;
                  return (
                    <li
                      key={step.label}
                      className="flex items-center gap-3 py-3"
                    >
                      {step.done ? (
                        <CircleCheck
                          size={22}
                          strokeWidth={STROKE}
                          className="flex-none text-gk-ok-fg"
                          aria-label="Done"
                        />
                      ) : (
                        <Circle
                          size={22}
                          strokeWidth={STROKE}
                          className="flex-none text-gk-line-strong"
                          aria-label="Not done yet"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p
                          className={
                            step.done
                              ? 'text-gk-subtle line-through'
                              : 'font-semibold text-gk-ink'
                          }
                        >
                          {step.label}
                        </p>
                        {!step.done && (
                          <p className="text-sm text-gk-muted">{step.hint}</p>
                        )}
                      </div>
                      {isNext && (
                        <button
                          type="button"
                          onClick={step.action.onClick}
                          className="inline-flex min-h-[44px] flex-none items-center gap-2 rounded-xl bg-gk-brand px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover"
                        >
                          <Icon
                            size={18}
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
              <h2 className="font-display text-lg font-bold text-gk-ink">
                Latest notes from tutors
              </h2>
              {notes.length === 0 ? (
                <p className="mt-3 text-sm text-gk-muted">
                  No notes yet. When a tutor adds a note at check-out, it shows
                  here.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-gk-line">
                  {notes.map(n => (
                    <li key={n.id} className="flex gap-3 py-3">
                      <NotebookPen
                        size={20}
                        strokeWidth={STROKE}
                        className="mt-0.5 flex-none text-gk-subtle"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-sm text-gk-muted">
                          <span className="font-semibold text-gk-ink">
                            {nameOf(teachers, n.teacher_id) ?? 'Tutor'}
                          </span>{' '}
                          with {nameOf(students, n.student_id) ?? 'your child'}{' '}
                          ·{' '}
                          <span className="tabular">
                            {formatDay(n.check_in_time)}
                          </span>
                        </p>
                        <p className="mt-1 line-clamp-2 text-gk-ink">
                          {n.notes}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
