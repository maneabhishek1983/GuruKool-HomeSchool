import {
  defaultEndTime,
  describeLength,
  isForgottenVisit,
} from '@/lib/visits/forgotten';
import { visitMinutes } from '@/components/parent/home/format';

const NOW = new Date('2026-12-13T18:00:00Z').getTime();

describe('forgotten visits', () => {
  it('flags a visit still open six hours after check-in', () => {
    expect(
      isForgottenVisit({ check_in_time: '2026-12-13T12:00:00Z' }, NOW)
    ).toBe(true);
    expect(
      isForgottenVisit({ check_in_time: '2026-12-13T12:01:00Z' }, NOW)
    ).toBe(false);
    expect(
      isForgottenVisit(
        {
          check_in_time: '2026-12-09T10:00:00Z',
          check_out_time: '2026-12-09T11:00:00Z',
        },
        NOW
      )
    ).toBe(false);
  });

  it('counts a forgotten visit as nothing, and a live one as time so far', () => {
    expect(visitMinutes({ check_in_time: '2026-12-09T10:00:00Z' }, NOW)).toBe(
      0
    );
    expect(visitMinutes({ check_in_time: '2026-12-13T17:00:00Z' }, NOW)).toBe(
      60
    );
  });

  it('suggests one hour after check-in for an old visit', () => {
    expect(defaultEndTime('2026-12-09T10:00:00Z', NOW).toISOString()).toBe(
      '2026-12-09T11:00:00.000Z'
    );
    expect(defaultEndTime('2026-12-13T17:00:00Z', NOW).getTime()).toBe(NOW);
  });

  it('describes the length and refuses over 24 hours', () => {
    expect(describeLength('2026-12-09T10:00:00Z', '2026-12-09T11:30:00Z')).toBe(
      'This records 1h 30m.'
    );
    expect(
      describeLength('2026-12-09T10:00:00Z', '2026-12-10T11:00:00Z')
    ).toMatch(/longer than 24 hours/);
  });
});

describe('whole minutes', () => {
  it('ignores the seconds of the check-in', () => {
    const end = defaultEndTime('2026-12-09T14:28:40Z', NOW);
    expect(end.toISOString()).toBe('2026-12-09T15:28:00.000Z');
    expect(describeLength('2026-12-09T14:28:40Z', end.toISOString())).toBe(
      'This records 1h 0m.'
    );
  });
});
