/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';

jest.mock('@/lib/api-security', () => ({
  withRateLimit: () => (handler: unknown) => handler,
}));
jest.mock('@/lib/supabase', () => ({
  getSupabaseAdmin: () => ({
    from: () => ({
      select: () => ({ limit: async () => ({ error: null }) }),
    }),
  }),
}));

import { GET } from '../route';

describe('GET /api/health', () => {
  it('reports status without server internals', async () => {
    const res = await GET(new NextRequest('http://localhost/api/health'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('healthy');
    expect(body.checks.supabase.ok).toBe(true);
    expect(body).not.toHaveProperty('memory');
    expect(body).not.toHaveProperty('uptime');
  });
});
