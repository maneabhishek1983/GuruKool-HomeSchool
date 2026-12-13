import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireParent } from '@/lib/auth-middleware';
import { withRateLimit } from '@/lib/api-security';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { normEmail } from '@/lib/provider/access';
import {
  COUNCIL_DEFAULT,
  PROVIDER_DEFAULT,
  cleanScopes,
  scopesOf,
  type Scope,
} from '@/lib/provider/scopes';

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

  const [requestsRes, linksRes, childrenRes, providersRes] = await Promise.all([
    email
      ? db
          .from('provider_family_requests')
          .select('id, provider_id, requested_at')
          .eq('parent_email', email)
          .eq('status', 'pending')
      : Promise.resolve({ data: [], error: null }),
    db
      .from('provider_children')
      .select('*')
      .eq('parent_id', user.id)
      .is('revoked_at', null),
    db.from('students').select('id, name').eq('parent_id', user.id),
    // Councils a parent can choose from (migration 030; empty before it).
    db.from('providers').select('*').eq('kind', 'council').order('name'),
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
    scopes?: string[] | null;
  }>;
  const children = (childrenRes.data ?? []) as Array<{
    id: string;
    name: string;
  }>;
  const childName = new Map(children.map(c => [c.id, c.name]));
  const councilRows = (
    providersRes.error ? [] : (providersRes.data ?? [])
  ) as Array<{
    id: string;
    name: string;
  }>;
  const councils = councilRows.map(c => ({ id: c.id, name: c.name }));
  const councilIds = new Set(councilRows.map(c => c.id));

  // Who opened this family's records, newest first.
  const { data: views, error: viewsError } = children.length
    ? await db
        .from('provider_access_log')
        .select(
          'provider_id, student_id, viewer_email, action, month, viewed_at'
        )
        .in(
          'student_id',
          children.map(c => c.id)
        )
        .order('viewed_at', { ascending: false })
        .limit(20)
    : { data: [], error: null };
  const viewRows = (viewsError ? [] : (views ?? [])) as Array<{
    provider_id: string;
    student_id: string;
    viewer_email: string | null;
    action: string;
    month: string | null;
    viewed_at: string;
  }>;

  const names = await providerNames(db, [
    ...new Set([
      ...requests.map(r => r.provider_id),
      ...links.map(l => l.provider_id),
      ...viewRows.map(v => v.provider_id),
    ]),
  ]);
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
          scopes: scopesOf(l),
          isCouncil: councilIds.has(l.provider_id),
        })),
      councils,
      views: viewRows
        .filter(v => childName.has(v.student_id))
        .map(v => ({
          providerName: names.get(v.provider_id) ?? 'A provider',
          childName: childName.get(v.student_id) as string,
          viewer: v.viewer_email,
          action: v.action,
          month: v.month,
          at: v.viewed_at,
        })),
    },
    { headers: noStore }
  );
});

/**
 * Share these children (all the parent's own) with a provider or council.
 * Children already shared are left as they are.
 */
async function grantChildren(
  db: SupabaseClient,
  parentId: string,
  providerId: string,
  studentIds: string[],
  requestId: string | null,
  now: string,
  scopes: Scope[]
): Promise<NextResponse> {
  const { data: own } = await db
    .from('students')
    .select('id')
    .eq('parent_id', parentId)
    .in('id', studentIds);
  const ownIds = ((own ?? []) as Array<{ id: string }>).map(s => s.id);
  if (ownIds.length !== new Set(studentIds).size) {
    return NextResponse.json(
      { error: 'Choose only your own children.' },
      { status: 400 }
    );
  }
  const { data: live } = await db
    .from('provider_children')
    .select('student_id')
    .eq('provider_id', providerId)
    .in('student_id', ownIds)
    .is('revoked_at', null);
  const already = new Set(
    ((live ?? []) as Array<{ student_id: string }>).map(l => l.student_id)
  );
  const rows = ownIds
    .filter(id => !already.has(id))
    .map(id => ({
      provider_id: providerId,
      student_id: id,
      parent_id: parentId,
      request_id: requestId,
      granted_at: now,
    }));
  if (rows.length) {
    let { error } = await db
      .from('provider_children')
      .insert(rows.map(r => ({ ...r, scopes })));
    // Before migration 031 there is no scopes column: share without it.
    if (error && /scopes/.test(error.message ?? '')) {
      ({ error } = await db.from('provider_children').insert(rows));
    }
    if (error) {
      return NextResponse.json(
        { error: 'Could not save your choice. Try again.' },
        { status: 500 }
      );
    }
  }
  return NextResponse.json({ success: true });
}

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('accept'),
    requestId: z.string().uuid(),
    studentIds: z.array(z.string().uuid()).min(1).max(20),
  }),
  z.object({ action: z.literal('decline'), requestId: z.string().uuid() }),
  z.object({ action: z.literal('revoke'), linkId: z.string().uuid() }),
  z.object({
    action: z.literal('share'),
    providerId: z.string().uuid(),
    studentIds: z.array(z.string().uuid()).min(1).max(20),
    scopes: z.array(z.string()).max(10).optional(),
  }),
  z.object({
    action: z.literal('scopes'),
    linkId: z.string().uuid(),
    scopes: z.array(z.string()).max(10),
  }),
]);

/**
 * POST /api/parent/providers
 *   { action: 'accept', requestId, studentIds }  share these children
 *   { action: 'decline', requestId }
 *   { action: 'revoke', linkId }                 stop sharing one child
 *   { action: 'share', providerId, studentIds, scopes? }
 *                                                share with a council the
 *                                                parent chose (no request)
 *   { action: 'scopes', linkId, scopes }         change what one share
 *                                                includes (migration 031)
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

    if (body.action === 'scopes') {
      const { data, error } = await db
        .from('provider_children')
        .update({ scopes: cleanScopes(body.scopes), scopes_updated_at: now })
        .eq('id', body.linkId)
        .eq('parent_id', user.id)
        .is('revoked_at', null)
        .select('id')
        .maybeSingle();
      if (error) {
        return NextResponse.json(
          { error: 'Choosing what to share is not available yet.' },
          { status: 503 }
        );
      }
      if (!data) {
        return NextResponse.json({ error: 'Not found.' }, { status: 404 });
      }
      return NextResponse.json({ success: true });
    }

    if (body.action === 'share') {
      const { data: council } = await db
        .from('providers')
        .select('*')
        .eq('id', body.providerId)
        .maybeSingle();
      if (!council || (council as { kind?: string }).kind !== 'council') {
        return NextResponse.json(
          { error: 'Council not found.' },
          { status: 404 }
        );
      }
      const granted = await grantChildren(
        db,
        user.id,
        body.providerId,
        body.studentIds,
        null,
        now,
        body.scopes ? cleanScopes(body.scopes) : COUNCIL_DEFAULT
      );
      return granted;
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
      const granted = await grantChildren(
        db,
        user.id,
        found.provider_id,
        body.studentIds,
        found.id,
        now,
        PROVIDER_DEFAULT
      );
      if (granted.status !== 200) {
        return granted;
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
