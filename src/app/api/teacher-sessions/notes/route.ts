import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireTeacher } from '@/lib/auth-middleware';
import { getSupabaseAdmin } from '@/lib/supabase-server';
import { getTeacherRecordsForUser } from '@/lib/teacher-context';
import {
  VISIT_NOTE_MAX,
  VISIT_NOTE_WINDOW_HOURS,
  recentFinishedVisits,
} from '@/services/teacher-session-recorder';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

/**
 * GET /api/teacher-sessions/notes
 *
 * The signed-in tutor's visits that ended in the last 48 hours, with any
 * note already written, so the tutor home can ask for a note.
 */
export const GET = requireTeacher(async (_request, { authUser }) => {
  try {
    const db = getSupabaseAdmin() as unknown as SupabaseClient;
    const teachers = await getTeacherRecordsForUser(db, authUser);
    const rows = await recentFinishedVisits(
      db,
      teachers.map(t => t.id)
    );
    // Until migration 028 runs, rows have no visit_note column; show nothing
    // rather than a note box that cannot save.
    const available = rows.length === 0 || 'visit_note' in (rows[0] ?? {});
    if (!available) {
      return NextResponse.json({
        maxLength: VISIT_NOTE_MAX,
        windowHours: VISIT_NOTE_WINDOW_HOURS,
        visits: [],
      });
    }
    return NextResponse.json({
      maxLength: VISIT_NOTE_MAX,
      windowHours: VISIT_NOTE_WINDOW_HOURS,
      visits: rows.map(r => ({
        id: r.id,
        studentName: (r.student_name as string | null) ?? null,
        startedAt: r.session_start,
        endedAt: r.session_end,
        minutes: r.duration_minutes,
        note: (r.visit_note as string | null | undefined) ?? null,
        noteUpdatedAt:
          (r.visit_note_updated_at as string | null | undefined) ?? null,
      })),
    });
  } catch (error) {
    console.error('Error loading recent visits for notes:', error);
    return NextResponse.json(
      { error: 'Could not load your recent visits.' },
      { status: 500 }
    );
  }
});
