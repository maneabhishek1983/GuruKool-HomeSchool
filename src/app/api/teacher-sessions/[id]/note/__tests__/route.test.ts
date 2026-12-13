/**
 * @jest-environment node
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
  requireTeacher:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) =>
      handler(req, {
        user: { id: 'user-1', email: 't@example.com', role: 'teacher' },
        authUser: { id: 'user-1', email: 't@example.com' },
      }),
}));
jest.mock('@/lib/teacher-context', () => ({
  getTeacherRecordsForUser: async () => [{ id: 't-1' }],
}));

import { PUT } from '../route';

const SESSION = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function put(id: string, body: unknown) {
  return PUT(
    new NextRequest(`http://localhost/api/teacher-sessions/${id}/note`, {
      method: 'PUT',
      body: JSON.stringify(body),
    })
  );
}

beforeEach(() => {
  const ended = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  db = new FakeDb({
    teacher_sessions: [
      { id: SESSION, teacher_id: 't-1', session_end: ended },
      { id: OTHER, teacher_id: 't-9', session_end: ended },
    ],
  });
});

describe('PUT /api/teacher-sessions/:id/note', () => {
  it('saves the tutor’s note on their own visit', async () => {
    const res = await put(SESSION, { note: 'Times tables' });
    expect(res.status).toBe(200);
    expect((await res.json()).note).toBe('Times tables');
    expect(db.rows('teacher_sessions')[0]?.visit_note).toBe('Times tables');
  });

  it('will not touch another tutor’s visit', async () => {
    const res = await put(OTHER, { note: 'x' });
    expect(res.status).toBe(404);
    expect(db.rows('teacher_sessions')[1]?.visit_note).toBeUndefined();
  });

  it('rejects a bad body or id', async () => {
    expect((await put(SESSION, { note: 5 })).status).toBe(400);
    expect((await put('not-an-id', { note: 'x' })).status).toBe(404);
  });
});
