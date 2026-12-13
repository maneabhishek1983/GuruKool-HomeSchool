/**
 * @jest-environment node
 *
 * End to end through the API routes, on an in-memory database: an admin
 * creates a provider, the provider asks a family, the parent agrees for one
 * child, the provider sees that child and its report, and the parent stops
 * sharing.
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
const OWNER: Who = {
  id: 'owner-1',
  email: 'boss@provider.test',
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

async function setUp() {
  // FakeDb ids are not uuids; the routes validate ids with zod, so give the
  // provider a real-looking one.
  who = ADMIN;
  const created = await admin.POST(
    req('/api/admin/providers', {
      method: 'POST',
      body: { name: 'Bright Tutors', ownerEmail: 'Boss@Provider.test ' },
    })
  );
  expect(created.status).toBe(201);
  const oldId = (db.rows('providers')[0] as { id: string }).id;
  const pid = '11111111-1111-4111-8111-111111111111';
  for (const t of ['providers', 'provider_members']) {
    for (const row of db.rows(t)) {
      if (row.id === oldId) row.id = pid;
      if (row.provider_id === oldId) row.provider_id = pid;
    }
  }
  return pid;
}

describe('provider accounts', () => {
  it('only an admin can create a provider', async () => {
    who = PARENT;
    const res = await admin.POST(
      req('/api/admin/providers', {
        method: 'POST',
        body: { name: 'X Ltd', ownerEmail: 'a@b.test' },
      })
    );
    expect(res.status).toBe(403);
  });

  it('runs from request to consent to report, and back', async () => {
    const pid = await setUp();

    // The owner is matched by email and linked on first sign-in.
    who = OWNER;
    let home = await (await provider.GET(req('/api/provider'))).json();
    expect(home.provider).toMatchObject({
      name: 'Bright Tutors',
      role: 'owner',
    });
    expect(home.children).toEqual([]);
    expect(db.rows('provider_members')[0]?.user_id).toBe('owner-1');

    // A stranger sees nothing.
    who = STRANGER;
    home = await (await provider.GET(req('/api/provider'))).json();
    expect(home.provider).toBeNull();
    const sneaky = await requests.POST(
      req('/api/provider/requests', {
        method: 'POST',
        body: { providerId: pid, parentEmail: 'mum@family.test' },
      })
    );
    expect(sneaky.status).toBe(404);

    // The owner asks the family.
    who = OWNER;
    const asked = await requests.POST(
      req('/api/provider/requests', {
        method: 'POST',
        body: { providerId: pid, parentEmail: 'MUM@family.test' },
      })
    );
    expect(asked.status).toBe(201);
    const requestRow = db.rows('provider_family_requests')[0] as { id: string };
    requestRow.id = '22222222-2222-4222-8222-222222222222';

    // Before the parent agrees, the provider cannot open the report.
    let report = await evidence.GET(
      req(`/api/reports/evidence?studentId=${KID_A}&month=2026-12`)
    );
    expect(report.status).toBe(404);

    // The parent sees the request and shares one child.
    who = PARENT;
    const mine = await (await parent.GET(req('/api/parent/providers'))).json();
    expect(mine.requests).toEqual([
      expect.objectContaining({ providerName: 'Bright Tutors' }),
    ]);
    const foreign = await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: {
          action: 'accept',
          requestId: requestRow.id,
          studentIds: [OTHER_KID],
        },
      })
    );
    expect(foreign.status).toBe(400);
    const ok = await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: {
          action: 'accept',
          requestId: requestRow.id,
          studentIds: [KID_A],
        },
      })
    );
    expect(ok.status).toBe(200);

    // The provider now sees Aisha, not Bilal, and can open her report.
    who = OWNER;
    home = await (await provider.GET(req('/api/provider'))).json();
    expect(home.children.map((c: { name: string }) => c.name)).toEqual([
      'Aisha',
    ]);
    expect(home.requests).toEqual([]);
    report = await evidence.GET(
      req(`/api/reports/evidence?studentId=${KID_A}&month=2026-12`)
    );
    expect(report.status).toBe(200);
    const blocked = await evidence.GET(
      req(`/api/reports/evidence?studentId=${KID_B}&month=2026-12`)
    );
    expect(blocked.status).toBe(404);
    const picker = await (
      await evidence.GET(req(`/api/reports/evidence?providerId=${pid}`))
    ).json();
    // FakeDb returns every column, so compare ids only.
    expect(picker.children.map((c: { id: string }) => c.id)).toEqual([KID_A]);

    // The parent stops sharing; the report closes again.
    who = PARENT;
    const sharing = (
      await (await parent.GET(req('/api/parent/providers'))).json()
    ).sharing;
    expect(sharing).toHaveLength(1);
    const link = db.rows('provider_children')[0] as { id: string };
    link.id = '33333333-3333-4333-8333-333333333333';
    const revoked = await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: { action: 'revoke', linkId: link.id },
      })
    );
    expect(revoked.status).toBe(200);
    who = OWNER;
    report = await evidence.GET(
      req(`/api/reports/evidence?studentId=${KID_A}&month=2026-12`)
    );
    expect(report.status).toBe(404);
  });

  it('lets the owner, and only the owner, manage staff', async () => {
    const pid = await setUp();
    who = OWNER;
    await provider.GET(req('/api/provider')); // links the owner
    const added = await members.POST(
      req('/api/provider/members', {
        method: 'POST',
        body: { providerId: pid, email: 'helper@provider.test' },
      })
    );
    expect(added.status).toBe(201);

    who = { id: 'helper-1', email: 'helper@provider.test', role: 'teacher' };
    const home = await (await provider.GET(req('/api/provider'))).json();
    expect(home.provider.role).toBe('staff');
    expect(home.members).toEqual([]);
    const denied = await members.POST(
      req('/api/provider/members', {
        method: 'POST',
        body: { providerId: pid, email: 'more@provider.test' },
      })
    );
    expect(denied.status).toBe(403);

    who = OWNER;
    const removed = await members.DELETE(
      req(
        `/api/provider/members?providerId=${pid}&email=helper@provider.test`,
        { method: 'DELETE' }
      )
    );
    expect(removed.status).toBe(200);
    const self = await members.DELETE(
      req(`/api/provider/members?providerId=${pid}&email=boss@provider.test`, {
        method: 'DELETE',
      })
    );
    expect(self.status).toBe(400);
  });

  it('lets a parent decline', async () => {
    const pid = await setUp();
    who = OWNER;
    await requests.POST(
      req('/api/provider/requests', {
        method: 'POST',
        body: { providerId: pid, parentEmail: 'mum@family.test' },
      })
    );
    const r = db.rows('provider_family_requests')[0] as {
      id: string;
      status: string;
    };
    r.id = '44444444-4444-4444-8444-444444444444';
    who = PARENT;
    const res = await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: { action: 'decline', requestId: r.id },
      })
    );
    expect(res.status).toBe(200);
    expect(r.status).toBe('declined');
    expect(db.rows('provider_children')).toHaveLength(0);
  });
});
