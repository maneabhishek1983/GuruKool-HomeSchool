import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireTeacherOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  getAssignedStudents,
  getTeacherRecordsForUser,
} from '@/lib/teacher-context';
import { findOpenSession } from '@/services/teacher-session-recorder';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const EMPTY_STATS = {
  assignedStudents: 0,
  activeSessions: 0,
  totalHoursThisWeek: 0,
  completedSessionsThisWeek: 0,
};

/** Monday 00:00 UTC of the current week. */
function startOfWeekUtc(now: Date): Date {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const daysSinceMonday = (start.getUTCDay() + 6) % 7;
  start.setUTCDate(start.getUTCDate() - daysSinceMonday);
  return start;
}

/**
 * GET /api/teacher/dashboard
 *
 * Everything the teacher home screen needs: assigned students, this week's
 * hours, and the session in progress if there is one. Always describes the
 * signed-in teacher; there is no way to ask for someone else's dashboard.
 */
export const GET = requireTeacherOrAdmin(
  async (_request: NextRequest, { user, authUser }) => {
    try {
      const db = getSupabaseAdmin() as unknown as SupabaseClient;

      const teachers = await getTeacherRecordsForUser(db, authUser);
      if (teachers.length === 0) {
        return NextResponse.json({
          stats: EMPTY_STATS,
          upcomingSession: null,
          activeSession: null,
          students: [],
          subjects: [],
          teacherId: null,
          hasTeacherProfile: false,
        });
      }

      const teacherIds = teachers.map(teacher => teacher.id);
      const assigned = await getAssignedStudents(db, teachers, user.id);

      const { data: qrRows } = await db
        .from('teacher_qr_codes')
        .select('student_id')
        .eq('is_active', true)
        .in('teacher_id', teacherIds);
      const studentsWithQr = new Set(
        (qrRows ?? []).map(row =>
          String((row as { student_id: string }).student_id)
        )
      );

      const { data: weekSessions } = await db
        .from('teacher_sessions')
        .select('duration_minutes, session_end')
        .in('teacher_id', teacherIds)
        .gte('session_start', startOfWeekUtc(new Date()).toISOString());

      const completed = (weekSessions ?? []).filter(
        session => (session as { session_end: string | null }).session_end
      );
      const totalMinutes = completed.reduce(
        (sum, session) =>
          sum +
          Number(
            (session as { duration_minutes: number | null }).duration_minutes ??
              0
          ),
        0
      );

      const open = await findOpenSession(db, teacherIds);
      const openStudent = open
        ? assigned.find(student => student.id === open.student_id)
        : undefined;
      const openStudentName =
        (open?.student_name as string | null | undefined) ??
        openStudent?.name ??
        'Student';

      const { data: rateRows } = await db
        .from('teacher_rates')
        .select('subject')
        .eq('is_active', true)
        .in('teacher_id', teacherIds);
      const subjects = [
        ...new Set(
          (rateRows ?? [])
            .map(row => (row as { subject: string | null }).subject?.trim())
            .filter((subject): subject is string => Boolean(subject))
        ),
      ].sort();

      // The activities each parent chose for lesson notes, so the tutor's
      // sheet can list them (read-only, assigned children only).
      const ACTIVITY_FIELDS = [
        'selectedAcademicActivities',
        'selectedWritingActivities',
        'selectedCommunicationActivities',
        'selectedSocialActivities',
        'selectedMotorActivities',
        'selectedSensoryActivities',
      ];
      const activitiesById = new Map<string, Record<string, string[]>>();
      if (assigned.length > 0) {
        const { data: prefRows } = await db
          .from('students')
          .select('id, learning_preferences')
          .in(
            'id',
            assigned.map(s => s.id)
          );
        for (const row of prefRows ?? []) {
          const prefs = ((row as { learning_preferences?: unknown })
            .learning_preferences ?? {}) as Record<string, unknown>;
          const lists: Record<string, string[]> = {};
          for (const field of ACTIVITY_FIELDS) {
            const value = prefs[field];
            lists[field] = Array.isArray(value)
              ? value.filter((v): v is string => typeof v === 'string')
              : [];
          }
          activitiesById.set(String((row as { id: string }).id), lists);
        }
      }

      const students = assigned.map(student => ({
        id: student.id,
        name: student.name,
        grade: student.grade_level ?? 'N/A',
        country: student.country ?? 'N/A',
        parentId: student.parent_id,
        // Progress comes from data-sheet activity, which is not part of
        // this endpoint.
        progress: 0,
        hasQrCode: studentsWithQr.has(student.id),
        activities: activitiesById.get(student.id) ?? {},
      }));

      return NextResponse.json({
        stats: {
          assignedStudents: students.length,
          activeSessions: open ? 1 : 0,
          totalHoursThisWeek: Math.round((totalMinutes / 60) * 10) / 10,
          completedSessionsThisWeek: completed.length,
        },
        upcomingSession: open
          ? { studentName: openStudentName, time: 'In progress' }
          : null,
        activeSession: open
          ? {
              id: open.id,
              studentId: open.student_id,
              studentName: openStudentName,
              startedAt: open.session_start,
              verificationMethod: open.verification_method ?? 'qr_code',
            }
          : null,
        students,
        subjects,
        teacherId: teachers[0]?.id ?? null,
        hasTeacherProfile: true,
      });
    } catch (error) {
      console.error('Error fetching teacher dashboard:', error);
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
  }
);
