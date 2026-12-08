import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRateLimit } from '@/lib/api-security';
import { requireParentOrAdmin } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import {
  closeSession,
  SessionConflictError,
  type TeacherSessionRow,
} from '@/services/teacher-session-recorder';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Longest session a parent can record when closing one by hand. */
const MAX_SESSION_MS = 24 * 60 * 60 * 1000;

const endSessionSchema = z.object({
  endedAt: z.string().datetime({ offset: true }),
});

/**
 * PATCH /api/teacher-sessions/{id}
 *
 * A parent ends a session the teacher forgot to check out of, giving the
 * time the teacher actually left. Only the parent the session belongs to
 * (or an admin) may do this, and the session is marked so the timesheet
 * shows it was closed by the parent rather than by a scan.
 *
 * Body: { endedAt: ISO timestamp } — after the check-in, not in the future,
 * and no more than 24 hours after it.
 */
export const PATCH = withRateLimit({
  keyPrefix: 'api:teacher-sessions:end',
  max: 20,
})(
  requireParentOrAdmin(async (request: NextRequest, { user }) => {
    try {
      const sessionId = new URL(request.url).pathname.split('/').pop() ?? '';
      if (!UUID_PATTERN.test(sessionId)) {
        return NextResponse.json(
          { error: 'Invalid session id' },
          { status: 400 }
        );
      }

      const body = await request.json().catch(() => null);
      const validation = endSessionSchema.safeParse(body);
      if (!validation.success) {
        return NextResponse.json(
          {
            error: 'Validation failed',
            details: validation.error.flatten().fieldErrors,
          },
          { status: 400 }
        );
      }

      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const { data } = await db
        .from('teacher_sessions')
        .select('*')
        .eq('id', sessionId)
        .maybeSingle();
      const session = data as TeacherSessionRow | null;

      // Same answer for "does not exist" and "not yours".
      if (
        !session ||
        (session.parent_id !== user.id && user.role !== 'admin')
      ) {
        return NextResponse.json(
          { error: 'Session not found' },
          { status: 404 }
        );
      }

      if (session.session_end) {
        return NextResponse.json(
          {
            error: 'Already ended',
            message: 'This session has already been ended.',
          },
          { status: 409 }
        );
      }

      const endedAt = new Date(validation.data.endedAt);
      const startedAt = new Date(session.session_start);
      // Allow a minute of clock difference between browser and server.
      if (endedAt.getTime() > Date.now() + 60 * 1000) {
        return NextResponse.json(
          {
            error: 'Validation failed',
            message: 'The end time cannot be in the future.',
          },
          { status: 400 }
        );
      }
      if (endedAt.getTime() <= startedAt.getTime()) {
        return NextResponse.json(
          {
            error: 'Validation failed',
            message: 'The end time must be after the check-in time.',
          },
          { status: 400 }
        );
      }

      if (endedAt.getTime() - startedAt.getTime() > MAX_SESSION_MS) {
        return NextResponse.json(
          {
            error: 'Validation failed',
            message:
              'A session cannot be longer than 24 hours. Enter the time the teacher actually left.',
          },
          { status: 400 }
        );
      }

      const closed = await closeSession(db, session, {
        endedAt,
        notes:
          user.role === 'admin'
            ? 'Ended by an administrator (teacher did not check out).'
            : 'Ended by parent (teacher did not check out).',
      });

      return NextResponse.json({ success: true, session: closed });
    } catch (error) {
      if (error instanceof SessionConflictError) {
        return NextResponse.json(
          { error: 'Already ended', message: error.message },
          { status: 409 }
        );
      }
      console.error('Error ending session:', error);
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
  })
);
