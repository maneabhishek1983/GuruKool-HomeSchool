/**
 * @jest-environment node
 *
 * Regression net for QR check-in/out, written against the route as it was
 * before the handshake pilot. It must keep passing unchanged.
 */
import { NextRequest } from 'next/server';
import { FakeDb } from '@/test-utils/fake-db';

let db: FakeDb;

jest.mock('@/lib/api-security', () => ({
  withRateLimit: () => (handler: unknown) => handler,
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
}));

const { POST } = require('../route') as {
  POST: (req: NextRequest) => Promise<Response>;
};

const CODE = '0b7e3f1a-9c2d-4e5f-8a6b-1c2d3e4f5a6b';
const OTHER_CODE = '1c8f4a2b-0d3e-4f6a-9b7c-2d3e4f5a6b7c';

function qr(id: string, teacherId = 'teacher-1', parentId = 'parent-1') {
  return {
    id,
    teacher_id: teacherId,
    student_id: 'student-1',
    parent_id: parentId,
    usage_count: 0,
    is_active: true,
  };
}

function scan(qrData: string, extra: Record<string, unknown> = {}) {
  return POST(
    new NextRequest('http://localhost/api/teacher-sessions/scan', {
      method: 'POST',
      body: JSON.stringify({ qrData, ...extra }),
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

  describe('POST /api/teacher-sessions/scan (QR)', () => {
    it('checks in on the first scan and out on the second', async () => {
      db = new FakeDb({
        teacher_qr_codes: [qr(CODE)],
        students: [{ id: 'student-1', name: 'Ridhwan' }],
      });

      const first = await scan(`GK:${CODE}`);
      expect(first.status).toBe(200);
      expect(await first.json()).toMatchObject({ action: 'check_in' });
      const opened = db.rows('teacher_sessions')[0];
      expect(opened).toMatchObject({
        teacher_id: 'teacher-1',
        student_id: 'student-1',
        parent_id: 'parent-1',
        verification_method: 'qr_code',
        status: 'checked-in',
      });

      const second = await scan(`GK:${CODE}`);
      expect(second.status).toBe(200);
      expect(await second.json()).toMatchObject({ action: 'check_out' });
      expect(db.rows('teacher_sessions')).toHaveLength(1);
      expect(db.rows('teacher_sessions')[0]?.session_end).toBeTruthy();
      expect(db.rows('teacher_sessions')[0]?.status).toBe('checked-out');
    });

    it('will not scan out of a visit left open for days', async () => {
      db = new FakeDb({
        teacher_qr_codes: [qr(CODE)],
        students: [{ id: 'student-1', name: 'Ridhwan' }],
      });
      await scan(`GK:${CODE}`);
      const open = db.rows('teacher_sessions')[0] as { session_start: string };
      open.session_start = new Date(Date.now() - 80 * 3600e3).toISOString();

      const res = await scan(`GK:${CODE}`);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: 'Visit never ended' });
      expect(db.rows('teacher_sessions')[0]?.session_end).toBeFalsy();
    });

    it('refuses an unknown or inactive code', async () => {
      db = new FakeDb({
        teacher_qr_codes: [{ ...qr(CODE), is_active: false }],
      });
      expect((await scan(`GK:${CODE}`)).status).toBe(400);
      expect((await scan('not-a-code')).status).toBe(400);
      expect(db.rows('teacher_sessions')).toHaveLength(0);
    });

    it("refuses another teacher's code", async () => {
      db = new FakeDb({ teacher_qr_codes: [qr(CODE, 'teacher-2')] });
      expect((await scan(`GK:${CODE}`)).status).toBe(403);
      expect(db.rows('teacher_sessions')).toHaveLength(0);
    });

    it("will not check out with another family's code", async () => {
      db = new FakeDb({
        teacher_qr_codes: [qr(CODE), qr(OTHER_CODE, 'teacher-1', 'parent-2')],
      });
      expect((await scan(`GK:${CODE}`)).status).toBe(200);
      const wrong = await scan(`GK:${OTHER_CODE}`, { sessionType: 'sign_out' });
      expect(wrong.status).toBe(409);
      expect(db.rows('teacher_sessions')[0]?.session_end ?? null).toBeNull();
    });

    it('will not open a second session when sign_in is forced', async () => {
      db = new FakeDb({ teacher_qr_codes: [qr(CODE)] });
      expect((await scan(`GK:${CODE}`)).status).toBe(200);
      const again = await scan(`GK:${CODE}`, { sessionType: 'sign_in' });
      expect(again.status).toBe(409);
      expect(db.rows('teacher_sessions')).toHaveLength(1);
    });

    it('rejects an invalid body', async () => {
      db = new FakeDb({});
      expect((await scan('')).status).toBe(400);
    });
  });
});
