import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { liveChildLinks, resolveMembership } from '@/lib/provider/access';
import { londonDate, monthRange } from '@/lib/evidence/report';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const noStore = { 'Cache-Control': 'no-store' };

/**
 * GET /api/provider[?providerId=]
 *
 * The provider home: the providers this person works for, and for the
 * chosen one, every child whose parent has agreed to share, with this
 * month's visits, plus open requests to families and (for owners) staff.
 * `{ memberships: [] }` when the person works for no provider.
 */
export const GET = requireAuth(async (request: NextRequest, { authUser }) => {
  const db = getSupabaseAdmin() as unknown as SupabaseClient;
  const params = new URL(request.url).searchParams;
  const providerId = params.get('providerId');
  const { membership, all } = await resolveMembership(db, authUser, providerId);
  // ?summary=1: just whether this person works for a provider (for the menu).
  if (params.get('summary')) {
    return NextResponse.json({ memberships: all }, { headers: noStore });
  }
  if (!membership) {
    return NextResponse.json(
      { memberships: all, provider: null },
      { status: providerId && all.length ? 404 : 200, headers: noStore }
    );
  }

  const links = await liveChildLinks(db, [membership.providerId]);
  const studentIds = links.map(l => l.student_id);
  const month = londonDate(new Date().toISOString()).slice(0, 7);
  const { from, to } = monthRange(month);

  const [studentsRes, sessionsRes, requestsRes, membersRes] = await Promise.all(
    [
      studentIds.length
        ? db.from('students').select('id, name').in('id', studentIds)
        : Promise.resolve({ data: [], error: null }),
      studentIds.length
        ? db
            .from('teacher_sessions')
            .select('*')
            .in('student_id', studentIds)
            .gte('session_start', from.toISOString())
            .lt('session_start', to.toISOString())
        : Promise.resolve({ data: [], error: null }),
      db
        .from('provider_family_requests')
        .select('id, parent_email, status, requested_at')
        .eq('provider_id', membership.providerId)
        .eq('status', 'pending')
        .order('requested_at', { ascending: false }),
      membership.role === 'owner'
        ? db
            .from('provider_members')
            .select('email, role, user_id, added_at')
            .eq('provider_id', membership.providerId)
        : Promise.resolve({ data: [], error: null }),
    ]
  );

  const sessions = (sessionsRes.data ?? []) as Array<{
    student_id: string;
    session_start: string;
    session_end: string | null;
    duration_minutes: number | null;
    visit_note?: string | null;
  }>;
  const names = new Map(
    ((studentsRes.data ?? []) as Array<{ id: string; name: string }>).map(s => [
      s.id,
      s.name,
    ])
  );

  const children = links
    .map(link => {
      const own = sessions.filter(s => s.student_id === link.student_id);
      const finished = own.filter(s => s.session_end);
      const last = [...own].sort((a, b) =>
        b.session_start.localeCompare(a.session_start)
      )[0];
      return {
        studentId: link.student_id,
        name: names.get(link.student_id) ?? 'Child',
        sharedSince: link.granted_at,
        visits: finished.length,
        minutes: finished.reduce((s, v) => s + (v.duration_minutes ?? 0), 0),
        openVisits: own.length - finished.length,
        withoutNote: finished.filter(v => !v.visit_note?.trim()).length,
        lastVisit: last?.session_start ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return NextResponse.json(
    {
      memberships: all,
      provider: {
        id: membership.providerId,
        name: membership.providerName,
        role: membership.role,
        kind: membership.kind,
      },
      month,
      children,
      requests: (
        (requestsRes.data ?? []) as Array<{
          id: string;
          parent_email: string;
          requested_at: string;
        }>
      ).map(r => ({
        id: r.id,
        parentEmail: r.parent_email,
        requestedAt: r.requested_at,
      })),
      members: (
        (membersRes.data ?? []) as Array<{
          email: string;
          role: string;
          user_id: string | null;
        }>
      ).map(m => ({ email: m.email, role: m.role, signedIn: !!m.user_id })),
    },
    { headers: noStore }
  );
});
