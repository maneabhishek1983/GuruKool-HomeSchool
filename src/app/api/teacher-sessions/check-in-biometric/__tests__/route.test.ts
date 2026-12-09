/**
 * @jest-environment node
 *
 * Regression net for phone-unlock (WebAuthn) + location check-in, written
 * against the route as it was before the handshake pilot.
 */
import { NextRequest } from 'next/server';
import { FakeDb } from '@/test-utils/fake-db';

let db: FakeDb;
let assertionOk = true;

jest.mock('@/lib/api-security', () => ({
  withRateLimit: () => (handler: unknown) => handler,
}));
jest.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: () => db,
}));
jest.mock('@/lib/auth-middleware', () => ({
  requireTeacher:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) =>
      handler(req, {
        user: { id: 'user-1', email: 't@example.com', role: 'teacher' },
        authUser: { id: 'user-1', email: 't@example.com' },
        supabase: null,
      }),
}));
const HOME = { latitude: 51.44, longitude: -0.9 };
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
jest.mock('@/lib/webauthn-server', () => {
  class BiometricError extends Error {
    constructor(
      message: string,
      public status = 401,
      public code = 'BIOMETRIC_FAILED'
    ) {
      super(message);
    }
  }
  return {
    BiometricError,
    getRelyingParty: () => ({ rpID: 'localhost', origin: 'http://localhost' }),
    verifyAssertion: async () => {
      if (!assertionOk) {
        throw new BiometricError('Biometric check failed');
      }
    },
  };
});

const { POST } = require('../route') as {
  POST: (req: NextRequest) => Promise<Response>;
};

const STUDENT = '7d1f3c4e-2a5b-4c6d-8e9f-0a1b2c3d4e5f';

function post(
  action: 'check_in' | 'check_out',
  location: Record<string, number> = { ...HOME, accuracy: 10 }
) {
  return POST(
    new NextRequest(
      'http://localhost/api/teacher-sessions/check-in-biometric',
      {
        method: 'POST',
        body: JSON.stringify({
          action,
          studentId: STUDENT,
          response: {
            id: 'cred',
            rawId: 'cred',
            type: 'public-key',
            response: {},
          },
          challengeToken: 'token',
          location,
        }),
      }
    )
  );
}

describe.each(['off', 'on'])('with the handshake flag %s', flag => {
  beforeAll(() => {
    process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE = flag === 'on' ? 'true' : 'false';
  });
  afterAll(() => {
    delete process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE;
  });

  describe('POST /api/teacher-sessions/check-in-biometric', () => {
    beforeEach(() => {
      assertionOk = true;
    });

    it('checks in at home, then checks out', async () => {
      db = new FakeDb({});
      const first = await post('check_in');
      expect(first.status).toBe(200);
      expect(db.rows('teacher_sessions')[0]).toMatchObject({
        verification_method: 'biometric',
        status: 'checked-in',
        parent_id: 'parent-1',
      });
      const second = await post('check_out');
      expect(second.status).toBe(200);
      expect(db.rows('teacher_sessions')).toHaveLength(1);
      expect(db.rows('teacher_sessions')[0]?.session_end).toBeTruthy();
    });

    it('refuses away from home and opens nothing', async () => {
      db = new FakeDb({});
      const res = await post('check_in', {
        latitude: 51.6,
        longitude: -0.9,
        accuracy: 10,
      });
      expect(res.status).toBe(403);
      expect(db.rows('teacher_sessions')).toHaveLength(0);
    });

    it('refuses a location that is too vague', async () => {
      db = new FakeDb({});
      const res = await post('check_in', { ...HOME, accuracy: 5000 });
      expect(res.status).toBe(403);
      expect(db.rows('teacher_sessions')).toHaveLength(0);
    });

    it('refuses when the phone unlock fails', async () => {
      db = new FakeDb({});
      assertionOk = false;
      const res = await post('check_in');
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(db.rows('teacher_sessions')).toHaveLength(0);
    });

    it('will not check out with nothing open, or check in twice', async () => {
      db = new FakeDb({});
      expect((await post('check_out')).status).toBe(409);
      expect((await post('check_in')).status).toBe(200);
      expect((await post('check_in')).status).toBe(409);
      expect(db.rows('teacher_sessions')).toHaveLength(1);
    });
  });
});
