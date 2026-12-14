/**
 * @jest-environment node
 *
 * "Help me write this": the draft comes from the child's recorded visits,
 * only the child's own parent can ask for it, and nothing is saved.
 */
import { NextRequest } from 'next/server';
import { FakeDb } from '@/test-utils/fake-db';

let db: FakeDb;
let who = { id: 'parent-1', email: 'mum@family.test', role: 'parent' };

jest.mock('@/lib/supabase-server', () => ({ getSupabaseAdmin: () => db }));
jest.mock('@/lib/api-security', () => ({
  withRateLimit: () => (h: unknown) => h,
}));
jest.mock('@/lib/auth-middleware', () => ({
  requireParent:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) =>
      who.role !== 'parent'
        ? Promise.resolve(new Response(null, { status: 403 }))
        : handler(req, { user: who, authUser: { id: who.id } }),
}));

const route = require('@/app/api/parent/education-updates/draft/route');

const KID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const post = (body: unknown) =>
  route.POST(
    new NextRequest('http://localhost/api/parent/education-updates/draft', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );

beforeEach(() => {
  delete process.env.PARENT_UPDATE_AI;
  who = { id: 'parent-1', email: 'mum@family.test', role: 'parent' };
  db = new FakeDb({
    students: [
      { id: KID, name: 'Aisha Khan', parent_id: 'parent-1' },
      { id: OTHER, name: 'Zed', parent_id: 'parent-9' },
    ],
    teachers: [{ id: 't1', name: 'Ms Patel' }],
    teacher_sessions: [
      {
        id: 's1',
        student_id: KID,
        teacher_id: 't1',
        session_start: '2026-10-06T13:00:00Z',
        session_end: '2026-10-06T14:00:00Z',
        duration_minutes: 60,
        verification_method: 'qr_code',
        status: 'completed',
      },
    ],
    data_sheets: [],
    handshake_visits: [],
    parent_education_updates: [],
  });
});

describe('POST /api/parent/education-updates/draft', () => {
  it('drafts from the records without saving', async () => {
    const res = await post({ studentId: KID, term: 'Autumn 2026' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe('template');
    expect(body.draft).toContain('Aisha has had 1 tutor visit,');
    expect(body.draft).toContain('What went well:');
    expect(db.rows('parent_education_updates')).toHaveLength(0);
  });

  it("refuses another family's child", async () => {
    const res = await post({ studentId: OTHER, term: 'Autumn 2026' });
    expect(res.status).toBe(404);
  });

  it('refuses a bad term', async () => {
    const res = await post({ studentId: KID, term: 'Winter 2026' });
    expect(res.status).toBe(400);
  });

  it('is for parents only', async () => {
    who = { id: 'officer', email: 'o@reading.gov.uk', role: 'teacher' };
    const res = await post({ studentId: KID, term: 'Autumn 2026' });
    expect(res.status).toBe(403);
  });
});
