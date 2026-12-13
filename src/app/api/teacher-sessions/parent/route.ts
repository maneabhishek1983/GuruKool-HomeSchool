import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireParentOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { loadTimesheet } from '@/lib/timesheet-data';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

/**
 * GET /api/teacher-sessions/parent
 *
 * Every session worked for the signed-in parent's children, newest first,
 * in the timesheet-entry shape the parent dashboard renders. A `parentId`
 * query parameter is accepted for older callers; only an admin may ask for
 * another parent's sessions.
 */
export const GET = requireParentOrAdmin(
  async (request: NextRequest, { user }) => {
    try {
      const requestedParentId =
        new URL(request.url).searchParams.get('parentId') ?? user.id;

      if (requestedParentId !== user.id && user.role !== 'admin') {
        return NextResponse.json(
          { error: 'Forbidden: can only access your own sessions' },
          { status: 403 }
        );
      }

      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const { entries } = await loadTimesheet(
        db,
        { parentId: requestedParentId },
        { from: new Date('2000-01-01T00:00:00Z'), to: new Date() }
      );

      const sessions = entries.map(entry => ({
        id: entry.id,
        teacher_id: entry.teacherId,
        teacher_name: entry.teacherName,
        student_id: entry.studentId,
        student_name: entry.studentName,
        parent_id: entry.parentId,
        check_in_time: entry.checkInTime,
        check_out_time: entry.checkOutTime,
        duration_minutes: entry.durationMinutes,
        status: entry.status,
        subject: entry.subject,
        verification_method: entry.verificationMethod,
        location_verified: entry.locationVerified,
        notes: entry.notes,
        visit_note: entry.visitNote,
        rate: entry.rate,
        currency: entry.currency,
        amount: entry.amount,
        qr_code_id: '',
        location: {},
        created_at: entry.checkInTime,
        updated_at: entry.checkOutTime ?? entry.checkInTime,
      }));

      return NextResponse.json({ sessions });
    } catch (error) {
      console.error('Error fetching parent sessions:', error);
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
  }
);
