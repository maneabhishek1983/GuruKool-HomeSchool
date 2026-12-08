import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRedisRateLimit } from '@/lib/rate-limit-redis';
import { requireTeacherOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  getAssignedStudents,
  getTeacherRecordsForUser,
} from '@/lib/teacher-context';
import { findOpenSession } from '@/services/teacher-session-recorder';
import type { AssignedStudentWithFaceStatus } from '@/types';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

/**
 * GET /api/teacher/assigned-students
 * Students assigned to the signed-in teacher, with face-enrolment status.
 *
 * SECURITY NOTE:
 * - This endpoint does NOT return face descriptors
 * - Only returns a boolean indicating whether a face is enrolled
 * - Face descriptors are only read server-side during verification
 *
 * Auth: teacher (or admin). Rate limit: 60 requests per minute.
 */
export const GET = withRedisRateLimit({
  keyPrefix: 'api:teacher:students',
  max: 60,
  windowMs: 60 * 1000,
})(
  requireTeacherOrAdmin(async (_request, { user, authUser }) => {
    try {
      const db = getSupabaseAdmin() as unknown as SupabaseClient;

      const teachers = await getTeacherRecordsForUser(db, authUser);
      if (teachers.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: 'Teacher profile not found',
            code: 'TEACHER_NOT_FOUND',
          },
          { status: 404 }
        );
      }

      const students = await getAssignedStudents(db, teachers, user.id);
      const studentIds = students.map(student => student.id);

      const enrolled = new Set<string>();
      if (studentIds.length > 0) {
        const { data: faceRecords } = await db
          .from('student_face_records')
          .select('student_id')
          .in('student_id', studentIds)
          .eq('is_active', true);
        for (const record of faceRecords ?? []) {
          enrolled.add(String((record as { student_id: string }).student_id));
        }
      }

      const open = await findOpenSession(
        db,
        teachers.map(teacher => teacher.id)
      );

      const studentsWithStatus: AssignedStudentWithFaceStatus[] = students.map(
        student => {
          const isActive = open?.student_id === student.id;
          return {
            id: student.id,
            name: student.name,
            grade: student.grade_level ?? '',
            hasFaceEnrolled: enrolled.has(student.id),
            hasActiveSession: isActive,
            lastCheckIn: isActive ? open?.session_start : undefined,
          };
        }
      );

      return NextResponse.json({
        success: true,
        data: {
          students: studentsWithStatus,
          totalCount: studentsWithStatus.length,
          withFaceEnrollment: studentsWithStatus.filter(s => s.hasFaceEnrolled)
            .length,
          withActiveSessions: studentsWithStatus.filter(s => s.hasActiveSession)
            .length,
        },
      });
    } catch (error) {
      console.error('Error fetching assigned students:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Internal server error',
          code: 'INTERNAL_ERROR',
        },
        { status: 500 }
      );
    }
  })
);
