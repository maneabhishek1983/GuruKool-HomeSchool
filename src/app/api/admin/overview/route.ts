import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';

/**
 * GET /api/admin/overview – the operator's view, read only.
 *
 * Real counts, every account and the latest visits. Nothing here creates or
 * changes anything: parents sign up themselves and tutors join from a
 * family's invitation.
 */
export const GET = requireAdmin(async () => {
  try {
    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();

    const [users, children, openVisits, weekVisits, recent] = await Promise.all(
      [
        db
          .from('users')
          .select(
            'id, name, email, role, account_status, created_at, last_active'
          )
          .order('created_at', { ascending: false })
          .limit(500),
        db.from('students').select('id', { count: 'exact', head: true }),
        db
          .from('teacher_sessions')
          .select('id', { count: 'exact', head: true })
          .is('session_end', null),
        db
          .from('teacher_sessions')
          .select('id', { count: 'exact', head: true })
          .gte('session_start', weekAgo),
        db
          .from('teacher_sessions')
          .select(
            'id, teacher_name, student_name, session_start, session_end, duration_minutes, verification_method'
          )
          .order('session_start', { ascending: false })
          .limit(40),
      ]
    );

    const failed = [users, children, openVisits, weekVisits, recent].find(
      r => r.error
    );
    if (failed?.error) {
      console.error('Admin overview query failed:', failed.error.message);
      return NextResponse.json(
        { error: 'Could not load the overview.' },
        { status: 500 }
      );
    }

    const list = (users.data ?? []) as Array<{
      id: string;
      name: string;
      email: string;
      role: 'parent' | 'teacher' | 'admin';
      account_status: string | null;
      created_at: string | null;
      last_active: string | null;
    }>;
    const byRole = (role: string) => list.filter(u => u.role === role).length;

    return NextResponse.json(
      {
        counts: {
          users: list.length,
          parents: byRole('parent'),
          tutors: byRole('teacher'),
          admins: byRole('admin'),
          children: children.count ?? 0,
          openVisits: openVisits.count ?? 0,
          visitsThisWeek: weekVisits.count ?? 0,
        },
        users: list.map(u => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          status: u.account_status ?? 'active',
          createdAt: u.created_at,
          lastActive: u.last_active,
        })),
        recentVisits: (recent.data ?? []).map(v => ({
          id: v.id,
          tutor: v.teacher_name,
          child: v.student_name,
          startedAt: v.session_start,
          endedAt: v.session_end,
          minutes: v.duration_minutes,
          method: v.verification_method,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error(
      'Admin overview failed:',
      error instanceof Error ? error.message : 'unknown error'
    );
    return NextResponse.json(
      { error: 'Could not load the overview.' },
      { status: 500 }
    );
  }
});
