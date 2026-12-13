import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireTeacher } from '@/lib/auth-middleware';
import { withRateLimit } from '@/lib/api-security';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { getTeacherRecordsForUser } from '@/lib/teacher-context';
import {
  VISIT_NOTE_MAX,
  VisitNoteError,
  saveVisitNote,
} from '@/services/teacher-session-recorder';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

const bodySchema = z.object({
  note: z.string().max(VISIT_NOTE_MAX * 2),
});

function sessionIdFrom(request: NextRequest): string {
  const parts = new URL(request.url).pathname.split('/');
  return decodeURIComponent(parts[parts.length - 2] ?? '');
}

/**
 * PUT /api/teacher-sessions/:id/note   { note }
 *
 * The tutor's own note on a visit they ran, up to 48 hours after it ended.
 * An empty note clears it.
 */
export const PUT = withRateLimit({
  keyPrefix: 'api:teacher-sessions:note',
  max: 30,
})(
  requireTeacher(async (request: NextRequest, { authUser }) => {
    const sessionId = sessionIdFrom(request);
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
      return NextResponse.json({ error: 'Visit not found.' }, { status: 404 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Send the note as JSON.' },
        { status: 400 }
      );
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: `A note can be up to ${VISIT_NOTE_MAX} characters.` },
        { status: 400 }
      );
    }

    try {
      const db = getSupabaseAdmin() as unknown as SupabaseClient;
      const teachers = await getTeacherRecordsForUser(db, authUser);
      const row = await saveVisitNote(db, {
        sessionId,
        teacherIds: teachers.map(t => t.id),
        note: parsed.data.note,
      });
      return NextResponse.json({
        success: true,
        note: (row.visit_note as string | null) ?? null,
        noteUpdatedAt: (row.visit_note_updated_at as string | null) ?? null,
      });
    } catch (error) {
      if (error instanceof VisitNoteError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status }
        );
      }
      console.error('Error saving visit note:', error);
      return NextResponse.json(
        { error: 'Could not save the note. Try again.' },
        { status: 500 }
      );
    }
  })
);
