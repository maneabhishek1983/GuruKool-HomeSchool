/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { FakeDb } from '@/test-utils/fake-db';

let db: FakeDb;

jest.mock('@/lib/rate-limit-redis', () => ({
  withRedisRateLimit: () => (handler: unknown) => handler,
}));
jest.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: () => db,
}));
jest.mock('@/lib/auth-middleware', () => ({
  requireTeacherOrAdmin:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) =>
      handler(req, {
        user: { id: 'user-1', email: 't@example.com', role: 'teacher' },
        authUser: { id: 'user-1', email: 't@example.com' },
        supabase: null,
      }),
}));
jest.mock('@/lib/teacher-context', () => ({
  getTeacherRecordsForUser: async () => [{ id: 'teacher-1', name: 'Tess' }],
  getStudentRecord: async () => ({
    id: 'student-1',
    name: 'Ridhwan',
    parent_id: 'parent-1',
    home_latitude: 51.44,
    home_longitude: -0.9,
    geofence_radius_meters: 100,
  }),
  getTeacherForStudent: async () => ({ id: 'teacher-1', name: 'Tess' }),
}));

const { POST } = require('../route') as {
  POST: (req: NextRequest) => Promise<Response>;
};

const STUDENT = '7d1f3c4e-2a5b-4c6d-8e9f-0a1b2c3d4e5f';

function audit(id: string, ageMs = 1000) {
  return {
    id,
    teacher_id: 'teacher-1',
    student_id: 'student-1',
    verification_result: 'success',
    confidence_score: 0.82,
    consumed_at: null,
    created_at: new Date(Date.now() - ageMs).toISOString(),
  };
}

function post(body: Record<string, unknown>) {
  return POST(
    new NextRequest('http://localhost/api/teacher-sessions/check-in-face', {
      method: 'POST',
      body: JSON.stringify({ studentId: STUDENT, ...body }),
    })
  );
}

describe.each(['off', 'on'])('with the handshake flag %s', flag => {
  beforeAll(() => {
    process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE = flag === 'on' ? 'true' : 'false';
  });
  afterAll(() => {
    delete process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE;
  });

  describe('POST /api/teacher-sessions/check-in-face', () => {
    it('checks in, then checks out, from one face match each', async () => {
      db = new FakeDb({ face_verification_audit: [audit('a1')] });
      const first = await post({});
      expect(first.status).toBe(200);
      expect(await first.json()).toMatchObject({ action: 'check_in' });

      db.rows('face_verification_audit').push(audit('a2'));
      const second = await post({});
      expect(second.status).toBe(200);
      expect(await second.json()).toMatchObject({ action: 'check_out' });
      expect(db.rows('teacher_sessions')).toHaveLength(1);
      expect(db.rows('teacher_sessions')[0]?.session_end).toBeTruthy();
    });

    it('refuses to reuse one face match (double tap or retry)', async () => {
      db = new FakeDb({ face_verification_audit: [audit('a1')] });
      expect((await post({})).status).toBe(200);
      const replay = await post({});
      expect(replay.status).toBe(403);
      expect(db.rows('teacher_sessions')).toHaveLength(1);
      expect(db.rows('teacher_sessions')[0]?.session_end ?? null).toBeNull();
    });

    it('will not auto-close a session left open overnight', async () => {
      const yesterday = new Date(Date.now() - 20 * 3600 * 1000).toISOString();
      db = new FakeDb({
        face_verification_audit: [audit('a1')],
        teacher_sessions: [
          {
            id: 's-old',
            teacher_id: 'teacher-1',
            student_id: 'student-1',
            parent_id: 'parent-1',
            session_start: yesterday,
            session_end: null,
            status: 'checked-in',
          },
        ],
      });
      const res = await post({});
      expect(res.status).toBe(409);
      expect(db.rows('teacher_sessions')[0]?.session_end ?? null).toBeNull();
    });

    it('marks location verified only for a precise fix inside the fence', async () => {
      db = new FakeDb({ face_verification_audit: [audit('a1')] });
      await post({
        location: { latitude: 51.44, longitude: -0.9, accuracy: 5000 },
      });
      const session = db.rows('teacher_sessions')[0];
      expect(session?.location_verified ?? false).toBe(false);
    });

    it('refuses without a recent face match', async () => {
      db = new FakeDb({
        face_verification_audit: [audit('a1', 10 * 60 * 1000)],
      });
      expect((await post({})).status).toBe(403);
    });
  });
});
