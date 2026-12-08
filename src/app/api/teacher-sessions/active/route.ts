import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireTeacherOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { getTeacherRecordsForUser } from '@/lib/teacher-context';
import {
  findOpenSession,
  toTimesheetEntry,
} from '@/services/teacher-session-recorder';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

/**
 * GET /api/teacher-sessions/active
 *
 * The signed-in teacher's open session, or `{ activeSession: null }`.
 * A `userId` query parameter is accepted for older callers but must match
 * the signed-in user.
 */
export const GET = requireTeacherOrAdmin(
  async (request: NextRequest, { user, authUser }) => {
    try {
      const requestedUserId = new URL(request.url).searchParams.get('userId');
      if (requestedUserId && requestedUserId !== user.id) {
        return NextResponse.json(
          { error: 'Forbidden: can only access your own sessions' },
          { status: 403 }
        );
      }

      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const teachers = await getTeacherRecordsForUser(db, authUser);
      const open = await findOpenSession(
        db,
        teachers.map(teacher => teacher.id)
      );

      if (!open) {
        return NextResponse.json({ activeSession: null });
      }

      let studentName = (open.student_name as string | null) ?? null;
      if (!studentName) {
        const { data: student } = await db
          .from('students')
          .select('name')
          .eq('id', open.student_id)
          .maybeSingle();
        studentName = (student as { name?: string } | null)?.name ?? null;
      }

      return NextResponse.json({
        activeSession: {
          ...toTimesheetEntry(open),
          student_name: studentName,
          session_start: open.session_start,
        },
      });
    } catch (error) {
      console.error('Error in active session check:', error);
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
  }
);
