-- Reverses 028_visit_notes.sql. Deletes every tutor visit note.
ALTER TABLE public.teacher_sessions
  DROP CONSTRAINT IF EXISTS teacher_sessions_visit_note_length,
  DROP COLUMN IF EXISTS visit_note_updated_at,
  DROP COLUMN IF EXISTS visit_note;
