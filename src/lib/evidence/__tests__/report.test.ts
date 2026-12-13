import {
  buildEvidenceReport,
  evidenceCsv,
  isMonth,
  monthRange,
  weeksOfMonth,
  type VisitInput,
  endedByFromNotes,
} from '../report';

const visit = (over: Partial<VisitInput>): VisitInput => ({
  id: Math.random().toString(36).slice(2),
  tutor: 'Ms Patel',
  startedAt: '2026-12-09T13:03:00Z',
  endedAt: '2026-12-09T14:24:00Z',
  minutes: 81,
  method: 'handshake',
  ...over,
});

describe('month handling', () => {
  it('accepts only yyyy-mm', () => {
    expect(isMonth('2026-12')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    expect(isMonth('2026-1')).toBe(false);
    expect(isMonth(null)).toBe(false);
  });

  it('uses London midnight, including in summer time', () => {
    expect(monthRange('2026-12').from.toISOString()).toBe(
      '2026-12-01T00:00:00.000Z'
    );
    expect(monthRange('2026-12').to.toISOString()).toBe(
      '2027-01-01T00:00:00.000Z'
    );
    // June is BST (UTC+1): London midnight is 23:00 UTC the day before.
    expect(monthRange('2026-06').from.toISOString()).toBe(
      '2026-05-31T23:00:00.000Z'
    );
  });

  it('splits a month into Monday weeks and counts weekdays inside it', () => {
    const weeks = weeksOfMonth('2026-12'); // 1 Dec 2026 is a Tuesday
    expect(weeks[0]).toMatchObject({
      weekStart: '2026-11-30',
      schoolDaysInMonth: 4,
    });
    expect(weeks.at(-1)).toMatchObject({
      weekStart: '2026-12-28',
      schoolDaysInMonth: 4,
    });
    expect(weeks.reduce((s, w) => s + w.schoolDaysInMonth, 0)).toBe(23);
  });
});

describe('buildEvidenceReport', () => {
  const now = new Date('2026-12-13T12:00:00Z');

  it('lists visits in order with agreement, notes and totals', () => {
    const report = buildEvidenceReport({
      child: { id: 'c1', name: 'Amir Khan' },
      month: '2026-12',
      now,
      visits: [
        visit({ parentResponse: 'agree', midCheck: 'passed' }),
        visit({
          startedAt: '2026-12-08T10:00:00Z',
          endedAt: '2026-12-08T10:01:00Z',
          minutes: 1,
          method: 'face_recognition',
          tutor: 'Mr Lee',
        }),
        visit({
          startedAt: '2026-12-10T09:00:00Z',
          endedAt: null,
          minutes: null,
        }),
      ],
      notes: [
        {
          date: '2026-12-09',
          title: 'Fractions',
          activities: ['Fractions of amounts'],
          notes: 'Next: percentages',
        },
      ],
    });

    expect(report.monthLabel).toBe('December 2026');
    expect(report.visits.map(v => v.date)).toEqual([
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
    ]);
    const [short, agreed, open] = report.visits;
    expect(short?.short).toBe(true);
    expect(short?.method).toBe('Face check');
    expect(short?.agreement).toBe('not_asked');
    expect(agreed?.agreement).toBe('agreed');
    expect(agreed?.start).toBe('13:03');
    expect(agreed?.dayNotes).toBe(
      'Fractions – Fractions of amounts – Next: percentages'
    );
    expect(open?.open).toBe(true);

    expect(report.totals).toMatchObject({
      visits: 2,
      minutes: 82,
      openVisits: 1,
      shortVisits: 1,
      agreedVisits: 1,
      plannedMinutes: null,
    });
    expect(report.byTutor[0]).toEqual({
      tutor: 'Ms Patel',
      visits: 1,
      minutes: 81,
    });
  });

  it('compares planned with delivered hours week by week', () => {
    const report = buildEvidenceReport({
      child: { id: 'c1', name: 'Amir' },
      month: '2026-12',
      now: new Date('2027-01-05T12:00:00Z'), // month finished
      plannedHoursPerWeek: 5,
      visits: [visit({})], // week of 7 Dec
      notes: [],
    });
    const week = report.weeks.find(w => w.weekStart === '2026-12-07');
    expect(week).toMatchObject({
      schoolDaysInMonth: 5,
      deliveredMinutes: 81,
      plannedMinutes: 300,
      plannedToDateMinutes: 300,
      upcoming: false,
    });
    // first week has 4 weekdays in December: 4/5 of 5 hours
    expect(report.weeks[0]?.plannedMinutes).toBe(240);
    expect(report.totals.plannedMinutes).toBe(23 * 60);
    expect(report.totals.monthInProgress).toBe(false);
  });

  it('counts planned hours only up to today in the current month', () => {
    const report = buildEvidenceReport({
      child: { id: 'c1', name: 'Amir' },
      month: '2026-12',
      now: new Date('2026-12-09T12:00:00Z'), // Wednesday of week 2
      plannedHoursPerWeek: 5,
      visits: [visit({})],
      notes: [],
    });
    // Week 1: 4 days elapsed (240); week 2: Mon–Wed (180); rest upcoming.
    expect(report.totals.plannedMinutes).toBe(240 + 180);
    expect(report.totals.plannedMonthMinutes).toBe(23 * 60);
    expect(report.totals.monthInProgress).toBe(true);
    expect(report.weeks.map(w => w.upcoming)).toEqual([
      false,
      false,
      true,
      true,
      true,
    ]);
  });
});

describe('evidenceCsv', () => {
  it('quotes every cell and neutralises spreadsheet formulas', () => {
    const report = buildEvidenceReport({
      child: { id: 'c1', name: 'Amir' },
      month: '2026-12',
      now: new Date('2026-12-13T12:00:00Z'),
      visits: [visit({ tutor: '=HYPERLINK("x")', parentResponse: 'question' })],
      notes: [],
    });
    const csv = evidenceCsv(report);
    const [header, row] = csv.split('\r\n');
    expect(header).toContain('"Check-in method"');
    expect(row).toContain(`"'=HYPERLINK(""x"")"`);
    expect(row).toContain('"Parent raised a question"');
    expect(row).toContain('"Visit code"');
  });
});

describe('tutor notes on each visit', () => {
  const base = {
    child: { id: 'c-1', name: 'Aisha' },
    month: '2026-12',
    notes: [],
    plannedHoursPerWeek: null,
    now: new Date('2026-12-20T12:00:00Z'),
  };

  it('shows the note and marks one saved more than an hour later', () => {
    const report = buildEvidenceReport({
      ...base,
      visits: [
        visit({
          id: 'a',
          visitNote: ' Fractions. ',
          visitNoteUpdatedAt: '2026-12-09T14:30:00Z',
        }),
        visit({
          id: 'b',
          startedAt: '2026-12-10T13:00:00Z',
          endedAt: '2026-12-10T14:00:00Z',
          visitNote: 'Reading',
          visitNoteUpdatedAt: '2026-12-11T09:00:00Z',
        }),
        visit({ id: 'c', startedAt: '2026-12-11T13:00:00Z' }),
      ],
    });
    const byId = Object.fromEntries(report.visits.map(v => [v.id, v]));
    expect(byId.a).toMatchObject({
      visitNote: 'Fractions.',
      visitNoteLate: false,
    });
    expect(byId.b).toMatchObject({ visitNote: 'Reading', visitNoteLate: true });
    expect(byId.c).toMatchObject({ visitNote: null, visitNoteLate: false });

    const csv = evidenceCsv(report);
    expect(csv.split('\r\n')[0]).toContain('"Tutor\'s note on the visit"');
    expect(csv).toContain('"Reading","Yes"');
  });
});

describe('end times entered later', () => {
  it('reads who entered the end time and shows it in the CSV', () => {
    expect(
      endedByFromNotes('Ended by parent (teacher did not check out).')
    ).toBe('parent');
    expect(
      endedByFromNotes('x\nEnded later by tutor (did not check out).')
    ).toBe('tutor');
    expect(endedByFromNotes(null)).toBeNull();

    const report = buildEvidenceReport({
      child: { id: 'c-1', name: 'Aisha' },
      month: '2026-12',
      notes: [],
      plannedHoursPerWeek: null,
      now: new Date('2026-12-20T12:00:00Z'),
      visits: [
        visit({ id: 'a', endTimeEnteredBy: 'parent' }),
        visit({
          id: 'b',
          startedAt: '2026-12-10T13:00:00Z',
          endedAt: '2026-12-10T14:00:00Z',
        }),
      ],
    });
    expect(report.totals.lateEndedVisits).toBe(1);
    expect(evidenceCsv(report)).toContain(
      '"End time entered later by the parent"'
    );
    expect(evidenceCsv(report)).toContain('"Tutor check-out"');
  });
});
