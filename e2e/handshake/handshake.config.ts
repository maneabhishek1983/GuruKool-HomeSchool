import { defineConfig, devices } from '@playwright/test';

/**
 * Handshake pilot browser tests. Run against a dev server started with the
 * GuruKool-Test Supabase project (never production):
 *   HANDSHAKE_E2E_BASE=http://localhost:3100 npx playwright test -c e2e/handshake/handshake.config.ts
 */
export default defineConfig({
  testDir: __dirname,
  testMatch: /.*\.spec\.ts/,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    ...devices['Pixel 7'],
    baseURL: process.env.HANDSHAKE_E2E_BASE || 'http://localhost:3100',
    trace: 'retain-on-failure',
  },
});
