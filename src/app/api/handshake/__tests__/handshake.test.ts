/**
 * @jest-environment node
 *
 * Two-phone handshake – API tests. Written before the routes they exercise.
 * FakeDb stands in for Supabase; its beforeInsert hook reproduces the unique
 * constraints from migrations 024 and 027 so races behave as in Postgres.
 */
import { NextRequest } from 'next/server';
import { FakeDb } from '@/test-utils/fake-db';

process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE = 'true';
process.env.HANDSHAKE_PILOT_PARENT_IDS = 'parent-1,parent-2,parent-3';
process.env.HANDSHAKE_CODE_SECRET = 'test-secret-test-secret-test-secret-1234';

let db: FakeDb;
let currentUser: { id: string; email: string; role: string } = {
  id: 'user-t1',
  email: 't1@example.com',
  role: 'teacher',
};

const asTeacher = (id = 'user-t1') => {
  currentUser = { id, email: `${id}@example.com`, role: 'teacher' };
};
const asParent = (id = 'parent-1') => {
  currentUser = { id, email: `${id}@example.com`, role: 'parent' };
};
const asAdmin = () => {
  currentUser = { id: 'admin-1', email: 'admin@example.com', role: 'admin' };
};

jest.mock('@/lib/api-security', () => ({
  withRateLimit: () => (handler: unknown) => handler,
}));
jest.mock('@/lib/supabase-server', () => ({
  getSupabaseAdmin: () => db,
}));
jest.mock('@/lib/auth-middleware', () => {
  const wrap =
    (roles: string[]) =>
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    (req: NextRequest) => {
      if (!roles.includes(currentUser.role)) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 })
        );
      }
      return handler(req, {
        user: currentUser,
        authUser: {
          id: currentUser.id,
          email: currentUser.email,
          email_confirmed_at: 'x',
        },
        supabase: null,
      });
    };
  return {
    requireTeacherOrAdmin: wrap(['teacher', 'admin']),
    requireParentOrAdmin: wrap(['parent', 'admin']),
    requireAuth: wrap(['teacher', 'admin', 'parent']),
  };
});

// Teacher t1 teaches Ridhwan and t4 teaches Mohammed (both parent-1). Teacher t2 teaches both children of
// parent-2. Teacher t3 has no children. Admin is also teacher t1's profile.
const TEACHERS: Record<string, { id: string; name: string }[]> = {
  'user-t1': [{ id: 'teacher-1', name: 'Tess' }],
  'admin-1': [{ id: 'teacher-1', name: 'Tess' }],
  'user-t2': [{ id: 'teacher-2', name: 'Tom' }],
  'user-t3': [{ id: 'teacher-3', name: 'Tia' }],
  'user-t4': [{ id: 'teacher-4', name: 'Theo' }],
};
const STUDENTS = [
  {
    id: 'student-1',
    name: 'Ridhwan',
    parent_id: 'parent-1',
    assigned_teachers: ['teacher-1'],
  },
  {
    id: 'student-2',
    name: 'Moin',
    parent_id: 'parent-2',
    assigned_teachers: ['teacher-2'],
  },
  {
    id: 'student-3',
    name: 'Aisha',
    parent_id: 'parent-2',
    assigned_teachers: ['teacher-2'],
  },
  {
    id: 'student-4',
    name: 'Mohammed',
    parent_id: 'parent-1',
    assigned_teachers: ['teacher-4'],
  },
  {
    id: 'student-9',
    name: 'Zara',
    parent_id: 'parent-3',
    assigned_teachers: ['teacher-9'],
  },
];
jest.mock('@/lib/teacher-context', () => ({
  getTeacherRecordsForUser: async (_db: unknown, u: { id: string }) =>
    TEACHERS[u.id] ?? [],
  getAssignedStudents: async (_db: unknown, teachers: { id: string }[]) =>
    STUDENTS.filter(s =>
      teachers.some(t => s.assigned_teachers.includes(t.id))
    ),
  getTeacherForStudent: async (
    _db: unknown,
    teachers: { id: string }[],
    student: { assigned_teachers: string[] }
  ) => teachers.find(t => student.assigned_teachers.includes(t.id)) ?? null,
}));

const codeRoute = require('../code/route');
const scanRoute = require('../scan/route');
const visitsRoute = require('../visits/route');
const responseRoute = require('../response/route');
const activeRoute = require('../active/route');
const standinRoute = require('../standin/route');
const standinCodeRoute = require('../standin/code/route');
const recorder = require('@/services/teacher-session-recorder');

function req(url: string, method = 'GET', body?: unknown) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

let keyCounter = 0;
const key = () => `test-key-${++keyCounter}-${Date.now()}`;

async function issue(parent = 'parent-1', mode = 'in_person') {
  const before = currentUser;
  asParent(parent);
  const res = await codeRoute.POST(
    req('/api/handshake/code', 'POST', { mode })
  );
  currentUser = before;
  expect(res.status).toBe(200);
  return (await res.json()) as { code: string; token: string };
}

async function scan(body: Record<string, unknown>) {
  const res = await scanRoute.POST(
    req('/api/handshake/scan', 'POST', { idempotencyKey: key(), ...body })
  );
  return { status: res.status, body: await res.json() };
}

function freshDb(seed: Record<string, Record<string, unknown>[]> = {}) {
  return new FakeDb(
    {
      teachers: [
        { id: 'teacher-1', name: 'Tess' },
        { id: 'teacher-2', name: 'Tom' },
        { id: 'teacher-4', name: 'Theo' },
      ],
      students: STUDENTS.map(s => ({
        id: s.id,
        name: s.name,
        parent_id: s.parent_id,
      })),
      ...seed,
    },
    {
      beforeInsert: (table, row, rows) => {
        const dup = (cols: string[]) =>
          rows.some(r =>
            cols.every(c => r[c] !== undefined && r[c] === row[c])
          );
        if (
          table === 'teacher_sessions' &&
          rows.some(r => r.teacher_id === row.teacher_id && !r.session_end)
        ) {
          throw { code: '23505', message: 'one open per teacher' };
        }
        if (table === 'handshake_idempotency' && dup(['user_id', 'key'])) {
          throw { code: '23505', message: 'duplicate key' };
        }
        if (table === 'handshake_visits' && dup(['start_code_id'])) {
          throw { code: '23505', message: 'start code already used' };
        }
      },
    }
  );
}

const T0 = new Date('2026-12-09T10:00:00Z').getTime();
const at = (minutes: number) => jest.setSystemTime(T0 + minutes * 60_000);

beforeEach(() => {
  jest.useFakeTimers({ now: T0, doNotFake: ['nextTick', 'setImmediate'] });
  db = freshDb();
  asTeacher();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('handshake: start', () => {
  it('a fresh code opens a session through the recorder', async () => {
    const { code } = await issue();
    const res = await scan({
      code,
      location: { latitude: 51.44, longitude: -0.9 },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ step: 'started' });
    const [session] = db.rows('teacher_sessions');
    expect(session).toMatchObject({
      teacher_id: 'teacher-1',
      student_id: 'student-1',
      parent_id: 'parent-1',
      verification_method: 'handshake',
      status: 'checked-in',
    });
    const [visit] = db.rows('handshake_visits');
    expect(visit).toMatchObject({
      session_id: session!.id,
      mode: 'in_person',
      mid_check_status: 'pending',
    });
    expect(visit!.start_location).toMatchObject({ latitude: 51.44 });
    const due = new Date(visit!.mid_check_due_at as string).getTime() - T0;
    expect(due).toBeGreaterThanOrEqual(15 * 60_000);
    expect(due).toBeLessThanOrEqual(30 * 60_000);
  });

  it('the QR token works as well as the six digits', async () => {
    const { token } = await issue();
    expect((await scan({ token })).body).toMatchObject({ step: 'started' });
  });

  it('stores only hashes, never the code or token', async () => {
    const { code, token } = await issue();
    const stored = JSON.stringify(db.rows('handshake_codes'));
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(token);
  });

  it('an expired code is refused', async () => {
    const { code } = await issue();
    at(1); // 60 s later: past the 45 s life
    const res = await scan({ code });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('CODE_EXPIRED');
    expect(db.rows('teacher_sessions')).toHaveLength(0);
  });

  it('a used code is refused', async () => {
    const { code } = await issue();
    expect((await scan({ code })).status).toBe(200);
    const again = await scan({ code });
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('CODE_USED');
    expect(db.rows('teacher_sessions')).toHaveLength(1);
    expect(db.rows('teacher_sessions')[0]!.session_end ?? null).toBeNull();
  });

  it("another family's code is refused", async () => {
    const { code, token } = await issue('parent-3');
    expect((await scan({ code })).body.code).toBe('CODE_INVALID');
    expect((await scan({ token })).body.code).toBe('CODE_INVALID');
    expect(db.rows('teacher_sessions')).toHaveLength(0);
  });

  it('a teacher not assigned to the family is refused', async () => {
    const { code } = await issue();
    asTeacher('user-t3');
    const res = await scan({ code });
    expect(res.status).toBe(403);
    expect(db.rows('teacher_sessions')).toHaveLength(0);
  });

  it('a second start scan cannot open a duplicate session', async () => {
    const a = await issue();
    const b = await issue();
    const [r1, r2] = await Promise.all([
      scan({ code: a.code }),
      scan({ code: b.code }),
    ]);
    expect(
      [r1.status, r2.status].filter(s => s === 200).length
    ).toBeGreaterThanOrEqual(1);
    expect(db.rows('teacher_sessions')).toHaveLength(1);
    expect(db.rows('handshake_visits')).toHaveLength(1);
  });

  it('asks which child when the teacher has several in the family, without using the code', async () => {
    asTeacher('user-t2');
    const { code } = await issue('parent-2');
    const choose = await scan({ code });
    expect(choose.status).toBe(409);
    expect(choose.body.code).toBe('CHOOSE_STUDENT');
    expect(choose.body.students).toHaveLength(2);
    expect(db.rows('handshake_codes')[0]!.used_at ?? null).toBeNull();
    const ok = await scan({ code, studentId: 'student-3' });
    expect(ok.status).toBe(200);
    expect(db.rows('teacher_sessions')[0]!.student_id).toBe('student-3');
  });

  it('online: the typed code opens an online visit with no location', async () => {
    const { code } = await issue('parent-1', 'online');
    const res = await scan({ code, location: { latitude: 1, longitude: 1 } });
    expect(res.body.visit.mode).toBe('online');
    expect(db.rows('handshake_visits')[0]!.start_location ?? null).toBeNull();
    expect(db.rows('teacher_sessions')[0]!.notes).toContain('Online');
  });
});

describe('handshake: end and mid-visit check', () => {
  it('the end scan closes the session with the correct start, end and length', async () => {
    const start = await issue();
    await scan({ code: start.code });
    at(50);
    const end = await issue();
    const res = await scan({ code: end.code });
    expect(res.body.step).toBe('ended');
    const [session] = db.rows('teacher_sessions');
    expect(session!.session_start).toBe(new Date(T0).toISOString());
    expect(session!.session_end).toBe(new Date(T0 + 50 * 60_000).toISOString());
    expect(session!.duration_minutes).toBe(50);
    expect(session!.status).toBe('checked-out');
    expect(res.body.visit.endedAt).toBeTruthy();
    // The end code is still recorded after the recorder closed the visit.
    expect(db.rows('handshake_visits')[0]!.end_code_id).toBeTruthy();
  });

  it('one family code, two tutors at once: each starts and ends only their own visit', async () => {
    asTeacher('user-t1');
    const a = await scan({ code: (await issue()).code });
    expect(a.body.step).toBe('started');
    expect(a.body.visit.studentName).toBe('Ridhwan');

    at(10);
    asTeacher('user-t4');
    const b = await scan({ code: (await issue()).code });
    expect(b.body.step).toBe('started');
    expect(b.body.visit.studentName).toBe('Mohammed');
    expect(
      db.rows('teacher_sessions').filter(r => !r.session_end)
    ).toHaveLength(2);

    // Tutor 1 leaves: their visit ends, tutor 4's stays open.
    at(50);
    asTeacher('user-t1');
    const aEnd = await scan({ code: (await issue()).code });
    expect(aEnd.body.step).toBe('ended');
    expect(aEnd.body.visit.studentName).toBe('Ridhwan');
    const open = db.rows('teacher_sessions').filter(r => !r.session_end);
    expect(open.map(r => r.teacher_id)).toEqual(['teacher-4']);

    // The parent sees one open, one finished.
    asParent('parent-1');
    const list = await visitsRoute.GET(req('/api/handshake/visits'));
    const visits = (await list.json()).visits as Array<{
      studentName: string;
      endedAt: string | null;
    }>;
    expect(visits.filter(v => !v.endedAt).map(v => v.studentName)).toEqual([
      'Mohammed',
    ]);
    expect(visits.filter(v => v.endedAt).map(v => v.studentName)).toEqual([
      'Ridhwan',
    ]);

    // Tutor 4 leaves.
    at(70);
    asTeacher('user-t4');
    const bEnd = await scan({ code: (await issue()).code });
    expect(bEnd.body.step).toBe('ended');
    expect(bEnd.body.visit.durationMinutes).toBe(60);
  });

  it('a visit the parent ends from the Visits list closes at once, and the next scan starts a new visit', async () => {
    await scan({ code: (await issue()).code });
    at(40);
    const [session] = db.rows('teacher_sessions');
    // The parent's "End session" goes through the recorder, as every check-out does.
    await recorder.closeSession(db, session, {
      endedAt: new Date(T0 + 40 * 60_000),
    });

    const visit = db.rows('handshake_visits')[0]!;
    expect(visit.ended_at).toBe(new Date(T0 + 40 * 60_000).toISOString());
    const active = await activeRoute.GET(req('/api/handshake/active'));
    expect((await active.json()).visit).toBeNull();

    at(60);
    const next = await scan({ code: (await issue()).code });
    expect(next.body.step).toBe('started');
    expect(db.rows('handshake_visits')).toHaveLength(2);
  });

  it('the mid-visit check is issued once and a pass is recorded', async () => {
    await scan({ code: (await issue()).code });
    const due = new Date(
      db.rows('handshake_visits')[0]!.mid_check_due_at as string
    );
    jest.setSystemTime(due.getTime() + 60_000);
    const mid = await scan({ code: (await issue()).code });
    expect(mid.body.step).toBe('mid_check');
    expect(mid.body.visit.midCheck.status).toBe('passed');
    jest.setSystemTime(due.getTime() + 2 * 60_000);
    const next = await scan({ code: (await issue()).code });
    expect(next.body.step).toBe('ended'); // no second check
    expect(db.rows('handshake_visits')[0]!.mid_check_status).toBe('passed');
  });

  it('a missed check is recorded and does not block ending', async () => {
    await scan({ code: (await issue()).code });
    at(45); // the 15–30 min check plus its 10 min window has passed
    const active = await activeRoute.GET(req('/api/handshake/active'));
    const view = (await active.json()).visit;
    expect(view.midCheck.status).toBe('missed');
    const end = await scan({ code: (await issue()).code });
    expect(end.status).toBe(200);
    expect(end.body.step).toBe('ended');
    expect(db.rows('handshake_visits')[0]!.mid_check_status).toBe('missed');
  });

  it('"End visit now" while a check is due ends the visit and records not_due', async () => {
    await scan({ code: (await issue()).code });
    const due = new Date(
      db.rows('handshake_visits')[0]!.mid_check_due_at as string
    );
    jest.setSystemTime(due.getTime() + 60_000);
    const res = await scan({ code: (await issue()).code, intent: 'end' });
    expect(res.body.step).toBe('ended');
    expect(db.rows('handshake_visits')[0]!.mid_check_status).toBe('not_due');
  });

  it('ending before the check is due records not_due', async () => {
    await scan({ code: (await issue()).code });
    at(5);
    await scan({ code: (await issue()).code });
    expect(db.rows('handshake_visits')[0]!.mid_check_status).toBe('not_due');
  });
});

describe('handshake: repeats, limits and the switch', () => {
  it('a repeated request is saved once', async () => {
    const { code } = await issue();
    const idempotencyKey = 'same-key-123456';
    const first = await scanRoute.POST(
      req('/api/handshake/scan', 'POST', { code, idempotencyKey })
    );
    const second = await scanRoute.POST(
      req('/api/handshake/scan', 'POST', { code, idempotencyKey })
    );
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
    expect(db.rows('teacher_sessions')).toHaveLength(1);
    expect(db.rows('handshake_codes')[0]!.used_for).toBe('start');
  });

  it('a concurrent double tap opens one session', async () => {
    const { code } = await issue();
    const body = { code, idempotencyKey: 'double-tap-1234' };
    const [a, b] = await Promise.all([
      scanRoute.POST(req('/api/handshake/scan', 'POST', body)),
      scanRoute.POST(req('/api/handshake/scan', 'POST', body)),
    ]);
    expect([a.status, b.status]).toContain(200);
    expect(db.rows('teacher_sessions')).toHaveLength(1);
  });

  it('locks a teacher out after five wrong codes', async () => {
    await issue();
    for (let i = 0; i < 5; i++) {
      expect((await scan({ code: '000000' })).status).toBe(400);
    }
    const { code } = await issue();
    const locked = await scan({ code });
    expect(locked.status).toBe(429);
    expect(db.rows('teacher_sessions')).toHaveLength(0);
  });

  it('with the flag off every route is 404 and nothing is written', async () => {
    process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE = 'false';
    try {
      asParent();
      expect(
        (await codeRoute.POST(req('/api/handshake/code', 'POST', {}))).status
      ).toBe(404);
      asTeacher();
      expect(
        (
          await scanRoute.POST(
            req('/api/handshake/scan', 'POST', {
              code: '123456',
              idempotencyKey: key(),
            })
          )
        ).status
      ).toBe(404);
      expect((await activeRoute.GET(req('/api/handshake/active'))).status).toBe(
        404
      );
      expect(db.rows('handshake_codes')).toHaveLength(0);
    } finally {
      process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE = 'true';
    }
  });

  it('a family outside the pilot cannot get a code', async () => {
    asParent('parent-99');
    expect(
      (await codeRoute.POST(req('/api/handshake/code', 'POST', {}))).status
    ).toBe(404);
  });
});

describe('handshake: shared record and client answer', () => {
  async function endedVisit() {
    await scan({ code: (await issue()).code });
    at(40);
    await scan({ code: (await issue()).code });
    return db.rows('handshake_visits')[0]!.id as string;
  }

  it('family and teacher see the same record', async () => {
    const id = await endedVisit();
    asParent('parent-1');
    const family = await (
      await visitsRoute.GET(req(`/api/handshake/visits?id=${id}`))
    ).json();
    asTeacher();
    const teacher = await (
      await visitsRoute.GET(req(`/api/handshake/visits?id=${id}`))
    ).json();
    expect(family.visit).toEqual(teacher.visit);
    expect(family.visit).toMatchObject({
      studentName: 'Ridhwan',
      teacherName: 'Tess',
      durationMinutes: 40,
    });
    expect(JSON.stringify(family)).not.toMatch(/hash/i);
  });

  it('one family cannot read another family’s visits', async () => {
    const id = await endedVisit();
    asParent('parent-2');
    expect(
      (await visitsRoute.GET(req(`/api/handshake/visits?id=${id}`))).status
    ).toBe(404);
    const list = await (
      await visitsRoute.GET(req('/api/handshake/visits'))
    ).json();
    expect(list.visits).toHaveLength(0);
    asTeacher('user-t2');
    expect(
      (await visitsRoute.GET(req(`/api/handshake/visits?id=${id}`))).status
    ).toBe(404);
  });

  it('the client answers once; a repeat with the same key returns the first answer', async () => {
    const id = await endedVisit();
    asParent('parent-1');
    const body = {
      visitId: id,
      response: 'question',
      question: 'Was homework set?',
      idempotencyKey: 'answer-key-1234',
    };
    const first = await responseRoute.POST(
      req('/api/handshake/response', 'POST', body)
    );
    const repeat = await responseRoute.POST(
      req('/api/handshake/response', 'POST', body)
    );
    expect(first.status).toBe(200);
    expect(await repeat.json()).toEqual(await first.json());
    const other = await responseRoute.POST(
      req('/api/handshake/response', 'POST', {
        visitId: id,
        response: 'agree',
        idempotencyKey: 'answer-key-5678',
      })
    );
    expect(other.status).toBe(409);
    expect(db.rows('handshake_visits')[0]).toMatchObject({
      client_response: 'question',
      client_question: 'Was homework set?',
    });
  });

  it('another family cannot answer for a visit', async () => {
    const id = await endedVisit();
    asParent('parent-2');
    const res = await responseRoute.POST(
      req('/api/handshake/response', 'POST', {
        visitId: id,
        response: 'agree',
        idempotencyKey: 'answer-key-9999',
      })
    );
    expect(res.status).toBe(404);
  });

  it('an admin can act as the family and as the teacher', async () => {
    asAdmin();
    const res = await codeRoute.POST(
      req('/api/handshake/code', 'POST', { familyId: 'parent-1' })
    );
    expect(res.status).toBe(200);
    const { code } = await res.json();
    expect((await scan({ code })).body.step).toBe('started');
  });
});

describe('handshake: stand-in links', () => {
  it('a stand-in link shows a code with the stand-in’s name, and stops when revoked', async () => {
    asParent('parent-1');
    const created = await standinRoute.POST(
      req('/api/handshake/standin', 'POST', { name: 'Grandma' })
    );
    expect(created.status).toBe(200);
    const { token, link } = await created.json();
    expect(JSON.stringify(db.rows('handshake_standin_links'))).not.toContain(
      token
    );

    const shown = await standinCodeRoute.POST(
      req('/api/handshake/standin/code', 'POST', { token })
    );
    expect(shown.status).toBe(200);
    expect(shown.headers.get('referrer-policy')).toBe('no-referrer');
    const { code } = await shown.json();
    asTeacher();
    const started = await scan({ code });
    expect(started.body.visit.shownBy).toBe('Grandma');

    asParent('parent-1');
    expect(
      (
        await standinRoute.DELETE(
          req(`/api/handshake/standin?id=${link.id}`, 'DELETE')
        )
      ).status
    ).toBe(200);
    expect(
      (
        await standinCodeRoute.POST(
          req('/api/handshake/standin/code', 'POST', { token })
        )
      ).status
    ).toBe(404);
  });

  it('another family cannot revoke or list someone’s stand-in link', async () => {
    asParent('parent-1');
    const { link } = await (
      await standinRoute.POST(
        req('/api/handshake/standin', 'POST', { name: 'Nanny' })
      )
    ).json();
    asParent('parent-2');
    expect(
      (
        await standinRoute.DELETE(
          req(`/api/handshake/standin?id=${link.id}`, 'DELETE')
        )
      ).status
    ).toBe(404);
    expect(
      (await (await standinRoute.GET(req('/api/handshake/standin'))).json())
        .links
    ).toHaveLength(0);
  });
});
