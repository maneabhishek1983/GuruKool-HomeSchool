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
const termApi = require('@/app/api/reports/term/route');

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

describe('council sharing choices (migration 031)', () => {
  it('shares only what the parent chose, and lets them change it', async () => {
    const pid = await setUpCouncil();
    db.rows('data_sheets').push({
      student_id: KID_A,
      date: '2026-12-09',
      title: 'Maths',
      activities: [{ activityName: 'Fractions', completed: true }],
      notes: null,
    });
    db.rows('teacher_sessions').push({
      id: 's-1',
      teacher_id: 't-1',
      student_id: KID_A,
      parent_id: 'parent-1',
      session_start: '2026-12-09T13:00:00Z',
      session_end: '2026-12-09T14:30:00Z',
      duration_minutes: 90,
      verification_method: 'qr_code',
      visit_note: 'Fractions went well',
    });

    // Default for a council: tutors and the parent's update only.
    who = PARENT;
    await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: { action: 'share', providerId: pid, studentIds: [KID_A] },
      })
    );
    const link = db.rows('provider_children')[0] as {
      id: string;
      scopes: string[];
    };
    expect(link.scopes).toEqual(['tutors', 'parent_update']);

    who = OFFICER;
    await provider.GET(req('/api/provider'));
    let body = await (
      await evidence.GET(
        req(`/api/reports/evidence?studentId=${KID_A}&month=2026-12`)
      )
    ).json();
    expect(body.shared).toMatchObject({
      tutors: true,
      lessonNotes: false,
      download: false,
    });
    expect(JSON.stringify(body.report)).not.toContain('Fractions');
    expect(body.report.totals.minutes).toBe(90);
    const csv = await evidence.GET(
      req(`/api/reports/evidence?studentId=${KID_A}&month=2026-12&format=csv`)
    );
    expect(csv.status).toBe(403);

    // The parent adds lesson notes and downloads.
    link.id = '77777777-7777-4777-8777-777777777777';
    who = PARENT;
    const changed = await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: {
          action: 'scopes',
          linkId: link.id,
          scopes: ['tutors', 'lesson_notes', 'download', 'bogus'],
        },
      })
    );
    expect(changed.status).toBe(200);
    expect(link.scopes).toEqual(['tutors', 'lesson_notes', 'download']);

    who = OFFICER;
    body = await (
      await evidence.GET(
        req(`/api/reports/evidence?studentId=${KID_A}&month=2026-12`)
      )
    ).json();
    expect(JSON.stringify(body.report)).toContain('Fractions');
    expect(JSON.stringify(body.report)).not.toContain('went well');
    expect(
      (
        await evidence.GET(
          req(
            `/api/reports/evidence?studentId=${KID_A}&month=2026-12&format=csv`
          )
        )
      ).status
    ).toBe(200);

    // Another parent cannot change it.
    who = { id: 'parent-9', email: 'x@x.test', role: 'parent' };
    const foreign = await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: { action: 'scopes', linkId: link.id, scopes: [] },
      })
    );
    expect(foreign.status).toBe(404);
  });
});

describe('term summary access', () => {
  it('follows the same sharing and logs the council opening it', async () => {
    const pid = await setUpCouncil();
    db.rows('teacher_sessions').push({
      id: 's-1',
      teacher_id: 't-1',
      student_id: KID_A,
      parent_id: 'parent-1',
      session_start: '2026-10-06T13:00:00Z',
      session_end: '2026-10-06T14:00:00Z',
      duration_minutes: 60,
    });
    db.rows('teachers').push({ id: 't-1', name: 'Ms Patel' });
    db.rows('data_sheets').push({
      student_id: KID_A,
      date: '2026-10-06',
      title: 'Maths',
      activities: [],
      notes: null,
    });

    // The parent sees everything.
    who = PARENT;
    let res = await termApi.GET(
      req(`/api/reports/term?studentId=${KID_A}&term=Autumn%202026`)
    );
    expect(res.status).toBe(200);
    let body = await res.json();
    expect(body.summary.totals.minutes).toBe(60);
    expect(body.summary.subjects).toEqual([{ subject: 'Maths', days: 1 }]);

    // A stranger sees nothing; the council only once shared.
    who = OFFICER;
    await provider.GET(req('/api/provider'));
    res = await termApi.GET(
      req(`/api/reports/term?studentId=${KID_A}&term=Autumn%202026`)
    );
    expect(res.status).toBe(404);

    who = PARENT;
    await parent.POST(
      req('/api/parent/providers', {
        method: 'POST',
        body: { action: 'share', providerId: pid, studentIds: [KID_A] },
      })
    );
    who = OFFICER;
    body = await (
      await termApi.GET(
        req(`/api/reports/term?studentId=${KID_A}&term=Autumn%202026`)
      )
    ).json();
    expect(body.summary.totals.minutes).toBe(60);
    expect(body.summary.byTutor).toEqual([
      { tutor: 'Ms Patel', visits: 1, minutes: 60 },
    ]);
    expect(body.summary.subjects).toEqual([]);
    expect(db.rows('provider_access_log')).toHaveLength(1);

    // A bad term is refused.
    res = await termApi.GET(
      req(`/api/reports/term?studentId=${KID_A}&term=Winter%202026`)
    );
    expect(res.status).toBe(400);
  });
});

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
