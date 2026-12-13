/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { FakeDb } from '@/test-utils/fake-db';

let db: FakeDb;
let who: { id: string; email: string; role: 'parent' | 'teacher' | 'admin' };

jest.mock('@/lib/supabase-server', () => ({ getSupabaseAdmin: () => db }));
jest.mock('@/lib/api-security', () => ({
  withRateLimit: () => (h: unknown) => h,
}));
jest.mock('@/lib/auth-middleware', () => ({
  requireAuth:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) =>
      handler(req, { user: who, authUser: { id: who.id, email: who.email } }),
}));
jest.mock('@/lib/teacher-context', () => ({
  getTeacherRecordsForUser: async (_db: unknown, u: { id: string }) =>
    u.id === 'tutor-user' ? [{ id: 't-1' }] : [],
}));

import { PATCH } from '../route';

const OLD = '11111111-1111-4111-8111-111111111111';
const FRESH = '22222222-2222-4222-8222-222222222222';
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();

function end(id: string, endedAt: string) {
  return PATCH(
    new NextRequest(`http://localhost/api/teacher-sessions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ endedAt }),
    })
  );
}

beforeEach(() => {
  db = new FakeDb({
    teacher_sessions: [
      {
        id: OLD,
        teacher_id: 't-1',
        parent_id: 'parent-1',
        session_start: hoursAgo(80),
        session_end: null,
        notes: null,
      },
      {
        id: FRESH,
        teacher_id: 't-1',
        parent_id: 'parent-1',
        session_start: hoursAgo(1),
        session_end: null,
        notes: null,
      },
    ],
    timesheet_entries: [],
  });
});

describe('PATCH /api/teacher-sessions/:id', () => {
  it('lets the parent end a forgotten visit and records that they did', async () => {
    who = { id: 'parent-1', email: 'p@x.test', role: 'parent' };
    const res = await end(OLD, hoursAgo(79));
    expect(res.status).toBe(200);
    const row = db.rows('teacher_sessions')[0] as {
      notes: string;
      session_end: string;
    };
    expect(row.notes).toContain('Ended by parent');
    expect(row.session_end).toBeTruthy();
  });

  it('lets the tutor end their own forgotten visit, marked as entered later', async () => {
    who = { id: 'tutor-user', email: 't@x.test', role: 'teacher' };
    const res = await end(OLD, hoursAgo(79));
    expect(res.status).toBe(200);
    expect(
      (db.rows('teacher_sessions')[0] as { notes: string }).notes
    ).toContain('Ended later by tutor');
  });

  it('makes the tutor check out normally while a visit is still current', async () => {
    who = { id: 'tutor-user', email: 't@x.test', role: 'teacher' };
    expect((await end(FRESH, new Date().toISOString())).status).toBe(409);
  });

  it('refuses anyone else', async () => {
    who = { id: 'other', email: 'o@x.test', role: 'teacher' };
    expect((await end(OLD, hoursAgo(79))).status).toBe(404);
    who = { id: 'parent-9', email: 'q@x.test', role: 'parent' };
    expect((await end(OLD, hoursAgo(79))).status).toBe(404);
  });

  it('refuses a visit longer than 24 hours', async () => {
    who = { id: 'parent-1', email: 'p@x.test', role: 'parent' };
    expect((await end(OLD, hoursAgo(1))).status).toBe(400);
  });
});
