-- 026: face recognition – re-enrolment, consent record, single-use matches.

-- 1. Only the active template has to be unique per student. The old
--    UNIQUE (student_id, is_active) also capped inactive rows at one.
ALTER TABLE student_face_records
  DROP CONSTRAINT IF EXISTS unique_active_face_per_student;
DROP INDEX IF EXISTS unique_active_face_per_student;
CREATE UNIQUE INDEX IF NOT EXISTS student_face_records_one_active
  ON student_face_records (student_id)
  WHERE is_active;

-- A partial unique index is checked straight away, so the old template must
-- be deactivated BEFORE the new row goes in (it was AFTER INSERT and relied
-- on the old constraint being deferred).
DROP TRIGGER IF EXISTS trigger_deactivate_old_face_records ON student_face_records;
CREATE TRIGGER trigger_deactivate_old_face_records
  BEFORE INSERT ON student_face_records
  FOR EACH ROW EXECUTE FUNCTION deactivate_old_face_records();

-- 2. Consent given and withdrawn, kept after the template itself is erased.
CREATE TABLE IF NOT EXISTS face_consent_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  actor_role text NOT NULL,
  event text NOT NULL CHECK (event IN ('given', 'withdrawn')),
  consent_version text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE face_consent_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS face_consent_log_parent_read ON face_consent_log;
CREATE POLICY face_consent_log_parent_read ON face_consent_log
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM students s
      WHERE s.id = face_consent_log.student_id AND s.parent_id = auth.uid()
    )
  );

-- 3. A successful face match can record one check-in or check-out only.
ALTER TABLE face_verification_audit
  ADD COLUMN IF NOT EXISTS consumed_at timestamptz,
  ADD COLUMN IF NOT EXISTS consumed_session_id uuid;
