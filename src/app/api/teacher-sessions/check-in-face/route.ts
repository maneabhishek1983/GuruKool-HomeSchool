import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRedisRateLimit } from '@/lib/rate-limit-redis';
import { requireTeacherOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  getStudentRecord,
  getTeacherForStudent,
  getTeacherRecordsForUser,
} from '@/lib/teacher-context';
import {
  closeSession,
  findOpenSession,
  openSession,
  SessionConflictError,
} from '@/services/teacher-session-recorder';
import type { FaceCheckInResponse } from '@/types';

/** How long a successful face verification stays valid for a check-in. */
const VERIFICATION_WINDOW_MS = 3 * 60 * 1000;

/**
 * Face Check-In Request Schema
 *
 * `verificationConfidence` is accepted for older clients but ignored: the
 * confidence recorded on the session is the one the server calculated in
 * /verify-face, read back from the audit log.
 */
const checkInFaceSchema = z.object({
  studentId: z.string().uuid('Invalid student ID'),
  action: z.enum(['check_in', 'check_out']),
  verificationConfidence: z.number().min(0).max(1).optional(),
  subject: z.string().max(100).optional(),
  notes: z.string().max(1000).optional(),
});

function respond(
  body: Omit<FaceCheckInResponse, 'timestamp'> & { timestamp?: string },
  status = 200
) {
  return NextResponse.json(
    { timestamp: new Date().toISOString(), ...body } as FaceCheckInResponse,
    { status }
  );
}

/**
 * POST /api/teacher-sessions/check-in-face
 *
 * Record a check-in or check-out after the student's face has been verified.
 *
 * The route does not take the client's word that verification happened. It
 * requires a `success` entry in `face_verification_audit` for this teacher
 * and student from the last few minutes — written only by /verify-face,
 * which does the matching server-side.
 *
 * Auth: teacher (or admin). Rate limit: 30 requests per minute.
 */
export const POST = withRedisRateLimit({
  keyPrefix: 'api:face:checkin',
  max: 30,
  windowMs: 60 * 1000,
})(
  requireTeacherOrAdmin(async (request: NextRequest, { user, authUser }) => {
    let action: 'check_in' | 'check_out' = 'check_in';
    try {
      const body = await request.json().catch(() => null);
      const validation = checkInFaceSchema.safeParse(body);
      if (!validation.success) {
        return respond(
          { success: false, action, message: 'Validation failed' },
          400
        );
      }

      const { studentId, subject, notes } = validation.data;
      action = validation.data.action;

      const db = getSupabaseAdmin() as unknown as SupabaseClient;

      const teachers = await getTeacherRecordsForUser(db, authUser);
      if (teachers.length === 0) {
        return respond(
          { success: false, action, message: 'Teacher profile not found' },
          404
        );
      }

      const student = await getStudentRecord(db, studentId);
      if (!student) {
        return respond(
          { success: false, action, message: 'Student not found' },
          404
        );
      }

      const teacher = await getTeacherForStudent(
        db,
        teachers,
        student,
        user.id
      );
      if (!teacher) {
        return respond(
          {
            success: false,
            action,
            message: 'You are not assigned to this student',
          },
          403
        );
      }

      // Proof that the server verified this student's face just now.
      const since = new Date(Date.now() - VERIFICATION_WINDOW_MS).toISOString();
      const { data: audits } = await db
        .from('face_verification_audit')
        .select('confidence_score, created_at')
        .eq('teacher_id', teacher.id)
        .eq('student_id', student.id)
        .eq('verification_result', 'success')
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(1);

      const verification = (audits ?? [])[0] as
        | { confidence_score: number | string | null }
        | undefined;
      if (!verification) {
        return respond(
          {
            success: false,
            action,
            message:
              'Face verification has expired or was not completed. Please scan the face again.',
          },
          403
        );
      }
      const confidence = Number(verification.confidence_score ?? 0);

      const open = await findOpenSession(
        db,
        teachers.map(t => t.id)
      );

      if (action === 'check_in') {
        if (open) {
          return respond(
            {
              success: false,
              sessionId: open.id,
              action,
              message:
                'You already have an active session. Please check out first.',
            },
            409
          );
        }

        const session = await openSession(db, {
          teacherId: teacher.id,
          studentId: student.id,
          parentId: student.parent_id,
          method: 'face_recognition',
          teacherName: teacher.name,
          studentName: student.name,
          confidence,
          biometricVerified: true,
          subject,
          notes,
        });

        return respond({
          success: true,
          sessionId: session.id,
          action,
          message: 'Check-in successful via face recognition',
        });
      }

      if (!open || open.student_id !== student.id) {
        return respond(
          {
            success: false,
            action,
            message: 'No active session found for this student',
          },
          404
        );
      }

      const closed = await closeSession(db, open, {
        notes: notes
          ? `${notes} (check-out verified by face recognition)`
          : 'Check-out verified by face recognition',
      });

      return respond({
        success: true,
        sessionId: closed.id,
        action,
        message: 'Check-out successful via face recognition',
      });
    } catch (error) {
      if (error instanceof SessionConflictError) {
        return respond({ success: false, action, message: error.message }, 409);
      }
      console.error('Error in face check-in:', error);
      return respond(
        { success: false, action, message: 'Internal server error' },
        500
      );
    }
  })
);
