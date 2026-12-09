import { test, expect, type BrowserContext, type Page } from '@playwright/test';

/**
 * Two-phone handshake, in the browser, with real sign-in against the
 * GuruKool-Test project. The /api/handshake/* answers are stood in for here
 * (one shared in-memory visit), because the server needs the test project's
 * service-role key; the server logic itself is covered by the API tests and
 * the database tests. These tests check the two screens work together.
 */

const PW = process.env.E2E_PW ?? '';
const FLAG_ON = process.env.HANDSHAKE_E2E_FLAG !== 'off';

type Visit = Record<string, unknown> & { endedAt: string | null };
interface State {
  visit: Visit | null;
  modeRequested: string[];
  scans: Array<Record<string, unknown>>;
  responses: Array<Record<string, unknown>>;
}

function newState(): State {
  return { visit: null, modeRequested: [], scans: [], responses: [] };
}

function visitView(mode: string, endedAt: string | null): Visit {
  const start = new Date(Date.now() - 61 * 60_000).toISOString();
  return {
    id: 'v1',
    sessionId: 's1',
    familyId: '11111111-0000-0000-0000-000000000001',
    teacherId: 't1',
    teacherName: 'Tutor A',
    studentId: '44444444-0000-0000-0000-000000000001',
    studentName: 'Child A1',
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

async function standIn(ctx: BrowserContext, st: State, mode: () => string) {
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
      return json(200, { visits: st.visit ? [st.visit] : [] });
    }
    if (url.pathname === '/api/handshake/standin') {
      return json(200, { links: [] });
    }
    if (url.pathname === '/api/handshake/active') {
      return json(200, {
        visit: st.visit && !st.visit.endedAt ? st.visit : null,
        families: [
          {
            familyId: '11111111-0000-0000-0000-000000000001',
            students: [
              { id: '44444444-0000-0000-0000-000000000001', name: 'Child A1' },
            ],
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
      if (!st.visit) {
        st.visit = visitView(mode(), null);
        return json(200, {
          step: 'started',
          visit: st.visit,
          message: 'Visit started with Child A1.',
        });
      }
      st.visit = visitView(mode(), new Date().toISOString());
      return json(200, {
        step: 'ended',
        visit: st.visit,
        message: 'Visit ended. 61 minutes recorded.',
      });
    }
    if (url.pathname === '/api/handshake/response') {
      st.responses.push(body);
      if (st.visit) {
        st.visit = {
          ...st.visit,
          clientResponse: body.response,
          clientResponseAt: new Date().toISOString(),
        };
      }
      return json(200, { visit: st.visit });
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
  test('teacher check-in has no Handshake option; parent has no Start a visit', async ({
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
    await expect(pp.getByRole('link', { name: 'Start a visit' })).toHaveCount(
      0
    );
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
      await expect(
        pp.getByRole('link', { name: 'Start a visit' })
      ).toBeVisible();
      await pp.getByRole('link', { name: 'Start a visit' }).click();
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
      expect(st.visit).toBeNull();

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
        pp.getByRole('heading', { level: 1, name: 'End the visit' })
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        pp.getByText('Show this to the tutor to finish')
      ).toBeVisible();
      await expect(pp.getByText(/Tutor A is with Child A1/)).toBeVisible();
      await expect(pp.getByText('Child A1').first()).toBeVisible({
        timeout: 15_000,
      });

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
        pp.getByRole('heading', { level: 1, name: 'Start a visit' })
      ).toBeVisible({ timeout: 15_000 });
      await expect(pp.getByRole('button', { name: 'Agree' })).toBeVisible({
        timeout: 15_000,
      });
      await pp.getByRole('button', { name: 'Agree' }).click();
      await expect.poll(() => st.responses.length).toBe(1);
      expect(st.responses[0]).toMatchObject({
        visitId: 'v1',
        response: 'agree',
      });
      expect(
        String(st.responses[0]?.idempotencyKey ?? '').length
      ).toBeGreaterThanOrEqual(8);

      await parent.close();
      await tutor.close();
    });
  }

  test('admin can open both screens', async ({ browser }) => {
    const st = newState();
    const ctx = await browser.newContext();
    await standIn(ctx, st, () => 'in_person');
    const page = await ctx.newPage();
    await signIn(page, 'admin@test.invalid');
    await page.goto('/handshake/client');
    await expect(
      page.getByRole('heading', { name: 'Start a visit' })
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
