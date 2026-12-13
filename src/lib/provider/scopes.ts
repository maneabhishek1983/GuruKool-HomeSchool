import type { EvidenceReport } from '@/lib/evidence/report';

/**
 * What a parent chooses to share with one provider or council for one child
 * (migration 031). Visit dates, times and hours are always shared: they are
 * what a share is for.
 */
export const SCOPES = [
  'tutors',
  'verification',
  'tutor_notes',
  'lesson_notes',
  'parent_update',
  'download',
] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_LABEL: Record<Scope, { title: string; detail: string }> = {
  tutors: {
    title: "Tutors' names",
    detail: 'Who visited, and hours by tutor.',
  },
  verification: {
    title: 'How each visit was confirmed',
    detail:
      'Check-in method, your confirmation, mid-visit checks and late end times.',
  },
  tutor_notes: {
    title: "Tutors' notes",
    detail: "The tutor's note on each visit.",
  },
  lesson_notes: {
    title: 'Lesson notes',
    detail: 'Subjects and activities recorded for the day.',
  },
  parent_update: {
    title: 'Your term update',
    detail: 'Your own account of the term.',
  },
  download: {
    title: 'Download',
    detail: 'Let them download the records as a spreadsheet (CSV).',
  },
};

/**
 * A council starts with the least that helps a family: who teaches, the
 * hours, and the parent's own account. The register under the Children's
 * Wellbeing and Schools Act 2026 (s.436C, not yet in force) centres on who
 * provides the education; the rest is the parent's choice.
 */
export const COUNCIL_DEFAULT: Scope[] = ['tutors', 'parent_update'];

/** A tuition provider runs the visits, so it sees everything by default. */
export const PROVIDER_DEFAULT: Scope[] = [...SCOPES];

export function cleanScopes(input: unknown): Scope[] {
  if (!Array.isArray(input)) {
    return [];
  }
  return SCOPES.filter(s => input.includes(s));
}

/** Rows written before migration 031 have no scopes: they see everything. */
export function scopesOf(
  row: { scopes?: unknown } | null | undefined
): Scope[] {
  return row && Array.isArray(row.scopes)
    ? cleanScopes(row.scopes)
    : [...SCOPES];
}

export interface SharedParts {
  tutors: boolean;
  verification: boolean;
  tutorNotes: boolean;
  lessonNotes: boolean;
  parentUpdate: boolean;
  download: boolean;
}

export function sharedParts(scopes: Scope[]): SharedParts {
  const has = (s: Scope) => scopes.includes(s);
  return {
    tutors: has('tutors'),
    verification: has('verification'),
    tutorNotes: has('tutor_notes'),
    lessonNotes: has('lesson_notes'),
    parentUpdate: has('parent_update'),
    download: has('download'),
  };
}

const HIDDEN = 'Not shared';

/**
 * The report with every part the parent did not share removed, so nothing
 * hidden ever leaves the server. Visit dates, times and minutes stay.
 */
export function redactReport(
  report: EvidenceReport,
  scopes: Scope[]
): EvidenceReport {
  const p = sharedParts(scopes);
  return {
    ...report,
    visits: report.visits.map(v => ({
      ...v,
      tutor: p.tutors ? v.tutor : HIDDEN,
      method: p.verification ? v.method : HIDDEN,
      agreement: p.verification ? v.agreement : 'not_asked',
      parentQuestion: p.verification ? v.parentQuestion : null,
      midCheck: p.verification ? v.midCheck : null,
      endTimeEnteredBy: p.verification ? v.endTimeEnteredBy : null,
      visitNote: p.tutorNotes ? v.visitNote : null,
      visitNoteLate: p.tutorNotes ? v.visitNoteLate : false,
      dayNotes: p.lessonNotes ? v.dayNotes : null,
    })),
    totals: {
      ...report.totals,
      agreedVisits: p.verification ? report.totals.agreedVisits : 0,
      questionedVisits: p.verification ? report.totals.questionedVisits : 0,
      lateEndedVisits: p.verification ? report.totals.lateEndedVisits : 0,
    },
    byTutor: p.tutors ? report.byTutor : [],
  };
}
