import { buildEvidenceReport, evidenceCsv } from '@/lib/evidence/report';
import {
  COUNCIL_DEFAULT,
  SCOPES,
  cleanScopes,
  redactReport,
  scopesOf,
} from '@/lib/provider/scopes';

const report = buildEvidenceReport({
  child: { id: 'c-1', name: 'Aisha' },
  month: '2026-12',
  now: new Date('2026-12-20T12:00:00Z'),
  plannedHoursPerWeek: null,
  visits: [
    {
      id: 'v1',
      tutor: 'Ms Patel',
      startedAt: '2026-12-09T13:00:00Z',
      endedAt: '2026-12-09T14:30:00Z',
      minutes: 90,
      method: 'qr_code',
      parentResponse: 'agree',
      visitNote: 'Fractions',
      visitNoteUpdatedAt: '2026-12-09T14:35:00Z',
    },
  ],
  notes: [
    {
      date: '2026-12-09',
      title: 'Maths',
      activities: ['Fractions'],
      notes: null,
    },
  ],
});

describe('sharing choices', () => {
  it('keeps only known scopes, and treats old rows as sharing everything', () => {
    expect(cleanScopes(['tutors', 'nonsense', 'download'])).toEqual([
      'tutors',
      'download',
    ]);
    expect(scopesOf({})).toEqual([...SCOPES]);
    expect(scopesOf({ scopes: ['tutors'] })).toEqual(['tutors']);
  });

  it('with the council default, keeps dates, hours and tutors only', () => {
    const r = redactReport(report, COUNCIL_DEFAULT);
    const v = r.visits[0]!;
    expect(v).toMatchObject({
      date: '2026-12-09',
      minutes: 90,
      tutor: 'Ms Patel',
    });
    expect(v.method).toBe('Not shared');
    expect(v.agreement).toBe('not_asked');
    expect(v.visitNote).toBeNull();
    expect(v.dayNotes).toBeNull();
    expect(r.totals.minutes).toBe(90);
    expect(r.totals.agreedVisits).toBe(0);
    const csv = evidenceCsv(r);
    expect(csv).not.toContain('Fractions');
  });

  it('hides tutors when not shared', () => {
    const r = redactReport(report, []);
    expect(r.visits[0]!.tutor).toBe('Not shared');
    expect(r.byTutor).toEqual([]);
  });

  it('keeps everything when everything is shared', () => {
    expect(redactReport(report, [...SCOPES])).toEqual(report);
  });
});
