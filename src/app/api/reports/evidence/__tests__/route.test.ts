/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { FakeDb } from '@/test-utils/fake-db';

let db: FakeDb;
let role = 'parent';
let userId = 'parent-1';

jest.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: () => db,
}));
jest.mock('@/lib/auth-middleware', () => ({
  requireParentOrAdmin:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) =>
      handler(req, {
        user: { id: userId, email: 'p@example.com', role },
        authUser: { id: userId },
        supabase: null,
      }),
}));

const { GET } = require('../route') as {
  GET: (req: NextRequest) => Promise<Response>;
};

const get = (qs: string) =>
  GET(new NextRequest(`http://localhost/api/reports/evidence?${qs}`));

beforeEach(() => {
  role = 'parent';
  userId = 'parent-1';
  db = new FakeDb({
    students: [
      { id: 'kid-1', name: 'Amir Khan', parent_id: 'parent-1' },
      { id: 'kid-2', name: 'Other Child', parent_id: 'parent-2' },
    ],
    teachers: [{ id: 't-1', name: 'Ms Patel' }],
    teacher_sessions: [
      {
        id: 's-1',
        student_id: 'kid-1',
        teacher_id: 't-1',
        session_start: '2026-12-09T13:03:00.000Z',
        session_end: '2026-12-09T14:24:00.000Z',
        duration_minutes: 81,
        verification_method: 'handshake',
      },
      {
        id: 's-2',
        student_id: 'kid-1',
        teacher_id: 't-1',
        session_start: '2026-11-30T13:00:00.000Z',
        session_end: '2026-11-30T14:00:00.000Z',
        duration_minutes: 60,
        verification_method: 'qr_code',
      },
    ],
    handshake_visits: [
      {
        session_id: 's-1',
        client_response: 'agree',
        client_question: null,
        mid_check_status: 'passed',
      },
    ],
    data_sheets: [
      {
        student_id: 'kid-1',
        date: '2026-12-09',
        title: 'Maths',
        activities: [
          { activityName: 'Fractions', completed: true },
          { activityName: 'Skipped', completed: false },
        ],
        notes: null,
      },
    ],
  });
});

describe('GET /api/reports/evidence', () => {
  it("lists only the parent's own children", async () => {
    const res = await get('');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(
      body.children.map((c: { id: string; name: string }) => [c.id, c.name])
    ).toEqual([['kid-1', 'Amir Khan']]);
  });

  it("refuses another family's child", async () => {
    const res = await get('studentId=kid-2&month=2026-12');
    expect(res.status).toBe(404);
  });

  it('rejects a malformed month', async () => {
    const res = await get('studentId=kid-1&month=12-2026');
    expect(res.status).toBe(400);
  });

  it('builds the month from visits inside it only', async () => {
    const res = await get('studentId=kid-1&month=2026-12&plannedHours=5');
    expect(res.status).toBe(200);
    const { report } = await res.json();
    expect(report.visits).toHaveLength(1);
    expect(report.visits[0]).toMatchObject({
      tutor: 'Ms Patel',
      method: 'Visit code',
      agreement: 'agreed',
      midCheck: 'passed',
      dayNotes: 'Maths – Fractions',
    });
    expect(report.totals.plannedMonthMinutes).toBe(23 * 60);
  });

  it('downloads CSV', async () => {
    const res = await get('studentId=kid-1&month=2026-12&format=csv');
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain(
      'Visits Amir Khan 2026-12.csv'
    );
    expect(await res.text()).toContain('"Agreed by parent"');
  });

  it('lets an admin read a named family', async () => {
    role = 'admin';
    userId = 'admin-1';
    const res = await get('studentId=kid-2&month=2026-12&parentId=parent-2');
    expect(res.status).toBe(200);
  });
});
