'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ChevronRight,
  Circle,
  CircleCheck,
  MessageCircle,
  Plus,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { visitSummaryMessage, whatsappShareUrl } from '@/lib/whatsapp';
import type { StudentProfile, TeacherProfile } from '@/types';
import type { TimesheetEntry } from '@/services/timesheet.service';
import { ProviderSharing } from './ProviderSharing';
import { ForgottenVisits } from './ForgottenVisits';
import { isForgottenVisit } from '@/lib/visits/forgotten';
import { apiFetch } from '@/lib/api-client';
import { ACTIVITY_GROUPS } from '@/lib/activity-options';
import {
  formatDay,
  formatHm,
  formatMinutes,
  startOfWeek,
  visitMinutes,
} from './format';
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
  /** Reloads the visits, for example after a forgotten one is ended. */
  onVisitsChanged?: () => void;
  /** The children workspace, shown between the summary and the updates. */
  children?: React.ReactNode;
}

/** The parts of a lesson-notes sheet the page uses. */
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
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function nameOf<T extends { id: string; name: string; userId?: string }>(
  list: T[],
  id: string
): string | undefined {
  return list.find(x => x.id === id || x.userId === id)?.name;
}

const dayKey = (iso: string) => new Date(iso).toDateString();

/** Lesson notes for every child, loaded once per set of children. */
function useLessonSheets(students: StudentProfile[]) {
  const [sheets, setSheets] = useState<LessonSheet[] | null>(null);
  const key = students.map(s => s.id).join(',');
  useEffect(() => {
    let cancelled = false;
    if (!key) {
      setSheets([]);
      return;
    }
    Promise.all(
      key.split(',').map(async id => {
        try {
          const res = await apiFetch(
            `/api/data-sheets/student?studentId=${id}`
          );
          if (!res.ok) {
            return [];
          }
          const body = await res.json();
          return (Array.isArray(body) ? body : []) as LessonSheet[];
        } catch {
          return [];
        }
      })
    ).then(lists => {
      if (!cancelled) {
        setSheets(lists.flat().filter(s => !s.isTemplate));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return sheets;
}

/* ------------------------------------------------------------------ */
/* Zone A – the forest summary banner                                  */
/* ------------------------------------------------------------------ */

interface NextAction {
  kind: 'live' | 'todo' | 'clear';
  text: string;
  cta?: { label: string; onClick?: () => void; href?: string };
}

function SummaryBanner({
  weekMinutes,
  weekVisits,
  averageMinutes,
  weekStart,
  now,
  visits,
  action,
  moreCount,
}: {
  weekMinutes: number;
  weekVisits: number;
  averageMinutes: number;
  weekStart: number;
  now: number;
  visits: TimesheetEntry[];
  action: NextAction;
  moreCount: number;
}) {
  const today = Math.floor((now - weekStart) / DAY_MS);
  const pace =
    averageMinutes > 0
      ? Math.min(
          100,
          (weekMinutes / Math.max(averageMinutes, weekMinutes)) * 100
        )
      : weekMinutes > 0
        ? 100
        : 0;
  const days = DAY_LETTERS.map((letter, i) => {
    const from = weekStart + i * DAY_MS;
    const list = visits.filter(v => {
      const t = new Date(v.check_in_time).getTime();
      return t >= from && t < from + DAY_MS;
    });
    return {
      letter,
      label: new Date(from).toLocaleDateString('en-GB', { weekday: 'long' }),
      count: list.length,
      minutes: list.reduce((m, v) => m + visitMinutes(v, now), 0),
    };
  });

  const ctaBase =
    'inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
  const ctaClass = `${ctaBase} bg-white/10 text-white ring-1 ring-inset ring-white/20 hover:bg-white/20`;
  const ctaSolid = `${ctaBase} bg-white text-gk-forest hover:bg-white/90`;

  return (
    <section
      aria-label="This week at a glance"
      className="grid overflow-hidden rounded-2xl bg-gk-forest text-white shadow-[0_12px_32px_-12px_rgba(27,67,50,0.55)] md:grid-cols-3 md:divide-x md:divide-white/15"
    >
      {/* Weekly hours */}
      <div className="p-6">
        <p className="text-sm font-medium text-white/70">Tutoring this week</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="tabular font-display text-[34px] font-semibold leading-none tracking-tight">
            {formatHm(weekMinutes)}
          </p>
          <span className="tabular rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white/85 ring-1 ring-inset ring-white/15">
            {weekVisits} {weekVisits === 1 ? 'visit' : 'visits'} logged
          </span>
        </div>
        <div
          className="mt-5 h-1.5 overflow-hidden rounded-full bg-white/15"
          role="img"
          aria-label={
            averageMinutes > 0
              ? `${formatMinutes(weekMinutes)} this week against a four-week average of ${formatMinutes(averageMinutes)}`
              : 'No earlier weeks to compare with yet'
          }
        >
          <div
            className="h-full rounded-full bg-gk-gold transition-[width] duration-500"
            style={{ width: `${pace}%` }}
          />
        </div>
        <p className="tabular mt-2 text-xs text-white/65">
          {averageMinutes > 0
            ? `4-week average ${formatHm(averageMinutes)}`
            : 'Your first weeks build the average'}
        </p>
      </div>

      {/* Weekly cadence */}
      <div className="border-t border-white/15 p-6 md:border-t-0">
        <p className="text-sm font-medium text-white/70">Weekly rhythm</p>
        <ol
          className="mt-4 grid grid-cols-7 gap-1.5"
          aria-label="Visits by day this week"
        >
          {days.map((d, i) => {
            const active = d.count > 0;
            const isToday = i === today;
            const tip = active
              ? `${d.label}: ${d.count} ${d.count === 1 ? 'visit' : 'visits'} · ${formatMinutes(d.minutes)}`
              : `${d.label}: no visits`;
            return (
              <li
                key={i}
                title={tip}
                aria-label={tip}
                className="group flex flex-col items-center gap-2"
              >
                <span
                  aria-hidden="true"
                  className={`flex h-10 w-full max-w-[36px] items-center justify-center rounded-full text-xs font-semibold transition-all duration-150 group-hover:-translate-y-0.5 ${
                    active
                      ? 'bg-gk-gold text-gk-forest shadow-[0_0_14px_rgba(229,169,59,0.45)]'
                      : i > today
                        ? 'bg-white/5 text-white/40'
                        : 'bg-white/10 text-white/60'
                  } ${isToday ? 'ring-2 ring-gk-gold ring-offset-2 ring-offset-gk-forest' : ''}`}
                >
                  {active ? d.count : d.letter}
                </span>
                <span
                  aria-hidden="true"
                  className={`text-[11px] font-medium ${isToday ? 'text-gk-gold' : 'text-white/55'}`}
                >
                  {d.letter}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="tabular mt-4 text-xs text-white/65">
          {days.filter(d => d.count > 0).length} of 7 days with a visit
          {averageMinutes > 0 &&
            (weekMinutes >= averageMinutes
              ? ' · ahead of your usual week'
              : ' · building up to your usual week')}
        </p>
      </div>

      {/* Next action */}
      <div className="flex flex-col border-t border-white/15 p-6 md:border-t-0">
        <p className="text-sm font-medium text-white/70">
          {action.kind === 'live'
            ? 'Happening now'
            : action.kind === 'todo'
              ? 'Next for you'
              : 'All in order'}
        </p>
        <p className="mt-2 flex items-start gap-2.5 text-[15px] font-medium leading-snug">
          <span
            aria-hidden="true"
            className={`mt-1.5 h-2 w-2 flex-none rounded-full ${
              action.kind === 'live'
                ? 'animate-pulse bg-[#86EFAC] motion-reduce:animate-none'
                : action.kind === 'todo'
                  ? 'bg-gk-gold'
                  : 'bg-[#86EFAC]'
            }`}
          />
          <span>
            {action.text}
            {moreCount > 0 && (
              <span className="mt-0.5 block text-xs font-normal text-white/60">
                +{moreCount} more to look at
              </span>
            )}
          </span>
        </p>
        <div className="mt-auto flex flex-wrap gap-2 pt-5">
          {action.cta?.onClick && (
            <button
              type="button"
              onClick={action.cta.onClick}
              className={ctaSolid}
            >
              {action.cta.label}
            </button>
          )}
          {action.cta?.href && (
            <a href={action.cta.href} className={ctaSolid}>
              {action.cta.label}
            </a>
          )}
          <Link href="/parent/dashboard?tab=sessions" className={ctaClass}>
            View full visit log
            <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Zone C – recent tutor updates                                       */
/* ------------------------------------------------------------------ */

function RecentUpdates({
  visits,
  students,
  teachers,
  sheets,
  onOpenNotes,
}: {
  visits: TimesheetEntry[];
  students: StudentProfile[];
  teachers: TeacherProfile[];
  sheets: LessonSheet[] | null;
  onOpenNotes?: ((student: StudentProfile) => void) | undefined;
}) {
  const recent = [...visits]
    .sort((a, b) => b.check_in_time.localeCompare(a.check_in_time))
    .slice(0, 6);

  return (
    <section
      aria-labelledby="updates-title"
      className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.06)] sm:p-6"
    >
      <div className="flex items-baseline justify-between gap-3 px-2 sm:px-3">
        <h2
          id="updates-title"
          className="font-display text-lg font-semibold tracking-tight text-gk-ink"
        >
          Recent tutor updates
        </h2>
        <Link
          href="/parent/dashboard?tab=sessions"
          className="text-sm font-semibold text-gk-brand underline-offset-4 hover:underline"
        >
          All visits
        </Link>
      </div>

      {recent.length === 0 ? (
        <p className="px-2 py-6 text-sm text-gk-muted sm:px-3">
          No visits yet. When a tutor checks in at your home, the visit and
          their lesson notes appear here.
        </p>
      ) : (
        <ul className="mt-2">
          {recent.map(v => {
            const student = students.find(s => s.id === v.student_id);
            const tutor = nameOf(teachers, v.teacher_id) ?? 'Tutor';
            const index = students.findIndex(s => s.id === v.student_id);
            const tone = toneFor(index < 0 ? 0 : index);
            const sheet = sheets?.find(
              sh =>
                sh.studentId === v.student_id &&
                dayKey(sh.date) === dayKey(v.check_in_time)
            );
            const done =
              sheet?.activities.filter(a => a.completed !== false) ?? [];
            const comment = done.find(a =>
              a.observations?.trim()
            )?.observations;
            const tutorNote = v.visit_note?.trim();
            const summary = tutorNote
              ? `${tutor}: “${tutorNote}”`
              : sheet
                ? [
                    done.length > 0
                      ? `${done.length} ${done.length === 1 ? 'activity' : 'activities'}: ${done
                          .slice(0, 3)
                          .map(a => a.activityName)
                          .join(', ')}${done.length > 3 ? '…' : ''}`
                      : sheet.title,
                    comment ? `“${comment}”` : '',
                  ]
                    .filter(Boolean)
                    .join(' – ')
                : v.status === 'checked_in'
                  ? isForgottenVisit(v)
                    ? 'Never ended – enter when the tutor left'
                    : 'Lesson in progress'
                  : 'No lesson notes for this visit yet';
            const neverEnded = isForgottenVisit(v);
            const live = v.status === 'checked_in' && !neverEnded;
            const endedByParent = (v.notes ?? '').includes('Ended by parent');
            return (
              <li
                key={v.id}
                className="flex items-center border-b border-slate-100 last:border-0"
              >
                <button
                  type="button"
                  onClick={() => student && onOpenNotes?.(student)}
                  disabled={!student || !onOpenNotes}
                  className="flex w-full items-center gap-3.5 rounded-lg px-2 py-3.5 text-left transition-colors duration-150 hover:bg-slate-50/80 disabled:cursor-default sm:px-3"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 flex-none items-center justify-center rounded-full font-display text-sm font-semibold"
                    style={{ background: tone.bg, color: tone.fg }}
                  >
                    {tutor.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-gk-ink">
                      {student?.name ?? 'Your child'} · Tutoring session
                    </span>
                    <span className="tabular block text-xs text-gk-subtle">
                      {tutor} · {formatDay(v.check_in_time)}
                      {!live &&
                        !neverEnded &&
                        ` · ${formatMinutes(visitMinutes(v))}`}
                    </span>
                    <span
                      className={`mt-1 line-clamp-1 text-[13px] ${sheet || tutorNote ? 'text-slate-600' : 'text-gk-subtle'}`}
                    >
                      {summary}
                    </span>
                  </span>
                  {neverEnded ? (
                    <span className="hidden flex-none items-center rounded-full bg-gk-err-bg px-2.5 py-1 text-xs font-semibold text-gk-err-fg sm:inline-flex">
                      Not ended
                    </span>
                  ) : endedByParent ? (
                    <span className="hidden flex-none items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-gk-muted sm:inline-flex">
                      Ended by you
                    </span>
                  ) : live ? (
                    <span className="hidden flex-none items-center gap-1.5 rounded-full bg-gk-ochre-tint px-2.5 py-1 text-xs font-semibold text-gk-wait-fg sm:inline-flex">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gk-ochre motion-reduce:animate-none" />
                      In progress
                    </span>
                  ) : (
                    <span className="hidden flex-none items-center gap-1 rounded-full bg-gk-ok-bg px-2.5 py-1 text-xs font-semibold text-gk-ok-fg sm:inline-flex">
                      <ShieldCheck
                        size={13}
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      Verified check-out
                    </span>
                  )}
                  <ChevronRight
                    size={18}
                    strokeWidth={STROKE}
                    className="flex-none text-gk-subtle"
                    aria-hidden="true"
                  />
                </button>
                {!live && v.check_out_time && (
                  <a
                    href={whatsappShareUrl(
                      visitSummaryMessage({
                        tutor,
                        child: student?.name ?? '',
                        startedAt: v.check_in_time,
                        endedAt: v.check_out_time,
                        minutes: visitMinutes(v),
                      })
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Share this visit on WhatsApp (opens WhatsApp)`}
                    title="Share on WhatsApp"
                    className="flex h-11 w-11 flex-none items-center justify-center rounded-lg text-gk-subtle hover:bg-gk-sage-tint hover:text-gk-brand"
                  >
                    <MessageCircle
                      size={18}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */

/**
 * The parent's Overview: a forest summary banner (hours, weekly rhythm,
 * next action), the children workspace passed in as children, then the
 * recent tutor updates. Uses only data the page already loads plus the
 * lesson notes the drawer already reads.
 */
export default function ParentHome({
  students,
  teachers,
  sessions,
  onAddStudent,
  onAddTeacher,
  onAssignTeachers,
  onOpenNotes,
  onVisitsChanged,
  children,
}: ParentHomeProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  const sheets = useLessonSheets(students);

  const forgotten = sessions.filter(s => isForgottenVisit(s, now));
  const live = sessions.filter(
    s => s.status === 'checked_in' && !isForgottenVisit(s, now)
  );
  const weekStart = startOfWeek(new Date(now)).getTime();
  const thisWeek = sessions.filter(
    s => new Date(s.check_in_time).getTime() >= weekStart
  );
  const weekMinutes = thisWeek.reduce(
    (sum, s) => sum + visitMinutes(s, now),
    0
  );
  // Average of the four full weeks before this one, counting only weeks
  // after the first recorded visit so a new family isn't averaged with zeros.
  const firstVisit = sessions.reduce(
    (min, s) => Math.min(min, new Date(s.check_in_time).getTime()),
    Infinity
  );
  let avgTotal = 0;
  let avgWeeks = 0;
  for (let w = 1; w <= 4; w++) {
    const from = weekStart - w * 7 * DAY_MS;
    const to = from + 7 * DAY_MS;
    if (to <= firstVisit) {
      break;
    }
    avgWeeks += 1;
    avgTotal += sessions
      .filter(s => {
        const t = new Date(s.check_in_time).getTime();
        return t >= from && t < to;
      })
      .reduce((sum, s) => sum + visitMinutes(s, now), 0);
  }
  const averageMinutes = avgWeeks > 0 ? avgTotal / avgWeeks : 0;

  // What the parent should look at, most urgent first.
  const actions: NextAction[] = [];
  forgotten.forEach(v =>
    actions.push({
      kind: 'todo',
      text: `${nameOf(teachers, v.teacher_id) ?? 'A tutor'}’s visit with ${
        nameOf(students, v.student_id)?.split(' ')[0] ?? 'your child'
      } on ${formatDay(v.check_in_time)} was never ended`,
      cta: { label: 'Set the end time', href: '#forgotten-visits' },
    })
  );
  live.forEach(v =>
    actions.push({
      kind: 'live',
      text: `${nameOf(teachers, v.teacher_id) ?? 'Your tutor'} is with ${
        nameOf(students, v.student_id)?.split(' ')[0] ?? 'your child'
      } · ${formatHm(visitMinutes(v, now))} so far`,
    })
  );
  students.forEach(s => {
    const first = s.name.split(' ')[0];
    if (!(s.assignedTeachers ?? []).length) {
      actions.push({
        kind: 'todo',
        text: `${first} has no tutor yet`,
        cta: { label: 'Assign a tutor', onClick: onAssignTeachers },
      });
    }
    const chosen = ACTIVITY_GROUPS.reduce(
      (n, g) => n + ((s[g.field] as string[] | undefined)?.length ?? 0),
      0
    );
    if (chosen === 0) {
      actions.push({
        kind: 'todo',
        text: `Choose what tutors record for ${first}`,
        cta: { label: 'Choose activities', href: `#child-${s.id}` },
      });
    }
  });
  if (sheets) {
    const noted = new Set(
      sheets.map(sh => `${sh.studentId}|${dayKey(sh.date)}`)
    );
    const seen = new Set<string>();
    sessions
      .filter(
        s =>
          s.status === 'checked_out' &&
          now - new Date(s.check_in_time).getTime() < 7 * DAY_MS &&
          !noted.has(`${s.student_id}|${dayKey(s.check_in_time)}`)
      )
      .sort((a, b) => b.check_in_time.localeCompare(a.check_in_time))
      .forEach(s => {
        const k = `${s.student_id}|${dayKey(s.check_in_time)}`;
        if (seen.has(k)) {
          return;
        }
        seen.add(k);
        const student = students.find(x => x.id === s.student_id);
        actions.push({
          kind: 'todo',
          text: `No lesson notes yet for ${
            student?.name.split(' ')[0] ?? 'your child'
          } on ${formatDay(s.check_in_time)}`,
          ...(student && onOpenNotes
            ? {
                cta: {
                  label: 'Open lesson notes',
                  onClick: () => onOpenNotes(student),
                },
              }
            : {}),
        });
      });
  }
  const completedThisWeek = thisWeek.filter(s => s.status === 'checked_out');
  const primary: NextAction = actions[0] ?? {
    kind: 'clear',
    text:
      thisWeek.length === 0
        ? 'No visits yet this week.'
        : `All ${completedThisWeek.length} ${completedThisWeek.length === 1 ? 'visit' : 'visits'} this week ended and recorded.`,
  };

  const steps = [
    {
      done: students.length > 0,
      label: 'Add your child',
      action: { label: 'Add child', onClick: onAddStudent, icon: Plus },
    },
    {
      done: teachers.length > 0,
      label: 'Add a tutor',
      action: { label: 'Add tutor', onClick: onAddTeacher, icon: UserPlus },
    },
    {
      done: sessions.length > 0,
      label: 'First visit recorded',
      action: { label: 'Assign tutors', onClick: onAssignTeachers, icon: Plus },
    },
  ];
  const nextStep = steps.find(s => !s.done);

  return (
    <div className="flex flex-col gap-8">
      <SummaryBanner
        weekMinutes={weekMinutes}
        weekVisits={thisWeek.length}
        averageMinutes={averageMinutes}
        weekStart={weekStart}
        now={now}
        visits={thisWeek}
        action={primary}
        moreCount={Math.max(0, actions.length - 1)}
      />

      <ForgottenVisits
        visits={forgotten}
        tutorName={v => nameOf(teachers, v.teacher_id) ?? 'Your tutor'}
        childName={v =>
          nameOf(students, v.student_id)?.split(' ')[0] ?? 'your child'
        }
        {...(onVisitsChanged ? { onChanged: onVisitsChanged } : {})}
      />

      <ProviderSharing />

      {nextStep && (
        <section
          aria-label="Finish setting up"
          className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_10px_-3px_rgba(15,23,42,0.06)]"
        >
          <h2 className="font-display text-lg font-semibold tracking-tight text-gk-ink">
            Finish setting up
          </h2>
          <ol className="mt-3 grid gap-2 sm:grid-cols-3">
            {steps.map(step => {
              const Icon = step.action.icon;
              return (
                <li
                  key={step.label}
                  className="flex items-center gap-3 rounded-xl bg-gk-canvas px-4 py-3"
                >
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
                  {step === nextStep && (
                    <button
                      type="button"
                      onClick={step.action.onClick}
                      className="inline-flex min-h-[36px] flex-none items-center gap-1.5 rounded-lg bg-gk-forest px-3 text-sm font-semibold text-white"
                    >
                      <Icon size={15} strokeWidth={STROKE} aria-hidden="true" />
                      {step.action.label}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {children}

      <RecentUpdates
        visits={sessions}
        students={students}
        teachers={teachers}
        sheets={sheets}
        onOpenNotes={onOpenNotes}
      />
    </div>
  );
}
