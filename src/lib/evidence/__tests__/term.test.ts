import { buildTermSummary, redactTermSummary } from '@/lib/evidence/term';
import { adjacentTerm, termMonths, termOfMonth } from '@/lib/terms';
import type { VisitInput } from '@/lib/evidence/report';

const v = (over: Partial<VisitInput>): VisitInput => ({
  id: over.id ?? 'v',
  tutor: 'Ms Patel',
  startedAt: '2026-10-06T13:00:00Z',
  endedAt: '2026-10-06T14:00:00Z',
  minutes: 60,
  method: 'qr_code',
  ...over,
});

describe('terms', () => {
  it('names and steps through terms', () => {
    expect(termOfMonth('2026-12')).toBe('Autumn 2026');
    expect(termOfMonth('2027-02')).toBe('Spring 2027');
    expect(termOfMonth('2027-07')).toBe('Summer 2027');
    expect(termMonths('Spring 2027')).toEqual([
      '2027-01',
      '2027-02',
      '2027-03',
    ]);
    expect(adjacentTerm('Autumn 2026', 1)).toBe('Spring 2027');
    expect(adjacentTerm('Spring 2027', -1)).toBe('Autumn 2026');
  });
});

describe('term summary', () => {
  const summary = buildTermSummary({
    child: { id: 'c', name: 'Aisha' },
    term: 'Autumn 2026',
    now: new Date('2026-10-20T12:00:00Z'),
    visits: [
      v({ id: 'a' }),
      v({
        id: 'b',
        startedAt: '2026-10-07T13:00:00Z',
        endedAt: '2026-10-07T14:30:00Z',
        minutes: 90,
        tutor: 'Mr Lee',
      }),
      v({
        id: 'c',
        startedAt: '2026-09-15T09:00:00Z',
        endedAt: '2026-09-15T10:00:00Z',
        minutes: 60,
        endTimeEnteredBy: 'parent',
      }),
      v({
        id: 'd',
        startedAt: '2026-10-19T09:00:00Z',
        endedAt: null,
        minutes: null,
      }),
    ],
    notes: [
      { date: '2026-10-06', title: 'Maths', activities: [], notes: null },
      { date: '2026-10-07', title: 'Maths', activities: [], notes: null },
      { date: '2026-10-07', title: 'English', activities: [], notes: null },
    ],
  });

  it('adds up months, tutors and subjects from finished visits only', () => {
    expect(summary.months.map(m => [m.month, m.minutes, m.future])).toEqual([
      ['2026-09', 60, false],
      ['2026-10', 150, false],
      ['2026-11', 0, true],
      ['2026-12', 0, true],
    ]);
    expect(summary.totals).toMatchObject({
      visits: 3,
      minutes: 210,
      openVisits: 1,
      lateEndedVisits: 1,
    });
    expect(summary.byTutor).toEqual([
      { tutor: 'Ms Patel', visits: 2, minutes: 120 },
      { tutor: 'Mr Lee', visits: 1, minutes: 90 },
    ]);
    expect(summary.subjects).toEqual([
      { subject: 'Maths', days: 2 },
      { subject: 'English', days: 1 },
    ]);
    expect(summary.inProgress).toBe(true);
  });

  it('counts weeks so far, Monday to Sunday', () => {
    // 1 Sep 2026 is a Tuesday; weeks starting 31 Aug .. 19 Oct = 8 weeks.
    expect(summary.totals.weeksSoFar).toBe(8);
    expect(summary.totals.weeksWithVisits).toBe(2);
  });

  it('removes what the parent did not share', () => {
    const r = redactTermSummary(summary, ['parent_update']);
    expect(r.byTutor).toEqual([]);
    expect(r.subjects).toEqual([]);
    expect(r.totals.lateEndedVisits).toBe(0);
    expect(r.totals.minutes).toBe(210);
  });
});
