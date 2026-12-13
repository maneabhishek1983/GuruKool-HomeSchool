import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isForgottenVisit } from '@/lib/visits/forgotten';
import { withRateLimit } from '@/lib/api-security';
import { requireTeacherOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { getTeacherRecordsForUser } from '@/lib/teacher-context';
import {
  closeSession,
  findOpenSession,
  openSession,
  SessionConflictError,
} from '@/services/teacher-session-recorder';

// Validation schema for QR code scanning
const scanQRSchema = z.object({
  qrData: z.string().min(3, 'QR code data is required').max(4000),
  // 'auto' (the default): check in, or check out of the session that is
  // open with this family. The server decides from its own records, so a
  // screen showing out-of-date state cannot pick the wrong action.
  sessionType: z
    .enum(['sign_in', 'sign_out', 'auto'], {
      errorMap: () => ({
        message: 'Session type must be sign_in, sign_out or auto',
      }),
    })
    .default('auto'),
  location: z
    .object({
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      accuracy: z.number().min(0).optional(),
      address: z.string().max(500).optional(),
    })
    .optional(),
  subject: z.string().max(100).optional(),
  notes: z.string().max(1000).optional(),
});

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface QRCodeRow {
  id: string;
  teacher_id: string;
  student_id: string;
  parent_id: string;
  usage_count: number | null;
}

/**
 * Find the QR code record a scanned value refers to.
 * Supports the current `GK:{id}` format and the older JSON payload.
 */
async function lookUpQRCode(
  db: SupabaseClient,
  qrData: string
): Promise<QRCodeRow | null> {
  const columns = 'id, teacher_id, student_id, parent_id, usage_count';
  const trimmed = qrData.trim();

  if (trimmed.startsWith('GK:')) {
    const id = trimmed.slice(3).trim();
    if (!UUID_PATTERN.test(id)) {
      return null;
    }
    const { data } = await db
      .from('teacher_qr_codes')
      .select(columns)
      .eq('id', id)
      .eq('is_active', true)
      .maybeSingle();
    return (data as QRCodeRow | null) ?? null;
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }
  const { type, teacherId, studentId, parentId } = parsed;
  if (
    type !== 'teacher_auth' ||
    typeof teacherId !== 'string' ||
    typeof studentId !== 'string' ||
    typeof parentId !== 'string' ||
    !UUID_PATTERN.test(teacherId) ||
    !UUID_PATTERN.test(studentId) ||
    !UUID_PATTERN.test(parentId)
  ) {
    return null;
  }
  const { data } = await db
    .from('teacher_qr_codes')
    .select(columns)
    .eq('teacher_id', teacherId)
    .eq('student_id', studentId)
    .eq('parent_id', parentId)
    .eq('is_active', true)
    .maybeSingle();
  return (data as QRCodeRow | null) ?? null;
}

/**
 * POST /api/teacher-sessions/scan
 *
 * The signed-in teacher scans the QR code a parent shows them to check in or
 * check out. The code must belong to that teacher: a code alone is not
 * enough, so a photographed or forwarded code cannot be used by someone else.
 *
 * Request body:
 *   { qrData, sessionType: 'sign_in' | 'sign_out', location?, subject?, notes? }
 *
 * Responses: 200 { success, session, message } · 400 invalid body or code ·
 * 401 not signed in · 403 code belongs to another teacher · 409 already
 * checked in / nothing to check out · 500 server error
 */
export const POST = withRateLimit({
  keyPrefix: 'api:teacher-sessions:scan',
  max: 20, // 20 scans per minute
})(
  requireTeacherOrAdmin(async (request: NextRequest, { authUser }) => {
    try {
      const body = await request.json().catch(() => null);
      const validation = scanQRSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          {
            error: 'Validation failed',
            message: 'The request was not valid.',
            details: validation.error.flatten().fieldErrors,
          },
          { status: 400 }
        );
      }

      const { qrData, location, subject, notes } = validation.data;
      let sessionType = validation.data.sessionType;
      const db = getSupabaseAdmin() as unknown as SupabaseClient;

      const qrCode = await lookUpQRCode(db, qrData);
      if (!qrCode) {
        return NextResponse.json(
          {
            error: 'Invalid QR code',
            message:
              'This QR code is not recognised or is no longer active. Ask the parent to show the current code.',
          },
          { status: 400 }
        );
      }

      const teachers = await getTeacherRecordsForUser(db, authUser);
      const teacher = teachers.find(t => t.id === qrCode.teacher_id);
      if (!teacher) {
        return NextResponse.json(
          {
            error: 'Forbidden',
            message: 'This QR code was issued for a different teacher.',
          },
          { status: 403 }
        );
      }

      const { data: student } = await db
        .from('students')
        .select('name')
        .eq('id', qrCode.student_id)
        .maybeSingle();

      const open = await findOpenSession(
        db,
        teachers.map(t => t.id)
      );

      if (sessionType === 'auto') {
        sessionType = open ? 'sign_out' : 'sign_in';
      }

      let session;
      if (sessionType === 'sign_in') {
        if (open) {
          return NextResponse.json(
            {
              error: 'Already checked in',
              message:
                'You already have an active session. Please check out first.',
              session: open,
            },
            { status: 409 }
          );
        }
        session = await openSession(db, {
          teacherId: teacher.id,
          studentId: qrCode.student_id,
          parentId: qrCode.parent_id,
          method: 'qr_code',
          teacherName: teacher.name,
          studentName: (student as { name?: string } | null)?.name,
          qrCodeId: qrCode.id,
          subject,
          location,
          notes,
        });
      } else {
        if (!open) {
          return NextResponse.json(
            {
              error: 'Not checked in',
              message: 'No active session found. Please check in first.',
            },
            { status: 409 }
          );
        }
        if (open.parent_id !== qrCode.parent_id) {
          return NextResponse.json(
            {
              error: 'Wrong QR code',
              message:
                'Your active session is with a different family. Scan their QR code to check out.',
            },
            { status: 409 }
          );
        }
        // A visit open for six hours or more was not checked out of at the
        // time. Scanning now would record every hour since, so the tutor
        // enters when they left instead.
        if (isForgottenVisit({ check_in_time: open.session_start })) {
          return NextResponse.json(
            {
              error: 'Visit never ended',
              message:
                'This visit started more than six hours ago and was never ended. Enter the time you left on your home screen instead of scanning now.',
            },
            { status: 409 }
          );
        }
        session = await closeSession(db, open, { location, notes });
      }

      // Usage statistics are informational; never fail the scan over them.
      await db
        .from('teacher_qr_codes')
        .update({
          last_used: new Date().toISOString(),
          usage_count: (qrCode.usage_count ?? 0) + 1,
        })
        .eq('id', qrCode.id);

      return NextResponse.json(
        {
          success: true,
          session,
          action: sessionType === 'sign_in' ? 'check_in' : 'check_out',
          message:
            sessionType === 'sign_in'
              ? 'Checked in'
              : `Checked out. ${session.duration_minutes ?? 0} minutes recorded.`,
        },
        { status: 200 }
      );
    } catch (error) {
      if (error instanceof SessionConflictError) {
        return NextResponse.json(
          { error: 'Session conflict', message: error.message },
          { status: 409 }
        );
      }
      console.error('Error scanning QR code:', error);
      return NextResponse.json(
        {
          error: 'QR scan failed',
          message: 'The check-in could not be recorded. Please try again.',
        },
        { status: 500 }
      );
    }
  })
);
