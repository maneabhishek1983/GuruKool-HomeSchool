import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireParent } from '@/lib/auth-middleware';
import { withRateLimit } from '@/lib/api-security';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { normEmail } from '@/lib/provider/access';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store' };

async function providerNames(db: SupabaseClient, ids: string[]) {
  if (ids.length === 0) {
    return new Map<string, string>();
  }
  const { data } = await db.from('providers').select('id, name').in('id', ids);
  return new Map(
    ((data ?? []) as Array<{ id: string; name: string }>).map(p => [
      p.id,
      p.name,
    ])
  );
}

/**
 * GET /api/parent/providers
 *
 * Providers asking this family to share visit records, and the ones the
 * family already shares with, child by child.
 */
export const GET = requireParent(async (_request, { user }) => {
  const db = getSupabaseAdmin() as unknown as SupabaseClient;
  const email = normEmail(user.email);

  const [requestsRes, linksRes, childrenRes] = await Promise.all([
    email
      ? db
          .from('provider_family_requests')
          .select('id, provider_id, requested_at')
          .eq('parent_email', email)
          .eq('status', 'pending')
      : Promise.resolve({ data: [], error: null }),
    db
      .from('provider_children')
      .select('id, provider_id, student_id, granted_at')
      .eq('parent_id', user.id)
      .is('revoked_at', null),
    db.from('students').select('id, name').eq('parent_id', user.id),
  ]);

  const requests = (requestsRes.data ?? []) as Array<{
    id: string;
    provider_id: string;
    requested_at: string;
  }>;
  const links = (linksRes.data ?? []) as Array<{
    id: string;
    provider_id: string;
    student_id: string;
    granted_at: string;
  }>;
  const children = (childrenRes.data ?? []) as Array<{
    id: string;
    name: string;
  }>;
  const names = await providerNames(db, [
    ...new Set([
      ...requests.map(r => r.provider_id),
      ...links.map(l => l.provider_id),
    ]),
  ]);
  const childName = new Map(children.map(c => [c.id, c.name]));

  return NextResponse.json(
    {
      children,
      requests: requests.map(r => ({
        id: r.id,
        providerName: names.get(r.provider_id) ?? 'A provider',
        requestedAt: r.requested_at,
      })),
      sharing: links
        .filter(l => childName.has(l.student_id))
        .map(l => ({
          id: l.id,
          providerName: names.get(l.provider_id) ?? 'A provider',
          childName: childName.get(l.student_id) as string,
          since: l.granted_at,
        })),
    },
    { headers: noStore }
  );
});

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('accept'),
    requestId: z.string().uuid(),
    studentIds: z.array(z.string().uuid()).min(1).max(20),
  }),
  z.object({ action: z.literal('decline'), requestId: z.string().uuid() }),
  z.object({ action: z.literal('revoke'), linkId: z.string().uuid() }),
]);

/**
 * POST /api/parent/providers
 *   { action: 'accept', requestId, studentIds }  share these children
 *   { action: 'decline', requestId }
 *   { action: 'revoke', linkId }                 stop sharing one child
 */
export const POST = withRateLimit({
  keyPrefix: 'api:parent:providers',
  max: 30,
})(
  requireParent(async (request: NextRequest, { user }) => {
    const parsed = actionSchema.safeParse(
      await request.json().catch(() => null)
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Choose at least one child.' },
        { status: 400 }
      );
    }
    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const now = new Date().toISOString();
    const body = parsed.data;

    if (body.action === 'revoke') {
      const { data } = await db
        .from('provider_children')
        .update({ revoked_at: now })
        .eq('id', body.linkId)
        .eq('parent_id', user.id)
        .is('revoked_at', null)
        .select('id')
        .maybeSingle();
      if (!data) {
        return NextResponse.json({ error: 'Not found.' }, { status: 404 });
      }
      return NextResponse.json({ success: true });
    }

    const { data: req } = await db
      .from('provider_family_requests')
      .select('id, provider_id, parent_email, status')
      .eq('id', body.requestId)
      .maybeSingle();
    const found = req as {
      id: string;
      provider_id: string;
      parent_email: string;
      status: string;
    } | null;
    if (
      !found ||
      found.status !== 'pending' ||
      found.parent_email !== normEmail(user.email)
    ) {
      return NextResponse.json(
        { error: 'This request is no longer open.' },
        { status: 404 }
      );
    }

    if (body.action === 'accept') {
      const { data: own } = await db
        .from('students')
        .select('id')
        .eq('parent_id', user.id)
        .in('id', body.studentIds);
      const ownIds = ((own ?? []) as Array<{ id: string }>).map(s => s.id);
      if (ownIds.length !== new Set(body.studentIds).size) {
        return NextResponse.json(
          { error: 'Choose only your own children.' },
          { status: 400 }
        );
      }
      const { data: live } = await db
        .from('provider_children')
        .select('student_id')
        .eq('provider_id', found.provider_id)
        .in('student_id', ownIds)
        .is('revoked_at', null);
      const already = new Set(
        ((live ?? []) as Array<{ student_id: string }>).map(l => l.student_id)
      );
      const rows = ownIds
        .filter(id => !already.has(id))
        .map(id => ({
          provider_id: found.provider_id,
          student_id: id,
          parent_id: user.id,
          request_id: found.id,
          granted_at: now,
        }));
      if (rows.length) {
        const { error } = await db.from('provider_children').insert(rows);
        if (error) {
          return NextResponse.json(
            { error: 'Could not save your choice. Try again.' },
            { status: 500 }
          );
        }
      }
    }

    await db
      .from('provider_family_requests')
      .update({
        status: body.action === 'accept' ? 'accepted' : 'declined',
        decided_by: user.id,
        decided_at: now,
      })
      .eq('id', found.id)
      .eq('status', 'pending');

    return NextResponse.json({ success: true });
  })
);
