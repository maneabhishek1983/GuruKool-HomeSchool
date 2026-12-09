import {
  dayLabel,
  groupVisits,
  isLongOpen,
  isShort,
  visitMinutes,
  type AdminVisit,
} from '../visit-groups';

const NOW = new Date('2026-12-09T16:00:00');
const at = (s: string) => new Date(s).toISOString();

const visit = (over: Partial<AdminVisit>): AdminVisit => ({
  id: Math.random().toString(36).slice(2),
  tutor: 'Ms Patel',
  child: 'Amir',
  startedAt: at('2026-12-09T13:03:00'),
  endedAt: at('2026-12-09T14:24:00'),
  minutes: 81,
  method: 'handshake',
  ...over,
});

describe('dayLabel', () => {
  it('names today and yesterday, then the date', () => {
    expect(dayLabel(at('2026-12-09T09:00:00'), NOW)).toBe('Today');
    expect(dayLabel(at('2026-12-08T23:30:00'), NOW)).toBe('Yesterday');
    expect(dayLabel(at('2026-12-01T10:00:00'), NOW)).toBe('Tue 1 Dec');
  });

  it('adds the year for an earlier year', () => {
    expect(dayLabel(at('2025-12-30T10:00:00'), NOW)).toBe('Tue 30 Dec 2025');
  });
});

describe('groupVisits', () => {
  it('puts open visits first and groups the rest by day, newest first', () => {
    const open = visit({
      startedAt: at('2026-12-09T14:28:00'),
      endedAt: null,
      minutes: null,
    });
    const today = visit({});
    const yesterdayA = visit({
      startedAt: at('2026-12-08T22:09:00'),
      endedAt: at('2026-12-08T22:59:00'),
      minutes: 50,
    });
    const yesterdayB = visit({
      startedAt: at('2026-12-08T11:47:00'),
      endedAt: at('2026-12-08T12:07:00'),
      minutes: 20,
    });

    const { open: now, days } = groupVisits(
      [yesterdayB, today, open, yesterdayA],
      NOW
    );

    expect(now).toEqual([open]);
    expect(days.map(d => d.label)).toEqual(['Today', 'Yesterday']);
    expect(days[1]?.visits).toEqual([yesterdayA, yesterdayB]);
    expect(days[1]?.totalMinutes).toBe(70);
  });

  it('copes with no visits', () => {
    expect(groupVisits([], NOW)).toEqual({ open: [], days: [] });
  });
});

describe('flags', () => {
  it('marks finished visits under 2 minutes as short', () => {
    expect(isShort(visit({ minutes: 1 }))).toBe(true);
    expect(isShort(visit({ minutes: 2 }))).toBe(false);
    expect(isShort(visit({ endedAt: null, minutes: null }))).toBe(false);
  });

  it('works out the length when the recorded minutes are missing', () => {
    expect(visitMinutes(visit({ minutes: null }))).toBe(81);
  });

  it('marks an open visit after 3 hours as possibly not ended', () => {
    const open = visit({
      startedAt: at('2026-12-09T12:30:00'),
      endedAt: null,
      minutes: null,
    });
    expect(isLongOpen(open, NOW.getTime())).toBe(true);
    expect(
      isLongOpen(
        { ...open, startedAt: at('2026-12-09T14:28:00') },
        NOW.getTime()
      )
    ).toBe(false);
  });
});
