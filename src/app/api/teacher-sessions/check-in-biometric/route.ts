import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { withRateLimit } from '@/lib/api-security';
import { requireTeacher } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { checkGeofence, MAX_USABLE_ACCURACY_METERS } from '@/lib/geofence';
import {
  getStudentRecord,
  getTeacherForStudent,
  getTeacherRecordsForUser,
} from '@/lib/teacher-context';
import {
  BiometricError,
  getRelyingParty,
  verifyAssertion,
} from '@/lib/webauthn-server';
import {
  closeSession,
  findOpenSession,
  openSession,
  SessionConflictError,
} from '@/services/teacher-session-recorder';

const schema = z.object({
  action: z.enum(['check_in', 'check_out']),
  /** Required to check in; on check-out the open session decides. */
  studentId: z.string().uuid().optional(),
  response: z
    .object({
      id: z.string().min(1).max(1024),
      rawId: z.string().min(1).max(1024),
      type: z.literal('public-key'),
      response: z.object({}).passthrough(),
    })
    .passthrough(),
  challengeToken: z.string().min(1).max(4096),
  location: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracy: z.number().min(0).max(100000).optional(),
  }),
  subject: z.string().max(100).optional(),
  notes: z.string().max(1000).optional(),
});

function fail(message: string, status: number, code?: string) {
  return NextResponse.json(
    { success: false, error: message, message, ...(code ? { code } : {}) },
    { status }
  );
}

/**
 * POST /api/teacher-sessions/check-in-biometric
 *
 * Check in or out without the parent's QR code. Two things stand in for it:
 *
 *   1. the teacher's device biometric (fingerprint / Face ID), verified as a
 *      WebAuthn assertion — proves it is the teacher holding the phone; and
 *   2. the phone's location against the home location the parent set for the
 *      student — proves the teacher is at the house.
 *
 * Because location is what proves presence, this method is refused for a
 * student with no home location; the teacher uses the QR code instead.
 *
 * Body: { action, studentId?, response, challengeToken, location, subject?, notes? }
 */
export const POST = withRateLimit({
  keyPrefix: 'api:teacher-sessions:biometric',
  max: 20,
})(
  requireTeacher(async (request: NextRequest, { user, authUser }) => {
    try {
      const body = await request.json().catch(() => null);
      const validation = schema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          {
            success: false,
            error: 'Validation failed',
            details: validation.error.flatten().fieldErrors,
          },
          { status: 400 }
        );
      }
      const { action, location, subject, notes } = validation.data;

      const db = getSupabaseAdmin() as unknown as SupabaseClient;

      const teachers = await getTeacherRecordsForUser(db, authUser);
      if (teachers.length === 0) {
        return fail('Teacher profile not found', 404);
      }

      const open = await findOpenSession(
        db,
        teachers.map(t => t.id)
      );

      if (action === 'check_in' && open) {
        return fail(
          'You already have an active session. Please check out first.',
          409
        );
      }
      if (action === 'check_out' && !open) {
        return fail('No active session found. Please check in first.', 409);
      }

      const studentId =
        action === 'check_out' ? open?.student_id : validation.data.studentId;
      if (!studentId) {
        return fail('Choose a student to check in with.', 400);
      }

      const student = await getStudentRecord(db, studentId);
      if (!student) {
        return fail('Student not found', 404);
      }

      const teacher =
        action === 'check_out'
          ? teachers.find(t => t.id === open?.teacher_id)
          : await getTeacherForStudent(db, teachers, student, user.id);
      if (!teacher) {
        return fail('You are not assigned to this student', 403);
      }

      if (student.home_latitude === null || student.home_longitude === null) {
        return fail(
          'This student has no home location set, so biometric check-in is not available. Scan the parent’s QR code instead.',
          409,
          'HOME_LOCATION_NOT_SET'
        );
      }

      // 1. Who: the device biometric.
      await verifyAssertion(db, user.id, getRelyingParty(request), {
        response: validation.data
          .response as unknown as AuthenticationResponseJSON,
        challengeToken: validation.data.challengeToken,
      });

      // 2. Where: the phone against the student's home.
      const fence = checkGeofence(
        location,
        {
          latitude: student.home_latitude,
          longitude: student.home_longitude,
        },
        student.geofence_radius_meters
      );
      const tooVague =
        location.accuracy !== undefined &&
        location.accuracy > MAX_USABLE_ACCURACY_METERS;

      let allowedByException = false;
      if (!fence.withinGeofence && !tooVague) {
        const nowIso = new Date().toISOString();
        const { data: exceptions } = await db
          .from('geofence_exceptions')
          .select('id')
          .eq('teacher_id', teacher.id)
          .eq('student_id', student.id)
          .eq('status', 'approved')
          .lte('valid_from', nowIso)
          .gte('valid_until', nowIso)
          .limit(1);
        allowedByException = (exceptions ?? []).length > 0;
      }

      const locationOk =
        !tooVague && (fence.withinGeofence || allowedByException);

      const logAttempt = async (
        sessionId: string | null,
        errorMessage: string | null
      ) => {
        // The audit trail must never block the check-in itself.
        const { error } = await db.from('location_verification_log').insert({
          teacher_id: teacher.id,
          student_id: student.id,
          session_id: sessionId,
          latitude: location.latitude,
          longitude: location.longitude,
          accuracy_meters: location.accuracy ?? null,
          distance_meters: fence.distanceMeters,
          within_geofence: fence.withinGeofence,
          geofence_radius_meters: fence.radiusMeters,
          verification_type: action,
          success: errorMessage === null,
          error_message: errorMessage,
        });
        if (error) {
          console.error('Could not write location log:', error.message);
        }
      };

      if (!locationOk) {
        const message = tooVague
          ? 'Your phone could not get an accurate enough location. Move near a window or outside and try again, or scan the QR code.'
          : `You appear to be about ${fence.distanceMeters} m from the student’s home (limit ${fence.radiusMeters} m). Check in when you arrive, or scan the QR code.`;
        await logAttempt(
          null,
          tooVague ? 'accuracy too low' : 'outside geofence'
        );
        return fail(
          message,
          403,
          tooVague ? 'LOCATION_TOO_VAGUE' : 'OUTSIDE_GEOFENCE'
        );
      }

      const sessionLocation = {
        latitude: location.latitude,
        longitude: location.longitude,
        accuracy: location.accuracy,
        distanceMeters: fence.distanceMeters,
        verified: fence.withinGeofence,
      };

      const session =
        action === 'check_in'
          ? await openSession(db, {
              teacherId: teacher.id,
              studentId: student.id,
              parentId: student.parent_id,
              method: 'biometric',
              teacherName: teacher.name,
              studentName: student.name,
              biometricVerified: true,
              location: sessionLocation,
              subject,
              notes,
            })
          : await closeSession(db, open!, {
              location: sessionLocation,
              notes,
            });

      await logAttempt(session.id, null);

      return NextResponse.json({
        success: true,
        action,
        sessionId: session.id,
        session,
        distanceMeters: fence.distanceMeters,
        locationVerified: fence.withinGeofence,
        usedException: allowedByException,
        message:
          action === 'check_in'
            ? `Checked in with ${student.name}`
            : `Checked out. ${session.duration_minutes ?? 0} minutes recorded.`,
      });
    } catch (error) {
      if (error instanceof BiometricError) {
        return fail(error.message, error.status);
      }
      if (error instanceof SessionConflictError) {
        return fail(error.message, 409);
      }
      console.error('Biometric check-in error:', error);
      return fail('The check-in could not be recorded. Please try again.', 500);
    }
  })
);
