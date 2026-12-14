import {
  londonDate,
  monthRange,
  type NotesInput,
  type VisitInput,
} from '@/lib/evidence/report';
import { termMonths } from '@/lib/terms';
import type { Scope } from '@/lib/provider/scopes';

/**
 * A term on one page: hours month by month, by tutor, the subjects in the
 * lesson notes, weeks with no visit and anything to check. Every figure is
 * worked out here from the visits; nothing is estimated or written by AI.
 */
export interface TermSummary {
  child: { id: string; name: string };
  term: string;
  generatedAt: string;
  /** The term has not ended yet. */
  inProgress: boolean;
  months: Array<{
    month: string;
    label: string;
    visits: number;
    minutes: number;
    future: boolean;
  }>;
  totals: {
    visits: number;
    minutes: number;
    /** Weeks of the term so far (Monday to Sunday) with at least one visit. */
    weeksWithVisits: number;
    weeksSoFar: number;
    openVisits: number;
    lateEndedVisits: number;
    questionedVisits: number;
  };
  byTutor: Array<{ tutor: string; visits: number; minutes: number }>;
  /** Lesson-note titles and the number of days each was recorded. */
  subjects: Array<{ subject: string; days: number }>;
}

const DAY = 86400000;

function mondayOf(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - back * DAY).toISOString().slice(0, 10);
}

function minutesOf(v: VisitInput): number {
  if (typeof v.minutes === 'number') {
    return Math.max(0, v.minutes);
  }
  if (!v.endedAt) {
    return 0;
  }
  return Math.max(
    0,
    Math.round(
      (new Date(v.endedAt).getTime() - new Date(v.startedAt).getTime()) / 60000
    )
  );
}

export function buildTermSummary(input: {
  child: { id: string; name: string };
  term: string;
  visits: VisitInput[];
  notes: NotesInput[];
  now?: Date;
}): TermSummary {
  const now = input.now ?? new Date();
  const today = londonDate(now.toISOString());
  const months = termMonths(input.term);
  const finished = input.visits.filter(v => v.endedAt);

  const monthRows = months.map(month => {
    const own = finished.filter(
      v => londonDate(v.startedAt).slice(0, 7) === month
    );
    return {
      month,
      label: new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-GB', {
        month: 'long',
      }),
      visits: own.length,
      minutes: own.reduce((s, v) => s + minutesOf(v), 0),
      future: `${month}-01` > today,
    };
  });

  // Weeks of the term that have started, Monday to Sunday.
  const first = months[0] ?? today.slice(0, 7);
  const last = months[months.length - 1] ?? first;
  const termStart = `${first}-01`;
  const termEnd = londonDate(
    new Date(monthRange(last).to.getTime() - 1).toISOString()
  );
  const until = today < termEnd ? today : termEnd;
  const weeks: string[] = [];
  for (
    let w = mondayOf(termStart);
    w <= until;
    w = new Date(new Date(`${w}T12:00:00Z`).getTime() + 7 * DAY)
      .toISOString()
      .slice(0, 10)
  ) {
    weeks.push(w);
  }
  const visitedWeeks = new Set(
    finished.map(v => mondayOf(londonDate(v.startedAt)))
  );

  const tutors = new Map<string, { visits: number; minutes: number }>();
  for (const v of finished) {
    const t = tutors.get(v.tutor) ?? { visits: 0, minutes: 0 };
    t.visits += 1;
    t.minutes += minutesOf(v);
    tutors.set(v.tutor, t);
  }

  const subjectDays = new Map<string, Set<string>>();
  for (const n of input.notes) {
    const subject = n.title?.trim();
    if (!subject) {
      continue;
    }
    const days = subjectDays.get(subject) ?? new Set<string>();
    days.add(n.date);
    subjectDays.set(subject, days);
  }

  return {
    child: input.child,
    term: input.term,
    generatedAt: now.toISOString(),
    inProgress: today <= termEnd,
    months: monthRows,
    totals: {
      visits: finished.length,
      minutes: finished.reduce((s, v) => s + minutesOf(v), 0),
      weeksWithVisits: weeks.filter(w => visitedWeeks.has(w)).length,
      weeksSoFar: weeks.length,
      openVisits: input.visits.length - finished.length,
      lateEndedVisits: finished.filter(v => !!v.endTimeEnteredBy).length,
      questionedVisits: finished.filter(v => v.parentResponse === 'question')
        .length,
    },
    byTutor: [...tutors.entries()]
      .map(([tutor, t]) => ({ tutor, ...t }))
      .sort((a, b) => b.minutes - a.minutes),
    subjects: [...subjectDays.entries()]
      .map(([subject, days]) => ({ subject, days: days.size }))
      .sort((a, b) => b.days - a.days || a.subject.localeCompare(b.subject)),
  };
}

/** The summary with every part the parent did not share removed. */
export function redactTermSummary(
  summary: TermSummary,
  scopes: Scope[]
): TermSummary {
  const has = (s: Scope) => scopes.includes(s);
  return {
    ...summary,
    byTutor: has('tutors') ? summary.byTutor : [],
    subjects: has('lesson_notes') ? summary.subjects : [],
    totals: {
      ...summary.totals,
      lateEndedVisits: has('verification') ? summary.totals.lateEndedVisits : 0,
      questionedVisits: has('verification')
        ? summary.totals.questionedVisits
        : 0,
    },
  };
}

