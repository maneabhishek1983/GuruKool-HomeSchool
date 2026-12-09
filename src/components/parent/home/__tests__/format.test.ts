import { CHILD_TONES, greeting, toneFor } from '@/components/parent/home/tones';
import {
  formatHm,
  startOfTerm,
  termLabel,
  formatMinutes,
  startOfWeek,
  visitMinutes,
} from '@/components/parent/home/format';

describe('parent home formatting', () => {
  it('formats minutes as hours and minutes', () => {
    expect(formatMinutes(0)).toBe('0 min');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(60)).toBe('1 h');
    expect(formatMinutes(94)).toBe('1 h 34 min');
  });

  it('starts the week on Monday', () => {
    // Tuesday 8 December 2026
    const start = startOfWeek(new Date(2026, 11, 8, 15, 0));
    expect(start.getDay()).toBe(1);
    expect(start.getDate()).toBe(7);
    // Sunday belongs to the week that began the Monday before
    expect(startOfWeek(new Date(2026, 11, 13, 9, 0)).getDate()).toBe(7);
  });

  it('counts an open visit up to now and a closed one by its duration', () => {
    const now = new Date('2026-12-08T17:00:00Z').getTime();
    expect(visitMinutes({ check_in_time: '2026-12-08T16:00:00Z' }, now)).toBe(
      60
    );
    expect(
      visitMinutes(
        {
          check_in_time: '2026-12-08T16:00:00Z',
          check_out_time: '2026-12-08T17:30:00Z',
          duration_minutes: 90,
        },
        now
      )
    ).toBe(90);
  });
});

describe('child tones and greeting', () => {
  it('gives neighbouring children different colours and wraps round', () => {
    expect(toneFor(0)).not.toEqual(toneFor(1));
    expect(toneFor(CHILD_TONES.length)).toEqual(toneFor(0));
  });
  it('greets by time of day', () => {
    expect(greeting(new Date(2026, 0, 1, 8))).toBe('Good morning');
    expect(greeting(new Date(2026, 0, 1, 13))).toBe('Good afternoon');
    expect(greeting(new Date(2026, 0, 1, 21))).toBe('Good evening');
  });
});

describe('compact hours and school terms', () => {
  it('formats 129 minutes as 2h 09m and 45 as 45m', () => {
    expect(formatHm(129)).toBe('2h 09m');
    expect(formatHm(45)).toBe('45m');
  });
  it('names the term by month', () => {
    expect(termLabel(new Date(2026, 11, 9))).toBe('Autumn term');
    expect(termLabel(new Date(2027, 1, 1))).toBe('Spring term');
    expect(termLabel(new Date(2027, 4, 1))).toBe('Summer term');
    expect(termLabel(new Date(2027, 7, 1))).toBe('Summer holidays');
    expect(startOfTerm(new Date(2026, 11, 9)).getMonth()).toBe(8);
  });
});
