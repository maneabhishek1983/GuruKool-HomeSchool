import type { SupabaseClient } from '@supabase/supabase-js';
import {
  endedByFromNotes,
  type NotesInput,
  type VisitInput,
} from '@/lib/evidence/report';

/**
 * One child's visits and lesson notes between two dates, in the shape the
 * monthly report and the term summary both use. `to` and `toDate` are
 * exclusive.
 */
export async function loadVisitsAndNotes(
  db: SupabaseClient,
  studentId: string,
  range: { from: Date; to: Date; fromDate: string; toDate: string }
): Promise<{ visits: VisitInput[]; notes: NotesInput[] }> {
  const { data: sessionRows, error: sessionError } = await db
    .from('teacher_sessions')
    // '*' so this still works before migration 028 adds visit_note.
    .select('*')
    .eq('student_id', studentId)
    .gte('session_start', range.from.toISOString())
    .lt('session_start', range.to.toISOString())
    .order('session_start', { ascending: true })
    .limit(2000);
  if (sessionError) {
    throw new Error(`Could not load the visits: ${sessionError.message}`);
  }
  const sessions = (sessionRows ?? []) as Array<{
    id: string;
    teacher_id: string | null;
    session_start: string;
    session_end: string | null;
    duration_minutes: number | null;
    verification_method: string | null;
    visit_note?: string | null;
    visit_note_updated_at?: string | null;
    notes?: string | null;
  }>;

  const teacherIds = [
    ...new Set(sessions.map(s => s.teacher_id).filter(Boolean)),
  ] as string[];
  const sessionIds = sessions.map(s => s.id);

  const [teachersRes, visitsRes, sheetsRes] = await Promise.all([
    teacherIds.length
      ? db.from('teachers').select('id, name').in('id', teacherIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    sessionIds.length
      ? db
          .from('handshake_visits')
          .select(
            'session_id, client_response, client_question, mid_check_status'
          )
          .in('session_id', sessionIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    db
      .from('data_sheets')
      .select('date, title, activities, notes')
      .eq('student_id', studentId)
      .gte('date', range.fromDate)
      .lt('date', range.toDate),
  ]);

  const tutorName = new Map(
    ((teachersRes.data ?? []) as Array<{ id: string; name: string }>).map(t => [
      t.id,
      t.name,
    ])
  );
  const handshake = new Map(
    ((visitsRes.data ?? []) as Array<Record<string, unknown>>).map(v => [
      String(v.session_id),
      v,
    ])
  );

  const visits: VisitInput[] = sessions.map(s => {
    const h = handshake.get(s.id);
    return {
      id: s.id,
      tutor: (s.teacher_id && tutorName.get(s.teacher_id)) || 'Tutor',
      startedAt: s.session_start,
      endedAt: s.session_end,
      minutes: s.duration_minutes,
      method: s.verification_method ?? '',
      parentResponse:
        (h?.client_response as VisitInput['parentResponse']) ?? null,
      parentQuestion: (h?.client_question as string | null) ?? null,
      midCheck: (h?.mid_check_status as VisitInput['midCheck']) ?? null,
      visitNote: s.visit_note ?? null,
      visitNoteUpdatedAt: s.visit_note_updated_at ?? null,
      endTimeEnteredBy: endedByFromNotes(s.notes),
    };
  });

  const notes: NotesInput[] = (
    (sheetsRes.data ?? []) as Array<{
      date: string;
      title: string | null;
      activities: unknown;
      notes: string | null;
    }>
  ).map(s => ({
    date: String(s.date).slice(0, 10),
    title: s.title,
    notes: s.notes,
    activities: Array.isArray(s.activities)
      ? (s.activities as Array<Record<string, unknown>>)
          .filter(a => a && a.completed !== false)
          .map(a => String(a.activityName ?? a.name ?? ''))
          .filter(Boolean)
      : [],
  }));

  return { visits, notes };
}
