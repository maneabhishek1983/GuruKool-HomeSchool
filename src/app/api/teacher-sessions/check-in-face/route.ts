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
  type SessionLocation,
} from '@/services/teacher-session-recorder';
import { checkGeofence, MAX_USABLE_ACCURACY_METERS } from '@/lib/geofence';

/** An open session older than this is refused for automatic check-out. */
const STALE_SESSION_MS = 12 * 60 * 60 * 1000;

async function markVerificationUsed(
  db: ReturnType<typeof getSupabaseAdmin>,
  auditId: string,
  sessionId: string
): Promise<void> {
  const { error } = await db
    .from('face_verification_audit')
    .update({ consumed_session_id: sessionId })
    .eq('id', auditId);
  if (error) {
    console.error('Could not link face verification to session:', error);
  }
}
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
  // 'auto' (the default): check in, or check out of this student's open
  // session, decided from the database rather than the screen.
  action: z.enum(['check_in', 'check_out', 'auto']).default('auto'),
  verificationConfidence: z.number().min(0).max(1).optional(),
  subject: z.string().max(100).optional(),
  notes: z.string().max(1000).optional(),
  /** Phone location, if the teacher allowed it. Recorded, never required. */
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracy: z.number().min(0).max(100000).optional(),
    })
    .optional(),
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

      const { studentId, subject, notes, location } = validation.data;
      const requested = validation.data.action;
      action = requested === 'check_out' ? 'check_out' : 'check_in';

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
        .select('id, confidence_score, created_at')
        .eq('teacher_id', teacher.id)
        .eq('student_id', student.id)
        .eq('verification_result', 'success')
        .is('consumed_at', null)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(1);

      const verification = (audits ?? [])[0] as
        | { id: string; confidence_score: number | string | null }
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

      // Each face match records one check-in or check-out. Claim it
      // atomically so a retry or double tap cannot reuse it.
      const { data: claimed } = await db
        .from('face_verification_audit')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', verification.id)
        .is('consumed_at', null)
        .select('id');
      if (!claimed || claimed.length === 0) {
        return respond(
          {
            success: false,
            action,
            message:
              'This face scan has already been used. Please scan the face again.',
          },
          409
        );
      }

      const open = await findOpenSession(
        db,
        teachers.map(t => t.id)
      );

      if (requested === 'auto') {
        action =
          open && open.student_id === student.id ? 'check_out' : 'check_in';
      }

      // A session left open far too long was almost certainly forgotten:
      // closing it now would record hours that were never taught.
      if (
        requested === 'auto' &&
        action === 'check_out' &&
        open &&
        Date.now() - new Date(open.session_start).getTime() > STALE_SESSION_MS
      ) {
        return respond(
          {
            success: false,
            sessionId: open.id,
            action,
            message: `The session with ${student.name} has been open since ${new Date(open.session_start).toLocaleString('en-GB')}. Ask the parent to end it with the right finish time, then check in again.`,
          },
          409
        );
      }

      // Location is supporting evidence only: the face match proves the
      // child is with the teacher. Record how far from home, if known.
      let sessionLocation: SessionLocation | undefined;
      if (location) {
        sessionLocation = {
          latitude: location.latitude,
          longitude: location.longitude,
          accuracy: location.accuracy,
        };
        if (student.home_latitude !== null && student.home_longitude !== null) {
          const fence = checkGeofence(
            location,
            {
              latitude: student.home_latitude,
              longitude: student.home_longitude,
            },
            student.geofence_radius_meters
          );
          sessionLocation.distanceMeters = fence.distanceMeters;
          // Too vague a fix proves nothing about where the teacher is.
          sessionLocation.verified =
            fence.withinGeofence &&
            (location.accuracy ?? Infinity) <= MAX_USABLE_ACCURACY_METERS;
        }
      }

      if (action === 'check_in') {
        if (open) {
          return respond(
            {
              success: false,
              sessionId: open.id,
              action,
              message: `You are still checked in with ${open.student_name ?? 'another student'}. Check out of that session first.`,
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
          location: sessionLocation,
          subject,
          notes,
        });

        await markVerificationUsed(db, verification.id, session.id);

        return respond({
          success: true,
          sessionId: session.id,
          action,
          message: `Checked in with ${student.name}`,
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
        location: sessionLocation,
        notes: notes
          ? `${notes} (check-out verified by face recognition)`
          : 'Check-out verified by face recognition',
      });

      await markVerificationUsed(db, verification.id, closed.id);

      return respond({
        success: true,
        sessionId: closed.id,
        action,
        message: `Checked out. ${closed.duration_minutes ?? 0} minutes recorded.`,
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
