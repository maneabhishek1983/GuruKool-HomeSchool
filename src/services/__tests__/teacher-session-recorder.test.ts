/**
 * @jest-environment node
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  closeSession,
  findOpenSession,
  minutesBetween,
  openSession,
  SessionConflictError,
  toTimesheetEntry,
} from '@/services/teacher-session-recorder';
import { FakeDb } from '@/test-utils/fake-db';

const asClient = (db: FakeDb) => db as unknown as SupabaseClient;

const base = {
  teacherId: 'teacher-1',
  studentId: 'student-1',
  parentId: 'parent-1',
};

describe('teacher session recorder', () => {
  it('writes a check-in the same way for every verification method', async () => {
    for (const method of [
      'qr_code',
      'face_recognition',
      'biometric',
    ] as const) {
      const db = new FakeDb();
      const session = await openSession(asClient(db), { ...base, method });

      expect(session).toMatchObject({
        teacher_id: 'teacher-1',
        student_id: 'student-1',
        parent_id: 'parent-1',
        session_type: 'sign_in',
        status: 'checked-in',
        verification_method: method,
      });
      expect(session.session_start).toBe(session.check_in_time);
      expect(session.session_end ?? null).toBeNull();
    }
  });

  it('records location, confidence and subject when given', async () => {
    const db = new FakeDb();
    const session = await openSession(asClient(db), {
      ...base,
      method: 'biometric',
      biometricVerified: true,
      confidence: 1.4, // clamped to the 0–1 range the table allows
      subject: '  Maths ',
      location: {
        latitude: 51.45,
        longitude: -0.97,
        accuracy: 12,
        distanceMeters: 8,
        verified: true,
      },
    });

    expect(session).toMatchObject({
      biometric_verified: true,
      location_verified: true,
      verification_confidence: 1,
      subject: 'Maths',
      check_in_latitude: 51.45,
      check_in_longitude: -0.97,
      check_in_accuracy_meters: 12,
      check_in_distance_meters: 8,
    });
  });

  it('refuses a second check-in while one is open', async () => {
    const db = new FakeDb();
    await openSession(asClient(db), { ...base, method: 'qr_code' });

    await expect(
      openSession(asClient(db), { ...base, method: 'qr_code' })
    ).rejects.toBeInstanceOf(SessionConflictError);
    expect(db.rows('teacher_sessions')).toHaveLength(1);
  });

  it('reports a conflict when the database index catches a double submit', async () => {
    const db = new FakeDb(
      {},
      {
        beforeInsert: () => {
          throw { code: '23505', message: 'duplicate key' };
        },
      }
    );
    await expect(
      openSession(asClient(db), { ...base, method: 'qr_code' })
    ).rejects.toBeInstanceOf(SessionConflictError);
  });

  it('records duration and hours on check-out', async () => {
    const db = new FakeDb();
    const session = await openSession(asClient(db), {
      ...base,
      method: 'qr_code',
    });
    // Pretend the check-in was 90 minutes ago.
    const startedAt = new Date(Date.now() - 90 * 60 * 1000).toISOString();
    Object.assign(db.rows('teacher_sessions')[0] as object, {
      session_start: startedAt,
    });

    const closed = await closeSession(asClient(db), {
      ...session,
      session_start: startedAt,
    });

    expect(closed).toMatchObject({
      status: 'checked-out',
      session_type: 'sign_out',
      duration_minutes: 90,
      total_hours: 1.5,
    });
    expect(closed.session_end).toBe(closed.check_out_time);
    expect(await findOpenSession(asClient(db), 'teacher-1')).toBeNull();
  });

  it('uses the end time a parent supplies for a forgotten session', async () => {
    const db = new FakeDb();
    const session = await openSession(asClient(db), {
      ...base,
      method: 'qr_code',
    });
    const start = new Date('2026-06-10T09:00:00Z');
    Object.assign(db.rows('teacher_sessions')[0] as object, {
      session_start: start.toISOString(),
    });

    const closed = await closeSession(
      asClient(db),
      { ...session, session_start: start.toISOString() },
      {
        endedAt: new Date('2026-06-10T10:00:00Z'),
        notes: 'Ended by parent (teacher did not check out).',
      }
    );

    expect(closed.duration_minutes).toBe(60);
    expect(closed.notes).toContain('Ended by parent');
  });

  it('closes the handshake visit when a handshake session is ended any other way', async () => {
    const start = '2026-06-10T09:00:00Z';
    const db = new FakeDb();
    const session = await openSession(asClient(db), {
      ...base,
      method: 'handshake',
    });
    Object.assign(db.rows('teacher_sessions')[0] as object, {
      session_start: start,
    });
    await db.from('handshake_visits').insert({
      id: 'visit-1',
      session_id: session.id,
      mid_check_status: 'pending',
      mid_check_due_at: '2026-06-10T09:20:00Z',
      ended_at: null,
      end_code_id: null,
    });

    // The parent ends it from the Visits list, 90 minutes in.
    await closeSession(
      asClient(db),
      { ...session, session_start: start },
      { endedAt: new Date('2026-06-10T10:30:00Z') }
    );

    const visit = db.rows('handshake_visits')[0]!;
    expect(visit.ended_at).toBe('2026-06-10T10:30:00.000Z');
    expect(visit.mid_check_status).toBe('missed');
    expect(visit.end_code_id).toBeNull();
  });

  it('leaves other sessions and their visits alone', async () => {
    const db = new FakeDb();
    const session = await openSession(asClient(db), {
      ...base,
      method: 'qr_code',
    });
    await db.from('handshake_visits').insert({
      id: 'visit-x',
      session_id: 'some-other-session',
      mid_check_status: 'pending',
      mid_check_due_at: '2026-06-10T09:20:00Z',
      ended_at: null,
    });
    await closeSession(asClient(db), session);
    expect(db.rows('handshake_visits')[0]!.ended_at).toBeNull();
  });

  it('will not end a session twice', async () => {
    const db = new FakeDb();
    const session = await openSession(asClient(db), {
      ...base,
      method: 'qr_code',
    });
    await closeSession(asClient(db), session);

    await expect(closeSession(asClient(db), session)).rejects.toBeInstanceOf(
      SessionConflictError
    );
  });

  it('never records a check-out at or before the check-in', async () => {
    const db = new FakeDb();
    const session = await openSession(asClient(db), {
      ...base,
      method: 'qr_code',
    });
    const closed = await closeSession(asClient(db), session, {
      endedAt: new Date(new Date(session.session_start).getTime() - 5000),
    });

    expect(new Date(closed.session_end as string).getTime()).toBeGreaterThan(
      new Date(session.session_start).getTime()
    );
    expect(closed.duration_minutes).toBe(0);
  });

  it('maps a session to the timesheet entry shape the dashboards use', async () => {
    const db = new FakeDb();
    const session = await openSession(asClient(db), {
      ...base,
      method: 'face_recognition',
    });
    expect(toTimesheetEntry(session)).toMatchObject({
      id: session.id,
      check_in_time: session.session_start,
      check_out_time: null,
      status: 'checked_in',
      verification_method: 'face_recognition',
    });
  });

  it('rounds minutes and never goes negative', () => {
    const start = new Date('2026-06-10T09:00:00Z');
    expect(minutesBetween(start, new Date('2026-06-10T09:00:29Z'))).toBe(0);
    expect(minutesBetween(start, new Date('2026-06-10T09:00:31Z'))).toBe(1);
    expect(minutesBetween(start, new Date('2026-06-10T08:00:00Z'))).toBe(0);
  });
});
