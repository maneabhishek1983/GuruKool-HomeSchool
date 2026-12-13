-- 028: a note the tutor writes about each visit.
--
-- Additive only. `teacher_sessions.notes` stays as it is: it holds system
-- text ("Ended by parent", "check-out verified by face recognition") and is
-- copied to timesheet_entries. The tutor's own words go in `visit_note`, so
-- the monthly report can show them as the tutor wrote them.
--
-- `visit_note_updated_at` is when the note was last saved, so the report can
-- tell a note written at the visit from one added later.
--
-- Down: 028_visit_notes_down.sql

ALTER TABLE public.teacher_sessions
  ADD COLUMN IF NOT EXISTS visit_note text,
  ADD COLUMN IF NOT EXISTS visit_note_updated_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'teacher_sessions_visit_note_length'
  ) THEN
    ALTER TABLE public.teacher_sessions
      ADD CONSTRAINT teacher_sessions_visit_note_length
      CHECK (visit_note IS NULL OR char_length(visit_note) <= 1000);
  END IF;
END $$;

COMMENT ON COLUMN public.teacher_sessions.visit_note IS
  'The tutor''s own note about this visit (max 1000 characters). Written through the app only.';
COMMENT ON COLUMN public.teacher_sessions.visit_note_updated_at IS
  'When visit_note was last saved.';
