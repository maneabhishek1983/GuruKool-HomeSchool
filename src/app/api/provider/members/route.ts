import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth-middleware';
import { withRateLimit } from '@/lib/api-security';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  emailMatchesDomain,
  isEmail,
  normEmail,
  resolveMembership,
} from '@/lib/provider/access';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const addSchema = z.object({
  providerId: z.string().uuid(),
  email: z.string().trim().max(254),
});

/** POST /api/provider/members { providerId, email } — owners add staff. */
export const POST = withRateLimit({
  keyPrefix: 'api:provider:members',
  max: 30,
})(
  requireAuth(async (request: NextRequest, { user, authUser }) => {
    const parsed = addSchema.safeParse(await request.json().catch(() => null));
    const email = normEmail(parsed.success ? parsed.data.email : '');
    if (!parsed.success || !isEmail(email)) {
      return NextResponse.json(
        { error: 'Enter a valid email address.' },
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
    if (membership.role !== 'owner') {
      return NextResponse.json(
        { error: 'Only the account owner can add staff.' },
        { status: 403 }
      );
    }
    if (membership.kind === 'council') {
      const { data: p } = await db
        .from('providers')
        .select('*')
        .eq('id', membership.providerId)
        .maybeSingle();
      const domain = (p as { email_domain?: string | null } | null)
        ?.email_domain;
      if (!domain || !emailMatchesDomain(email, domain)) {
        return NextResponse.json(
          {
            error: domain
              ? `Council staff must use an @${domain} address.`
              : 'This council has no email domain set.',
          },
          { status: 400 }
        );
      }
    }
    const { data: existing } = await db
      .from('provider_members')
      .select('email')
      .eq('provider_id', membership.providerId)
      .eq('email', email)
      .maybeSingle();
    if (existing) {
      return NextResponse.json({ success: true, alreadyMember: true });
    }
    const { error } = await db.from('provider_members').insert({
      provider_id: membership.providerId,
      email,
      role: 'staff',
      added_by: user.id,
    });
    if (error) {
      return NextResponse.json(
        { error: 'Could not add that person.' },
        { status: 500 }
      );
    }
    return NextResponse.json({ success: true }, { status: 201 });
  })
);

/** DELETE /api/provider/members?providerId=&email= — owners remove staff. */
export const DELETE = requireAuth(
  async (request: NextRequest, { user, authUser }) => {
    const params = new URL(request.url).searchParams;
    const email = normEmail(params.get('email'));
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
    if (membership.role !== 'owner') {
      return NextResponse.json(
        { error: 'Only the account owner can remove staff.' },
        { status: 403 }
      );
    }
    if (email === normEmail(user.email)) {
      return NextResponse.json(
        { error: 'You cannot remove yourself.' },
        { status: 400 }
      );
    }
    const { data } = await db
      .from('provider_members')
      .delete()
      .eq('provider_id', membership.providerId)
      .eq('email', email)
      .eq('role', 'staff')
      .select('email');
    if (!data || (data as unknown[]).length === 0) {
      return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  }
);
