import { test, expect, type BrowserContext, type Page } from '@playwright/test';

/**
 * Two-phone handshake, in the browser, with real sign-in against the
 * GuruKool-Test project. The /api/handshake/* answers are stood in for here
 * (shared in-memory visits, one per tutor), because the server needs the test project's
 * service-role key; the server logic itself is covered by the API tests and
 * the database tests. These tests check the two screens work together.
 */

const PW = process.env.E2E_PW ?? '';
const FLAG_ON = process.env.HANDSHAKE_E2E_FLAG !== 'off';

type Visit = Record<string, unknown> & { endedAt: string | null };
interface Tutor {
  key: string;
  name: string;
  childId: string;
  childName: string;
}
const TUTOR_A: Tutor = {
  key: 'a',
  name: 'Tutor A',
  childId: '44444444-0000-0000-0000-000000000001',
  childName: 'Child A1',
};
const TUTOR_C: Tutor = {
  key: 'c',
  name: 'Tutor C',
  childId: '44444444-0000-0000-0000-000000000002',
  childName: 'Child A2',
};
interface State {
  visits: Visit[];
  modeRequested: string[];
  scans: Array<Record<string, unknown>>;
  responses: Array<Record<string, unknown>>;
}

function newState(): State {
  return { visits: [], modeRequested: [], scans: [], responses: [] };
}

function visitView(t: Tutor, mode: string, endedAt: string | null): Visit {
  const start = new Date(Date.now() - 61 * 60_000).toISOString();
  return {
    id: `v-${t.key}`,
    sessionId: `s-${t.key}`,
    familyId: '11111111-0000-0000-0000-000000000001',
    teacherId: `t-${t.key}`,
    teacherName: t.name,
    studentId: t.childId,
    studentName: t.childName,
    mode,
    shownBy: 'Parent A',
    startedAt: start,
    midCheck: {
      status: endedAt ? 'not_due' : 'pending',
      dueAt: new Date(Date.now() + 20 * 60_000).toISOString(),
      windowEndsAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      at: null,
      dueNow: false,
    },
    endedAt,
    durationMinutes: endedAt ? 61 : null,
    clientResponse: null,
    clientQuestion: null,
    clientResponseAt: null,
  };
}

async function standIn(
  ctx: BrowserContext,
  st: State,
  mode: () => string,
  tutor: Tutor = TUTOR_A
) {
  const openFor = () =>
    st.visits.find(v => v.teacherName === tutor.name && !v.endedAt) ?? null;
  await ctx.route('**/api/handshake/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const body = req.postDataJSON?.() ?? null;
    const json = (status: number, data: unknown) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data),
      });

    if (url.pathname === '/api/handshake/code' && req.method() === 'GET') {
      return json(200, { eligible: true });
    }
    if (url.pathname === '/api/handshake/code' && req.method() === 'POST') {
      st.modeRequested.push(body.mode);
      return json(200, {
        code: '123456',
        token: 'GKH:testtoken',
        mode: body.mode,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 45_000).toISOString(),
      });
    }
    if (url.pathname === '/api/handshake/visits') {
      return json(200, { visits: st.visits });
    }
    if (url.pathname === '/api/handshake/standin') {
      return json(200, { links: [] });
    }
    if (url.pathname === '/api/handshake/active') {
      return json(200, {
        visit: openFor(),
        families: [
          {
            familyId: '11111111-0000-0000-0000-000000000001',
            students: [{ id: tutor.childId, name: tutor.childName }],
          },
        ],
      });
    }
    if (url.pathname === '/api/handshake/scan') {
      st.scans.push(body);
      if (body.code !== '123456' && body.token !== 'GKH:testtoken') {
        return json(400, {
          error: 'That code is not right. Ask for the code on screen now.',
          code: 'CODE_INVALID',
        });
      }
      const open = openFor();
      if (!open) {
        const v = visitView(tutor, mode(), null);
        st.visits.push(v);
        return json(200, {
          step: 'started',
          visit: v,
          message: `Visit started with ${tutor.childName}.`,
        });
      }
      const ended = visitView(tutor, mode(), new Date().toISOString());
      st.visits = st.visits.map(v => (v.id === open.id ? ended : v));
      return json(200, {
        step: 'ended',
        visit: ended,
        message: 'Visit ended. 61 minutes recorded.',
      });
    }
    if (url.pathname === '/api/handshake/response') {
      st.responses.push(body);
      st.visits = st.visits.map(v =>
        v.id === body.visitId
          ? {
              ...v,
              clientResponse: body.response,
              clientResponseAt: new Date().toISOString(),
            }
          : v
      );
      return json(200, {
        visit: st.visits.find(v => v.id === body.visitId) ?? null,
      });
    }
    return route.continue();
  });
}

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(url => !url.pathname.startsWith('/login'), {
    timeout: 30_000,
  });
}

test.describe('flag off', () => {
  test.skip(
    FLAG_ON,
    'run with HANDSHAKE_E2E_FLAG=off against a server with the flag off'
  );
  test('handshake pages are not there', async ({ page }) => {
    for (const p of [
      '/handshake/client',
      '/handshake/worker',
      '/handshake/standin',
    ]) {
      const res = await page.goto(p);
      expect(res?.status(), p).toBe(404);
    }
  });
  test('teacher check-in has no Handshake option; parent has no Visit code', async ({
    browser,
  }) => {
    const t = await browser.newContext();
    const tp = await t.newPage();
    await signIn(tp, 'tutor.a@test.invalid');
    await tp.goto('/teacher/dashboard?tab=checkin');
    await expect(tp.getByText('My fingerprint').first()).toBeVisible();
    await expect(tp.getByRole('tab', { name: 'Handshake' })).toHaveCount(0);
    const p = await browser.newContext();
    const pp = await p.newPage();
    await signIn(pp, 'parent.a@test.invalid');
    await pp.goto('/parent/dashboard');
    await pp.waitForLoadState('networkidle');
    await expect(pp.getByRole('link', { name: /Visit code/ })).toHaveCount(0);
  });
});

test.describe('flag on', () => {
  test.skip(!FLAG_ON, 'flag-on tests');
  test.skip(!PW, 'E2E_PW not set');

  for (const mode of ['in_person', 'online'] as const) {
    test(`two phones: start, end, client agrees (${mode})`, async ({
      browser,
    }) => {
      const st = newState();
      const parent = await browser.newContext();
      const tutor = await browser.newContext({ permissions: [] });
      await standIn(parent, st, () => mode);
      await standIn(tutor, st, () => mode);

      const pp = await parent.newPage();
      await signIn(pp, 'parent.a@test.invalid');
      await expect(pp.getByRole('link', { name: /Visit code/ })).toBeVisible();
      await pp.getByRole('link', { name: /Visit code/ }).click();
      await expect(
        pp.getByRole('heading', { level: 1, name: 'Visit code' })
      ).toBeVisible();
      await expect(pp).toHaveURL(/\/handshake\/client/);
      await expect(pp.getByLabel('Code 1 2 3 4 5 6')).toBeVisible();

      if (mode === 'online') {
        await expect(pp.getByAltText('Visit QR code')).toBeVisible();
        await pp.getByRole('switch').click();
        await expect.poll(() => st.modeRequested.at(-1)).toBe('online');
        await expect(pp.getByAltText('Visit QR code')).toHaveCount(0);
      } else {
        await expect(pp.getByAltText('Visit QR code')).toBeVisible();
      }

      const tp = await tutor.newPage();
      await signIn(tp, 'tutor.a@test.invalid');
      await tp.goto('/teacher/dashboard?tab=checkin');
      await tp.getByRole('tab', { name: 'Handshake' }).click();
      await expect(tp.getByText('Waiting for client')).toBeVisible();

      // Wrong code first: refused, nothing starts.
      await tp.getByRole('button', { name: 'Type the code' }).click();
      await tp.getByLabel('Six-digit code').fill('000000');
      await tp.getByRole('button', { name: 'Confirm' }).click();
      await expect(
        tp.getByRole('alert').filter({ hasText: 'not right' })
      ).toBeVisible();
      expect(st.visits).toHaveLength(0);

      // Right code: visit starts.
      await tp.getByRole('button', { name: 'Type the code' }).click();
      await tp.getByLabel('Six-digit code').fill('123456');
      await tp.getByRole('button', { name: 'Confirm' }).click();
      await expect(
        tp.getByRole('status').filter({ hasText: 'Visit started' })
      ).toBeVisible();
      await expect(tp.getByText('Child A1', { exact: true })).toBeVisible();
      await expect(
        tp.getByText(mode === 'online' ? /Online/ : /In person/)
      ).toBeVisible();

      // Each attempt carried its own idempotency key; the code never in the URL.
      const keys = st.scans.map(s => s.idempotencyKey);
      expect(new Set(keys).size).toBe(keys.length);

      // Parent sees the same visit without reloading.
      await expect(
        pp.getByRole('heading', { name: 'Happening now' })
      ).toBeVisible({
        timeout: 15_000,
      });
      await expect(pp.getByText('Tutor A with Child A1')).toBeVisible();
      await expect(pp.getByText('In progress')).toBeVisible();
      await expect(
        pp.getByRole('heading', { level: 1, name: 'Visit code' })
      ).toBeVisible();

      // End the visit.
      await tp.getByRole('button', { name: 'Type the code' }).click();
      await tp.getByLabel('Six-digit code').fill('123456');
      await tp.getByRole('button', { name: 'Confirm' }).click();
      await expect(
        tp.getByRole('status').filter({ hasText: 'Visit ended' })
      ).toBeVisible();
      await expect(tp.getByText('Waiting for client')).toBeVisible();

      // Client agrees.
      await expect(
        pp.getByRole('heading', { name: 'Happening now' })
      ).toHaveCount(0, {
        timeout: 15_000,
      });
      await expect(pp.getByRole('button', { name: 'Agree' })).toBeVisible({
        timeout: 15_000,
      });
      await pp.getByRole('button', { name: 'Agree' }).click();
      await expect.poll(() => st.responses.length).toBe(1);
      expect(st.responses[0]).toMatchObject({
        visitId: 'v-a',
        response: 'agree',
      });
      expect(
        String(st.responses[0]?.idempotencyKey ?? '').length
      ).toBeGreaterThanOrEqual(8);

      await parent.close();
      await tutor.close();
    });
  }

  test('one code, two tutors at once: each starts and ends their own visit', async ({
    browser,
  }) => {
    const st = newState();
    const parent = await browser.newContext();
    const tutorA = await browser.newContext();
    const tutorC = await browser.newContext();
    await standIn(parent, st, () => 'in_person');
    await standIn(tutorA, st, () => 'in_person', TUTOR_A);
    await standIn(tutorC, st, () => 'in_person', TUTOR_C);

    const pp = await parent.newPage();
    const now = pp.locator('section[aria-labelledby="hs-now"]');
    await signIn(pp, 'parent.a@test.invalid');
    await pp.goto('/handshake/client');
    await expect(pp.getByLabel('Code 1 2 3 4 5 6')).toBeVisible();

    const scan = async (page: Page) => {
      await page.getByRole('button', { name: 'Type the code' }).click();
      await page.getByLabel('Six-digit code').fill('123456');
      await page.getByRole('button', { name: 'Confirm' }).click();
    };
    const open = async (ctx: BrowserContext) => {
      const p = await ctx.newPage();
      await signIn(p, 'tutor.a@test.invalid');
      await p.goto('/teacher/dashboard?tab=checkin');
      await p.getByRole('tab', { name: 'Handshake' }).click();
      await expect(p.getByText('Waiting for client')).toBeVisible();
      return p;
    };

    const pa = await open(tutorA);
    await scan(pa);
    await expect(
      pa.getByRole('status').filter({ hasText: 'Visit started with Child A1' })
    ).toBeVisible();

    // A second tutor arrives for the other child: same code starts their visit.
    const pc = await open(tutorC);
    await scan(pc);
    await expect(
      pc.getByRole('status').filter({ hasText: 'Visit started with Child A2' })
    ).toBeVisible();

    await expect(now.getByText('Tutor A with Child A1')).toBeVisible({
      timeout: 15_000,
    });
    await expect(now.getByText('Tutor C with Child A2')).toBeVisible({
      timeout: 15_000,
    });

    const dash = await parent.newPage();
    await dash.goto('/parent/dashboard');
    await expect(
      dash.getByRole('link', { name: /Visit code.*2 in progress/ })
    ).toBeVisible({
      timeout: 20_000,
    });
    await dash.close();

    // Tutor A leaves: only their visit ends.
    await scan(pa);
    await expect(
      pa.getByRole('status').filter({ hasText: 'Visit ended' })
    ).toBeVisible();
    await expect(
      pp.getByRole('heading', { name: 'Finished today' })
    ).toBeVisible();
    await expect(now.getByText('Tutor A with Child A1')).toHaveCount(0, {
      timeout: 15_000,
    });
    await expect(now.getByText('Tutor C with Child A2')).toBeVisible();
    expect(st.visits.filter(v => !v.endedAt).map(v => v.teacherName)).toEqual([
      'Tutor C',
    ]);

    // Tutor C leaves.
    await scan(pc);
    await expect(
      pc.getByRole('status').filter({ hasText: 'Visit ended' })
    ).toBeVisible();
    await expect(
      pp.getByRole('heading', { name: 'Happening now' })
    ).toHaveCount(0, {
      timeout: 15_000,
    });

    await parent.close();
    await tutorA.close();
    await tutorC.close();
  });

  test('admin can open both screens', async ({ browser }) => {
    const st = newState();
    const ctx = await browser.newContext();
    await standIn(ctx, st, () => 'in_person');
    const page = await ctx.newPage();
    await signIn(page, 'admin@test.invalid');
    await page.goto('/handshake/client');
    await expect(
      page.getByRole('heading', { name: 'Visit code' })
    ).toBeVisible();
    await expect(page.getByText('This page is for')).toHaveCount(0);
    await page.goto('/handshake/worker');
    await expect(
      page.getByRole('heading', { name: 'Handshake check-in' })
    ).toBeVisible();
    await expect(page.getByText('Waiting for client')).toBeVisible();
  });

  test('stand-in page: no token shows a prompt, headers stop leaks', async ({
    page,
  }) => {
    const res = await page.goto('/handshake/standin');
    expect(res?.status()).toBe(200);
    const h = res!.headers();
    expect(h['referrer-policy']).toBe('no-referrer');
    expect(h['x-robots-tag']).toContain('noindex');
    expect(h['cache-control']).toContain('no-store');
    await expect(
      page.getByText('Open the full link you were sent.')
    ).toBeVisible();
  });

  test('a tutor cannot open the parent screen', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await signIn(page, 'tutor.a@test.invalid');
    await page.goto('/handshake/client');
    await expect(
      page.getByText('This page is for parent or admin accounts.')
    ).toBeVisible();
  });
});
