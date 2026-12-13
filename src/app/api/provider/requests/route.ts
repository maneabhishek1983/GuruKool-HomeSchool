import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-middleware';
import { withRateLimit } from '@/lib/api-security';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { isEmail, normEmail, resolveMembership } from '@/lib/provider/access';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const createSchema = z.object({
  providerId: z.string().uuid(),
  parentEmail: z.string().trim().max(254),
});

/**
 * POST /api/provider/requests { providerId, parentEmail }
 *
 * Asks a family to share their children's visit records. Nothing is shared
 * until the parent signs in with that email and agrees, child by child.
 */
export const POST = withRateLimit({
  keyPrefix: 'api:provider:requests',
  max: 30,
})(
  requireAuth(async (request: NextRequest, { user, authUser }) => {
    const parsed = createSchema.safeParse(
      await request.json().catch(() => null)
    );
    const parentEmail = normEmail(
      parsed.success ? parsed.data.parentEmail : ''
    );
    if (!parsed.success || !isEmail(parentEmail)) {
      return NextResponse.json(
        { error: "Enter the parent's email address." },
        { status: 400 }
      );
    }
    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const { membership } = await resolveMembership(
      db,
      authUser,
      parsed.data.providerId
    );
    if (!membership) {
      return NextResponse.json(
        { error: 'Provider not found.' },
        { status: 404 }
      );
    }
    if (parentEmail === normEmail(user.email)) {
      return NextResponse.json(
        { error: 'Use the parent’s email, not your own.' },
        { status: 400 }
      );
    }

    const { data: open } = await db
      .from('provider_family_requests')
      .select('id')
      .eq('provider_id', membership.providerId)
      .eq('parent_email', parentEmail)
      .eq('status', 'pending')
      .maybeSingle();
    if (open) {
      return NextResponse.json({
        success: true,
        alreadyAsked: true,
        request: open,
      });
    }

    const { data, error } = await db
      .from('provider_family_requests')
      .insert({
        provider_id: membership.providerId,
        parent_email: parentEmail,
        status: 'pending',
        requested_by: user.id,
      })
      .select('id, parent_email, requested_at')
      .single();
    if (error || !data) {
      return NextResponse.json(
        { error: 'Could not send the request.' },
        { status: 500 }
      );
    }
    return NextResponse.json({ success: true, request: data }, { status: 201 });
  })
);

/** DELETE /api/provider/requests?id=&providerId= — withdraw an open request. */
export const DELETE = requireAuth(
  async (request: NextRequest, { user, authUser }) => {
    const params = new URL(request.url).searchParams;
    const id = params.get('id') ?? '';
    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const { membership } = await resolveMembership(
      db,
      authUser,
      params.get('providerId')
    );
    if (!membership) {
      return NextResponse.json(
        { error: 'Provider not found.' },
        { status: 404 }
      );
    }
    const { data } = await db
      .from('provider_family_requests')
      .update({
        status: 'cancelled',
        decided_by: user.id,
        decided_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('provider_id', membership.providerId)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();
    if (!data) {
      return NextResponse.json(
        { error: 'Request not found.' },
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true });
  }
);
