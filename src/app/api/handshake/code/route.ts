import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRateLimit } from '@/lib/api-security';
import { requireParentOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  disabledResponse,
  errorResponse,
  familyFor,
  PRIVATE_HEADERS,
} from '@/lib/handshake/http';
import { issueCode } from '@/lib/handshake/service';
import { isPilotFamily, pilotParentIds } from '@/lib/handshake/config';

const schema = z.object({
  mode: z.enum(['in_person', 'online']).default('in_person'),
  /** Admins only: the family to act for. Ignored for parents. */
  familyId: z.string().min(1).max(64).optional(),
});

/**
 * POST /api/handshake/code – a fresh code for the family's screen.
 * Called every 30 s by the "Start a visit" screen. 200 { code, token,
 * mode, issuedAt, expiresAt } · 404 flag off or family not in the pilot.
 */
export const POST = withRateLimit({
  keyPrefix: 'api:handshake:code',
  max: 30,
})(
  requireParentOrAdmin(async (request: NextRequest, { user }) => {
    const off = disabledResponse();
    if (off) {
      return off;
    }
    try {
      const body = await request.json().catch(() => ({}));
      const parsed = schema.safeParse(body ?? {});
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, code: 'INVALID', error: 'Invalid request' },
          { status: 400 }
        );
      }
      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const issued = await issueCode(db, {
        parentId: familyFor(user, parsed.data.familyId),
        mode: parsed.data.mode,
        shownBy: user.role === 'admin' ? 'Admin' : null,
      });
      return NextResponse.json(
        { success: true, ...issued },
        { status: 200, headers: PRIVATE_HEADERS }
      );
    } catch (error) {
      return errorResponse(error, 'Handshake code');
    }
  })
);

/**
 * GET /api/handshake/code – may this family use handshake? For an admin,
 * also the pilot families (id and name) to act for.
 */
export const GET = requireParentOrAdmin(
  async (_request: NextRequest, { user }) => {
    const off = disabledResponse();
    if (off) {
      return off;
    }
    try {
      if (user.role !== 'admin') {
        return NextResponse.json({
          success: true,
          eligible: isPilotFamily(user.id),
        });
      }
      const ids = [...pilotParentIds()];
      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const { data } = ids.length
        ? await db.from('users').select('id, name, email').in('id', ids)
        : { data: [] };
      return NextResponse.json({
        success: true,
        eligible: ids.length > 0,
        families: (
          (data ?? []) as { id: string; name?: string; email?: string }[]
        ).map(f => ({ id: f.id, name: f.name || f.email || 'Family' })),
      });
    } catch (error) {
      return errorResponse(error, 'Handshake eligibility');
    }
  }
);
