import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { withRateLimit } from '@/lib/api-security';
import { requireAuth } from '@/lib/auth-middleware';
import { getTeacherRecordsForUser } from '@/lib/teacher-context';
import { isForgottenVisit } from '@/lib/visits/forgotten';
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

/**
 * Written to the session's notes. The monthly report reads these to show
 * who entered the end time (see lib/evidence/report.ts endedByFromNotes).
 */
const END_NOTE = {
  admin: 'Ended by an administrator (teacher did not check out).',
  parent: 'Ended by parent (teacher did not check out).',
  tutor: 'Ended later by tutor (did not check out).',
} as const;

const endSessionSchema = z.object({
  endedAt: z.string().datetime({ offset: true }),
});

/**
 * PATCH /api/teacher-sessions/{id}
 *
 * Ends a session the teacher forgot to check out of, giving the time the
 * teacher actually left. Allowed for the parent the session belongs to, an
 * admin, or the tutor who ran it once it has been open six hours (before
 * that the tutor checks out normally). The session is marked so the
 * timesheet and the monthly report show who entered the end time.
 *
 * Body: { endedAt: ISO timestamp } — after the check-in, not in the future,
 * and no more than 24 hours after it.
 */
export const PATCH = withRateLimit({
  keyPrefix: 'api:teacher-sessions:end',
  max: 20,
})(
  requireAuth(async (request: NextRequest, { user, authUser }) => {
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

      let endedBy: 'parent' | 'admin' | 'tutor' | null = null;
      if (session) {
        if (user.role === 'admin') {
          endedBy = 'admin';
        } else if (user.role === 'parent' && session.parent_id === user.id) {
          endedBy = 'parent';
        } else if (user.role === 'teacher') {
          const mine = await getTeacherRecordsForUser(db, authUser);
          if (mine.some(t => t.id === session.teacher_id)) {
            endedBy = 'tutor';
          }
        }
      }

      // Same answer for "does not exist" and "not yours".
      if (!session || !endedBy) {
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

      if (
        endedBy === 'tutor' &&
        !isForgottenVisit({ check_in_time: session.session_start })
      ) {
        return NextResponse.json(
          {
            error: 'Still in progress',
            message: 'Check out of this visit in the usual way.',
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
        notes: END_NOTE[endedBy],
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
