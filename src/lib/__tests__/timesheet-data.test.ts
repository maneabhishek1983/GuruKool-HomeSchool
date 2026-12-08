/**
 * @jest-environment node
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadTimesheet, pickHourlyRate } from '@/lib/timesheet-data';
import { FakeDb } from '@/test-utils/fake-db';

const rate = (overrides: Record<string, unknown> = {}) => ({
  teacher_id: 't1',
  subject: 'Maths',
  rate_type: 'hourly',
  rate_amount: 30,
  currency: 'GBP',
  is_active: true,
  effective_date: '2026-01-01',
  end_date: null,
  ...overrides,
});

const when = new Date('2026-06-15T10:00:00Z');

describe('pickHourlyRate', () => {
  it('uses the rate for the session subject', () => {
    const picked = pickHourlyRate(
      [rate(), rate({ subject: 'English', rate_amount: 25 })],
      'maths',
      when,
      null
    );
    expect(picked).toEqual({ rate: 30, currency: 'GBP' });
  });

  it('uses the only active rate when the subject does not match', () => {
    expect(pickHourlyRate([rate()], 'General', when, null)).toEqual({
      rate: 30,
      currency: 'GBP',
    });
  });

  it('refuses to guess between different rates', () => {
    const picked = pickHourlyRate(
      [rate(), rate({ subject: 'English', rate_amount: 25 })],
      'General',
      when,
      null
    );
    expect(picked).toBeNull();
  });

  it('accepts several rates that all agree', () => {
    const picked = pickHourlyRate(
      [rate(), rate({ subject: 'English' })],
      'General',
      when,
      null
    );
    expect(picked).toEqual({ rate: 30, currency: 'GBP' });
  });

  it('ignores inactive, future and ended rates', () => {
    const picked = pickHourlyRate(
      [
        rate({ is_active: false, rate_amount: 99 }),
        rate({ effective_date: '2026-07-01', rate_amount: 98 }),
        rate({ end_date: '2026-05-31', rate_amount: 97 }),
        rate({ subject: 'English', rate_amount: 20 }),
      ],
      'General',
      when,
      null
    );
    expect(picked).toEqual({ rate: 20, currency: 'GBP' });
  });

  it('falls back to the profile hourly rate when no rates are set', () => {
    expect(pickHourlyRate([], 'General', when, 18)).toEqual({
      rate: 18,
      currency: null,
    });
    expect(pickHourlyRate([], 'General', when, 0)).toBeNull();
  });
});

describe('loadTimesheet', () => {
  const seed = () =>
    new FakeDb({
      teachers: [
        {
          id: 't1',
          name: 'Asha',
          user_id: 'u1',
          hourly_rate: 0,
          parent_id: 'p1',
        },
      ],
      students: [{ id: 's1', name: 'Ravi' }],
      teacher_rates: [rate()],
      teacher_sessions: [
        {
          id: 'closed',
          teacher_id: 't1',
          student_id: 's1',
          parent_id: 'p1',
          subject: 'Maths',
          session_start: '2026-06-10T09:00:00.000Z',
          session_end: '2026-06-10T10:30:00.000Z',
          duration_minutes: 90,
          verification_method: 'biometric',
          location_verified: true,
          notes: '',
        },
        {
          id: 'open',
          teacher_id: 't1',
          student_id: 's1',
          parent_id: 'p1',
          subject: 'Maths',
          session_start: '2026-06-12T09:00:00.000Z',
          session_end: null,
          duration_minutes: null,
          verification_method: 'qr_code',
        },
      ],
      timesheet_entries: [
        // Mirror of the closed session: must not be counted twice.
        {
          id: 'closed',
          teacher_id: 'u1',
          student_id: 's1',
          parent_id: 'p1',
          check_in_time: '2026-06-10T09:00:00.000Z',
          check_out_time: '2026-06-10T10:30:00.000Z',
          duration_minutes: 90,
        },
        // Older entry with no session behind it: must be kept.
        {
          id: 'legacy',
          teacher_id: 'u1',
          student_id: 's1',
          parent_id: 'p1',
          check_in_time: '2026-06-03T09:00:00.000Z',
          check_out_time: '2026-06-03T10:00:00.000Z',
          duration_minutes: 60,
        },
      ],
    });

  const june = {
    from: new Date('2026-06-01T00:00:00Z'),
    to: new Date('2026-06-30T23:59:59Z'),
  };

  it('builds a teacher timesheet with names, hours and amounts', async () => {
    const result = await loadTimesheet(
      seed() as unknown as SupabaseClient,
      { teacherIds: ['t1'], teacherUserId: 'u1' },
      june
    );

    expect(result.entries.map(entry => entry.id)).toEqual([
      'open',
      'closed',
      'legacy',
    ]);

    const closed = result.entries.find(entry => entry.id === 'closed');
    expect(closed).toMatchObject({
      teacherName: 'Asha',
      studentName: 'Ravi',
      hours: 1.5,
      rate: 30,
      currency: 'GBP',
      amount: 45,
      status: 'checked_out',
      verificationMethod: 'biometric',
      locationVerified: true,
    });

    const open = result.entries.find(entry => entry.id === 'open');
    expect(open).toMatchObject({
      status: 'checked_in',
      hours: null,
      amount: null,
    });

    expect(result.totals).toEqual({
      sessions: 2,
      openSessions: 1,
      minutes: 150,
      hours: 2.5,
      amounts: { GBP: 75 },
      sessionsWithoutRate: 0,
    });
  });

  it('gives a parent the sessions worked for their children', async () => {
    const result = await loadTimesheet(
      seed() as unknown as SupabaseClient,
      { parentId: 'p1' },
      june
    );
    expect(result.totals.sessions).toBe(2);
    expect(result.entries.every(entry => entry.parentId === 'p1')).toBe(true);
  });

  it('returns nothing for a teacher with no profile', async () => {
    const result = await loadTimesheet(
      seed() as unknown as SupabaseClient,
      { teacherIds: [], teacherUserId: 'someone-else' },
      june
    );
    expect(result.entries).toEqual([]);
    expect(result.totals.sessions).toBe(0);
  });
});
