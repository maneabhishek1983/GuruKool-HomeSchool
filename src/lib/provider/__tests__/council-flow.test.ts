/**
 * @jest-environment node
 *
 * Council sharing (migration 030), end to end through the API routes on an
 * in-memory database: an admin sets up a council with its email domain, a
 * parent picks it and shares one child, council staff open the report, the
 * parent sees that they did, and the parent's term update shows in it.
 */
import { NextRequest } from 'next/server';
import { FakeDb } from '@/test-utils/fake-db';

let db: FakeDb;
interface Who {
  id: string;
  email: string;
  role: 'parent' | 'teacher' | 'admin';
}
let who: Who;
const ADMIN: Who = { id: 'admin-1', email: 'admin@x.test', role: 'admin' };
const OFFICER: Who = {
  id: 'officer-1',
  email: 'ehe.officer@reading.gov.uk',
  role: 'parent',
};
const STRANGER: Who = { id: 'str-1', email: 'nobody@x.test', role: 'parent' };
const PARENT: Who = {
  id: 'parent-1',
  email: 'mum@family.test',
  role: 'parent',
};

jest.mock('@/lib/supabase-server', () => ({ getSupabaseAdmin: () => db }));
jest.mock('@/lib/api-security', () => ({
  withRateLimit: () => (h: unknown) => h,
}));
jest.mock('@/lib/auth-middleware', () => {
  const wrap =
    (roles: string[] | null) =>
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) =>
      roles && !roles.includes(who.role)
        ? Promise.resolve(new Response(null, { status: 403 }))
        : handler(req, {
            user: who,
            authUser: {
              id: who.id,
              email: who.email,
              email_confirmed_at: '2026-01-01T00:00:00Z',
            },
          });
  return {
    requireAuth: wrap(null),
    requireAdmin: wrap(['admin']),
    requireParent: wrap(['parent']),
  };
});

const admin = require('@/app/api/admin/providers/route');
const provider = require('@/app/api/provider/route');
const requests = require('@/app/api/provider/requests/route');
const members = require('@/app/api/provider/members/route');
const parent = require('@/app/api/parent/providers/route');
const evidence = require('@/app/api/reports/evidence/route');
const updates = require('@/app/api/parent/education-updates/route');

const req = (url: string, init?: { method: string; body?: unknown }) =>
  new NextRequest(`http://localhost${url}`, {
    method: init?.method ?? 'GET',
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });

const KID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const KID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OTHER_KID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

beforeEach(() => {
  db = new FakeDb({
    students: [
      { id: KID_A, name: 'Aisha', parent_id: 'parent-1' },
      { id: KID_B, name: 'Bilal', parent_id: 'parent-1' },
      { id: OTHER_KID, name: 'Zed', parent_id: 'parent-9' },
    ],
    teacher_sessions: [],
    teachers: [],
    data_sheets: [],
    handshake_visits: [],
  });
});

async function setUpCouncil() {
  who = ADMIN;
  const bad = await admin.POST(
    req('/api/admin/providers', {
      method: 'POST',
      body: {
        name: 'Reading Borough Council',
        kind: 'council',
        emailDomain: 'reading.gov.uk',
        ownerEmail: 'someone@gmail.com',
      },
    })
  );
  expect(bad.status).toBe(400);
  const created = await admin.POST(
    req('/api/admin/providers', {
      method: 'POST',
      body: {
        name: 'Reading Borough Council',
        kind: 'council',
        emailDomain: '@Reading.gov.uk',
        ownerEmail: 'ehe.officer@reading.gov.uk',
      },
    })
  );
  expect(created.status).toBe(201);
  const oldId = (db.rows('providers')[0] as { id: string }).id;
  const pid = '55555555-5555-4555-8555-555555555555';
  for (const t of ['providers', 'provider_members']) {
    for (const row of db.rows(t)) {
      if (row.id === oldId) row.id = pid;
      if (row.provider_id === oldId) row.provider_id = pid;
    }
  }
  expect(db.rows('providers')[0]).toMatchObject({
    kind: 'council',
    email_domain: 'reading.gov.uk',
  });
  return pid;
}

describe('council sharing', () => {
  it('runs from the parent sharing to the council reading the report', async () => {
    const pid = await setUpCouncil();

    // The parent chooses the council from the list and shares one child.
    who = PARENT;
    const before = await (
      await parent.GET(req('/api/parent/providers'))
    ).json();
    expect(before.councils).toEqual([
      { id: pid, name: 'Reading Borough Council' },
    ]);
    const shared = await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: { action: 'share', providerId: pid, studentIds: [KID_A] },
      })
    );
    expect(shared.status).toBe(200);

    // The parent writes a term update for that child.
    const saved = await updates.PUT(
      req('/api/parent/education-updates', {
        method: 'PUT',
        body: {
          studentId: KID_A,
          term: 'Autumn 2026',
          body: 'Maths with a tutor twice a week; reading daily at home.',
        },
      })
    );
    expect(saved.status).toBe(200);

    // The council officer sees Aisha and opens her December report.
    who = OFFICER;
    const home = await (await provider.GET(req('/api/provider'))).json();
    expect(home.provider).toMatchObject({ kind: 'council' });
    expect(home.children.map((c: { name: string }) => c.name)).toEqual([
      'Aisha',
    ]);
    const res = await evidence.GET(
      req(`/api/reports/evidence?studentId=${KID_A}&month=2026-12`)
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.viewer).toEqual({
      kind: 'council',
      name: 'Reading Borough Council',
    });
    expect(body.parentUpdate.body).toMatch(/Maths with a tutor/);
    expect(body.canWriteUpdate).toBe(false);

    // The council cannot write the parent's update.
    const forged = await updates.PUT(
      req('/api/parent/education-updates', {
        method: 'PUT',
        body: { studentId: KID_A, term: 'Autumn 2026', body: 'x' },
      })
    );
    expect(forged.status).toBe(404);

    // The parent sees who opened it.
    who = PARENT;
    const after = await (await parent.GET(req('/api/parent/providers'))).json();
    expect(after.views).toEqual([
      expect.objectContaining({
        providerName: 'Reading Borough Council',
        childName: 'Aisha',
        viewer: 'ehe.officer@reading.gov.uk',
        action: 'report',
        month: '2026-12',
      }),
    ]);
  });

  it('keeps out staff whose email is not on the council domain', async () => {
    const pid = await setUpCouncil();
    who = OFFICER;
    await provider.GET(req('/api/provider'));
    const refused = await members.POST(
      req('/api/provider/members', {
        method: 'POST',
        body: { providerId: pid, email: 'helper@gmail.com' },
      })
    );
    expect(refused.status).toBe(400);
    const ok = await members.POST(
      req('/api/provider/members', {
        method: 'POST',
        body: { providerId: pid, email: 'colleague@reading.gov.uk' },
      })
    );
    expect(ok.status).toBe(201);

    // Even a member row added by hand with another domain does not let in.
    db.rows('provider_members').push({
      provider_id: pid,
      email: 'mum@family.test',
      role: 'staff',
      user_id: null,
    });
    who = PARENT;
    const home = await (await provider.GET(req('/api/provider'))).json();
    expect(home.provider).toBeNull();
  });

  it('will not let a parent "share" with an ordinary provider without asking', async () => {
    who = ADMIN;
    await admin.POST(
      req('/api/admin/providers', {
        method: 'POST',
        body: { name: 'Bright Tutors', ownerEmail: 'boss@provider.test' },
      })
    );
    const p = db.rows('providers')[0] as { id: string };
    p.id = '66666666-6666-4666-8666-666666666666';
    who = PARENT;
    const res = await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: { action: 'share', providerId: p.id, studentIds: [KID_A] },
      })
    );
    expect(res.status).toBe(404);
  });
});
