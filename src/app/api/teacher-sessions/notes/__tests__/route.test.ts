/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { FakeDb } from '@/test-utils/fake-db';

let db: FakeDb;

jest.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: () => db,
}));
jest.mock('@/lib/auth-middleware', () => ({
  requireTeacher:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) =>
      handler(req, { authUser: { id: 'user-1' } }),
}));
jest.mock('@/lib/teacher-context', () => ({
  getTeacherRecordsForUser: async () => [{ id: 't-1' }],
}));

import { GET } from '../route';

const ended = () => new Date(Date.now() - 3600e3).toISOString();
const call = () =>
  GET(new NextRequest('http://localhost/api/teacher-sessions/notes'));

describe('GET /api/teacher-sessions/notes', () => {
  it('lists recent visits once the note column exists', async () => {
    db = new FakeDb({
      teacher_sessions: [
        { id: 's1', teacher_id: 't-1', session_end: ended(), visit_note: null },
      ],
    });
    const body = await (await call()).json();
    expect(body.visits).toHaveLength(1);
  });

  it('shows nothing before migration 028 has run', async () => {
    db = new FakeDb({
      teacher_sessions: [{ id: 's1', teacher_id: 't-1', session_end: ended() }],
    });
    const body = await (await call()).json();
    expect(body.visits).toEqual([]);
  });
});
