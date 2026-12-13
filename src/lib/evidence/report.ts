/**
 * Monthly evidence report for one child: every visit with its times,
 * tutor, how the tutor checked in, whether the parent agreed, and the
 * lesson notes for that day; totals by tutor; and, when the family gives
 * the planned hours per week (for example from an EHC plan), planned
 * against delivered hours week by week.
 *
 * Pure functions only. The API route loads the rows and calls these.
 */

export const LONDON = 'Europe/London';

export interface VisitInput {
  id: string;
  tutor: string;
  startedAt: string;
  endedAt: string | null;
  minutes: number | null;
  method: string;
  /** From the handshake visit, when there is one. */
  parentResponse?: 'agree' | 'question' | null;
  parentQuestion?: string | null;
  midCheck?: 'passed' | 'missed' | 'not_due' | 'pending' | null;
  /** The tutor's note on this visit (migration 028). */
  visitNote?: string | null;
  visitNoteUpdatedAt?: string | null;
  /** The tutor didn't check out; who entered the end time later. */
  endTimeEnteredBy?: EndTimeEnteredBy | null;
}

export interface NotesInput {
  /** yyyy-mm-dd */
  date: string;
  title: string | null;
  activities: string[];
  notes: string | null;
}

export type Agreement = 'agreed' | 'question' | 'not_asked';

export interface EvidenceVisit {
  id: string;
  /** yyyy-mm-dd in London time */
  date: string;
  start: string;
  end: string | null;
  minutes: number;
  open: boolean;
  tutor: string;
  method: string;
  agreement: Agreement;
  parentQuestion: string | null;
  midCheck: VisitInput['midCheck'];
  /** Who entered the end time later because the tutor didn't check out. */
  endTimeEnteredBy: EndTimeEnteredBy | null;
  /** The tutor's own note on this visit. */
  visitNote: string | null;
  /** True when the note was saved more than an hour after the visit ended. */
  visitNoteLate: boolean;
  /** Notes recorded for this child on this day (not per visit). */
  dayNotes: string | null;
  short: boolean;
}

export interface EvidenceWeek {
  /** Monday, yyyy-mm-dd */
  weekStart: string;
  /** Weekdays of this week that fall inside the month (0–5). */
  schoolDaysInMonth: number;
  /** Weekdays of this week inside the month that have started by `now`. */
  schoolDaysElapsed: number;
  deliveredMinutes: number;
  /** For the whole week (inside the month). */
  plannedMinutes: number | null;
  /** For the weekdays elapsed so far; equals plannedMinutes for past weeks. */
  plannedToDateMinutes: number | null;
  upcoming: boolean;
}

export interface EvidenceReport {
  child: { id: string; name: string };
  month: string;
  monthLabel: string;
  generatedAt: string;
  visits: EvidenceVisit[];
  totals: {
    visits: number;
    minutes: number;
    /** Planned for the weekdays of the month that have started by now. */
    plannedMinutes: number | null;
    /** Planned for the whole month. */
    plannedMonthMinutes: number | null;
    plannedMinutesPerWeek: number | null;
    /** True when the report is for a month that has not ended. */
    monthInProgress: boolean;
    openVisits: number;
    /** Finished visits whose end time was entered later by hand. */
    lateEndedVisits: number;
    shortVisits: number;
    agreedVisits: number;
    questionedVisits: number;
  };
  byTutor: Array<{ tutor: string; visits: number; minutes: number }>;
  weeks: EvidenceWeek[];
}

export const SHORT_MINUTES = 2;

export const METHOD_LABEL: Record<string, string> = {
  qr_code: 'QR code',
  face_recognition: 'Face check',
  biometric: 'Fingerprint',
  handshake: 'Visit code',
  manual: 'Entered by hand',
};

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isMonth(value: string | null | undefined): value is string {
  return !!value && MONTH_RE.test(value);
}

/** Offset of London from UTC, in minutes, at a given instant. */
function londonOffsetMinutes(at: Date): number {
  const part = new Intl.DateTimeFormat('en-GB', {
    timeZone: LONDON,
    timeZoneName: 'shortOffset',
  })
    .formatToParts(at)
    .find(p => p.type === 'timeZoneName')?.value;
  // "GMT" or "GMT+1"
  const m = part?.match(/GMT([+-]\d+)?(?::(\d+))?/);
  if (!m || !m[1]) {
    return 0;
  }
  const h = Number(m[1]);
  return h * 60 + Math.sign(h) * Number(m[2] ?? 0);
}

/** The UTC instant of 00:00 London time on a date. */
export function londonMidnight(y: number, m: number, d: number): Date {
  const guess = new Date(Date.UTC(y, m - 1, d));
  return new Date(guess.getTime() - londonOffsetMinutes(guess) * 60000);
}

/** [start, end) of a month in London time, as UTC instants. */
export function monthRange(month: string): { from: Date; to: Date } {
  const [, ys, ms] = month.match(MONTH_RE) as RegExpMatchArray;
  const y = Number(ys);
  const m = Number(ms);
  return {
    from: londonMidnight(y, m, 1),
    to: m === 12 ? londonMidnight(y + 1, 1, 1) : londonMidnight(y, m + 1, 1),
  };
}

export function londonDate(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: LONDON,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

export function londonTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: LONDON,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function minutesOf(v: VisitInput, now: Date): number {
  if (typeof v.minutes === 'number' && v.endedAt) {
    return Math.max(0, v.minutes);
  }
  const end = v.endedAt ? new Date(v.endedAt) : now;
  return Math.max(
    0,
    Math.round((end.getTime() - new Date(v.startedAt).getTime()) / 60000)
  );
}

function notesText(sheet: NotesInput | undefined): string | null {
  if (!sheet) {
    return null;
  }
  const parts: string[] = [];
  if (sheet.title) {
    parts.push(sheet.title);
  }
  if (sheet.activities.length) {
    parts.push(sheet.activities.join(', '));
  }
  if (sheet.notes) {
    parts.push(sheet.notes);
  }
  return parts.length ? parts.join(' – ') : null;
}

/** Calendar helpers on yyyy-mm-dd strings, in UTC so they never shift. */
const dayIndex = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / 86400000;
};
const ymdOf = (index: number) =>
  new Date(index * 86400000).toISOString().slice(0, 10);

export function weeksOfMonth(
  month: string,
  /** yyyy-mm-dd; weekdays after this day are not yet elapsed. */
  today?: string
): Array<{
  weekStart: string;
  schoolDaysInMonth: number;
  schoolDaysElapsed: number;
}> {
  const todayIdx = today ? dayIndex(today) : Number.POSITIVE_INFINITY;
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = Date.UTC(y, m - 1, 1) / 86400000;
  const last = Date.UTC(y, m, 0) / 86400000;
  // Monday on or before the 1st (getUTCDay: 0 = Sunday)
  const dow = new Date(first * 86400000).getUTCDay();
  let monday = first - ((dow + 6) % 7);
  const weeks = [];
  while (monday <= last) {
    let school = 0;
    let elapsed = 0;
    for (let i = 0; i < 5; i++) {
      const day = monday + i;
      if (day >= first && day <= last) {
        school++;
        if (day <= todayIdx) {
          elapsed++;
        }
      }
    }
    weeks.push({
      weekStart: ymdOf(monday),
      schoolDaysInMonth: school,
      schoolDaysElapsed: elapsed,
    });
    monday += 7;
  }
  return weeks;
}

export function buildEvidenceReport(input: {
  child: { id: string; name: string };
  month: string;
  visits: VisitInput[];
  notes: NotesInput[];
  plannedHoursPerWeek?: number | null;
  now?: Date;
}): EvidenceReport {
  const now = input.now ?? new Date();
  const notesByDate = new Map(input.notes.map(n => [n.date, n]));

  const visits: EvidenceVisit[] = [...input.visits]
    .sort(
      (a, b) =>
        new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime()
    )
    .map(v => {
      const date = londonDate(v.startedAt);
      const minutes = minutesOf(v, now);
      const agreement: Agreement =
        v.parentResponse === 'agree'
          ? 'agreed'
          : v.parentResponse === 'question'
            ? 'question'
            : 'not_asked';
      return {
        id: v.id,
        date,
        start: londonTime(v.startedAt),
        end: v.endedAt ? londonTime(v.endedAt) : null,
        minutes,
        open: !v.endedAt,
        tutor: v.tutor,
        method: METHOD_LABEL[v.method] ?? 'Other',
        agreement,
        parentQuestion: v.parentQuestion ?? null,
        midCheck: v.midCheck ?? null,
        endTimeEnteredBy: v.endedAt ? (v.endTimeEnteredBy ?? null) : null,
        visitNote: v.visitNote?.trim() || null,
        visitNoteLate: isLate(v),
        dayNotes: notesText(notesByDate.get(date)),
        short: !!v.endedAt && minutes < SHORT_MINUTES,
      };
    });

  const finished = visits.filter(v => !v.open);
  const minutes = finished.reduce((s, v) => s + v.minutes, 0);

  const tutorMap = new Map<string, { visits: number; minutes: number }>();
  for (const v of finished) {
    const t = tutorMap.get(v.tutor) ?? { visits: 0, minutes: 0 };
    t.visits += 1;
    t.minutes += v.minutes;
    tutorMap.set(v.tutor, t);
  }

  const planned =
    typeof input.plannedHoursPerWeek === 'number' &&
    input.plannedHoursPerWeek > 0
      ? input.plannedHoursPerWeek * 60
      : null;

  const today = londonDate(now.toISOString());
  const monthInProgress = today.slice(0, 7) <= input.month;
  const weeks: EvidenceWeek[] = weeksOfMonth(input.month, today).map(w => {
    const startIdx = dayIndex(w.weekStart);
    const delivered = finished
      .filter(v => {
        const d = dayIndex(v.date);
        return d >= startIdx && d < startIdx + 7;
      })
      .reduce((s, v) => s + v.minutes, 0);
    return {
      weekStart: w.weekStart,
      schoolDaysInMonth: w.schoolDaysInMonth,
      schoolDaysElapsed: w.schoolDaysElapsed,
      deliveredMinutes: delivered,
      plannedMinutes:
        planned === null
          ? null
          : Math.round((planned * w.schoolDaysInMonth) / 5),
      plannedToDateMinutes:
        planned === null
          ? null
          : Math.round((planned * w.schoolDaysElapsed) / 5),
      upcoming: w.schoolDaysElapsed === 0 && w.schoolDaysInMonth > 0,
    };
  });

  return {
    child: input.child,
    month: input.month,
    monthLabel: monthLabel(input.month),
    generatedAt: now.toISOString(),
    visits,
    totals: {
      visits: finished.length,
      minutes,
      plannedMinutes:
        planned === null
          ? null
          : weeks.reduce((s, w) => s + (w.plannedToDateMinutes ?? 0), 0),
      plannedMonthMinutes:
        planned === null
          ? null
          : weeks.reduce((s, w) => s + (w.plannedMinutes ?? 0), 0),
      plannedMinutesPerWeek: planned,
      monthInProgress,
      openVisits: visits.length - finished.length,
      lateEndedVisits: finished.filter(v => v.endTimeEnteredBy).length,
      shortVisits: finished.filter(v => v.short).length,
      agreedVisits: finished.filter(v => v.agreement === 'agreed').length,
      questionedVisits: finished.filter(v => v.agreement === 'question').length,
    },
    byTutor: [...tutorMap.entries()]
      .map(([tutor, t]) => ({ tutor, ...t }))
      .sort((a, b) => b.minutes - a.minutes),
    weeks,
  };
}

const AGREEMENT_LABEL: Record<Agreement, string> = {
  agreed: 'Agreed by parent',
  question: 'Parent raised a question',
  not_asked: 'Not asked',
};

const csvCell = (v: string | number | null) => {
  if (v === null) {
    return '';
  }
  const s = String(v);
  // Neutralise spreadsheet formulas and quote everything.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** A note saved more than an hour after the visit ended. */
const LATE_NOTE_MS = 60 * 60 * 1000;

function isLate(v: VisitInput): boolean {
  if (!v.visitNote?.trim() || !v.visitNoteUpdatedAt || !v.endedAt) {
    return false;
  }
  return (
    new Date(v.visitNoteUpdatedAt).getTime() - new Date(v.endedAt).getTime() >
    LATE_NOTE_MS
  );
}

export type EndTimeEnteredBy = 'parent' | 'tutor' | 'admin';

export const ENTERED_BY_LABEL: Record<EndTimeEnteredBy, string> = {
  parent: 'the parent',
  tutor: 'the tutor',
  admin: 'an administrator',
};

/** Reads the note PATCH /api/teacher-sessions/:id writes when it ends a visit. */
export function endedByFromNotes(
  notes: string | null | undefined
): EndTimeEnteredBy | null {
  const text = notes ?? '';
  if (text.includes('Ended by parent')) {
    return 'parent';
  }
  if (text.includes('Ended later by tutor')) {
    return 'tutor';
  }
  if (text.includes('Ended by an administrator')) {
    return 'admin';
  }
  return null;
}

export function evidenceCsv(report: EvidenceReport): string {
  const header = [
    'Date',
    'Start',
    'End',
    'Minutes',
    'Tutor',
    'Check-in method',
    'Ended by',
    'Parent',
    'Mid-visit check',
    "Tutor's note on the visit",
    'Note added later',
    'Lesson notes for the day',
  ];
  const rows = report.visits.map(v => [
    v.date,
    v.start,
    v.end ?? 'Still open',
    v.open ? null : v.minutes,
    v.tutor,
    v.method,
    v.open
      ? ''
      : v.endTimeEnteredBy
        ? `End time entered later by ${ENTERED_BY_LABEL[v.endTimeEnteredBy]}`
        : 'Tutor check-out',
    AGREEMENT_LABEL[v.agreement],
    v.midCheck ?? '',
    v.visitNote,
    v.visitNote ? (v.visitNoteLate ? 'Yes' : 'No') : '',
    v.dayNotes,
  ]);
  return [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
}

export function formatMinutesShort(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) {
    return `${m} min`;
  }
  return m ? `${h} h ${m} min` : `${h} h`;
}

export { AGREEMENT_LABEL };
