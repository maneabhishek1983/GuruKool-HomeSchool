-- 024_session_recording_consistency.sql
--
-- Makes every check-in and check-out land in the time record, whichever way
-- the teacher was verified (QR code, face recognition or device biometrics).
--
-- Before this migration:
--   * the three check-in routes wrote different column sets to
--     teacher_sessions, so "is this session open?" depended on which route
--     created it;
--   * the trigger that copies sessions into timesheet_entries skipped any
--     session without a QR code, so face and biometric sessions never reached
--     the timesheet;
--   * nothing stopped two open sessions for the same teacher;
--   * teacher_biometric_credentials referenced teachers(id) while every
--     route stores the signed-in user's id, so no credential could be saved.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. One consistent shape for a session row
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalise_teacher_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Start: accept either column, keep both in step. session_start has a
  -- default of now(), so on insert an explicit check_in_time wins; on update
  -- whichever column the caller changed wins.
  IF TG_OP = 'INSERT' THEN
    NEW.session_start := COALESCE(NEW.check_in_time, NEW.session_start, now());
  ELSIF NEW.check_in_time IS DISTINCT FROM OLD.check_in_time
        AND NEW.session_start IS NOT DISTINCT FROM OLD.session_start THEN
    NEW.session_start := COALESCE(NEW.check_in_time, NEW.session_start);
  END IF;
  NEW.session_start := COALESCE(NEW.session_start, now());
  NEW.check_in_time := NEW.session_start;

  -- End: accept either column, same rule.
  IF TG_OP = 'INSERT' THEN
    NEW.session_end := COALESCE(NEW.session_end, NEW.check_out_time);
  ELSIF NEW.check_out_time IS DISTINCT FROM OLD.check_out_time
        AND NEW.session_end IS NOT DISTINCT FROM OLD.session_end THEN
    NEW.session_end := NEW.check_out_time;
  END IF;

  IF NEW.session_end IS NOT NULL THEN
    -- timesheet_entries requires check-out strictly after check-in.
    IF NEW.session_end <= NEW.session_start THEN
      NEW.session_end := NEW.session_start + interval '1 second';
    END IF;
    NEW.check_out_time := NEW.session_end;
    NEW.duration_minutes := GREATEST(
      0,
      round(extract(epoch FROM (NEW.session_end - NEW.session_start)) / 60)
    )::integer;
    NEW.total_hours := round((NEW.duration_minutes / 60.0)::numeric, 2);
    NEW.status := 'checked-out';
    NEW.session_type := 'sign_out';
  ELSE
    NEW.check_out_time := NULL;
    NEW.duration_minutes := NULL;
    NEW.total_hours := NULL;
    NEW.status := 'checked-in';
    NEW.session_type := 'sign_in';
  END IF;

  -- Only values the CHECK constraint accepts; anything else is recorded as a
  -- manual entry rather than failing the check-in.
  IF NEW.verification_method IS NULL
     OR NEW.verification_method NOT IN
        ('qr_code', 'face_recognition', 'biometric', 'manual') THEN
    NEW.verification_method := CASE
      WHEN NEW.qr_code_used IS NOT NULL THEN 'qr_code'
      ELSE 'manual'
    END;
  END IF;

  -- Names are denormalised so a timesheet line still reads correctly if the
  -- profile is renamed later.
  IF NEW.teacher_name IS NULL THEN
    SELECT t.name INTO NEW.teacher_name FROM public.teachers t WHERE t.id = NEW.teacher_id;
  END IF;
  IF NEW.student_name IS NULL THEN
    SELECT s.name INTO NEW.student_name FROM public.students s WHERE s.id = NEW.student_id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.normalise_teacher_session() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_normalise_teacher_session ON public.teacher_sessions;
CREATE TRIGGER trigger_normalise_teacher_session
  BEFORE INSERT OR UPDATE ON public.teacher_sessions
  FOR EACH ROW EXECUTE FUNCTION public.normalise_teacher_session();

-- ---------------------------------------------------------------------------
-- 2. Copy every session into timesheet_entries, not only QR ones
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_teacher_session_to_timesheet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  teacher_user_id uuid;
BEGIN
  -- teacher_sessions.teacher_id -> teachers.id
  -- timesheet_entries.teacher_id -> users.id
  SELECT t.user_id INTO teacher_user_id
  FROM public.teachers t
  WHERE t.id = NEW.teacher_id;

  -- A profile that is not linked to a sign-in account yet has no users.id to
  -- record against. The session itself is kept; it is copied across when the
  -- profile is linked (see backfill_timesheet_on_teacher_link below).
  IF teacher_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.timesheet_entries (
    id, teacher_id, student_id, parent_id, check_in_time, check_out_time,
    duration_minutes, location, notes, qr_code_id, status, created_at, updated_at
  ) VALUES (
    NEW.id,
    teacher_user_id,
    NEW.student_id,
    NEW.parent_id,
    NEW.session_start,
    NEW.session_end,
    NEW.duration_minutes,
    COALESCE(NEW.location, '{}'::jsonb),
    NEW.notes,
    NEW.qr_code_used,
    CASE WHEN NEW.session_end IS NOT NULL THEN 'checked_out' ELSE 'checked_in' END,
    COALESCE(NEW.created_at, now()),
    COALESCE(NEW.updated_at, now())
  )
  ON CONFLICT (id) DO UPDATE SET
    teacher_id = EXCLUDED.teacher_id,
    student_id = EXCLUDED.student_id,
    parent_id = EXCLUDED.parent_id,
    check_in_time = EXCLUDED.check_in_time,
    check_out_time = EXCLUDED.check_out_time,
    duration_minutes = EXCLUDED.duration_minutes,
    location = EXCLUDED.location,
    notes = EXCLUDED.notes,
    qr_code_id = EXCLUDED.qr_code_id,
    status = EXCLUDED.status,
    updated_at = EXCLUDED.updated_at;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_teacher_session_to_timesheet() FROM PUBLIC, anon, authenticated;

-- When a teacher profile is linked to an account, copy across the sessions
-- that were recorded while it was unlinked.
CREATE OR REPLACE FUNCTION public.backfill_timesheet_on_teacher_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    -- Touching the rows re-fires the sync trigger above.
    UPDATE public.teacher_sessions SET updated_at = now() WHERE teacher_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.backfill_timesheet_on_teacher_link() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_backfill_timesheet_on_teacher_link ON public.teachers;
CREATE TRIGGER trigger_backfill_timesheet_on_teacher_link
  AFTER UPDATE OF user_id ON public.teachers
  FOR EACH ROW EXECUTE FUNCTION public.backfill_timesheet_on_teacher_link();

-- ---------------------------------------------------------------------------
-- 3. A teacher can only be checked in once at a time
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS teacher_sessions_one_open_per_teacher
  ON public.teacher_sessions (teacher_id)
  WHERE session_end IS NULL;

CREATE INDEX IF NOT EXISTS teacher_sessions_parent_start_idx
  ON public.teacher_sessions (parent_id, session_start DESC);
CREATE INDEX IF NOT EXISTS teacher_sessions_teacher_start_idx
  ON public.teacher_sessions (teacher_id, session_start DESC);

-- ---------------------------------------------------------------------------
-- 4. Device biometric credentials belong to the sign-in account
-- ---------------------------------------------------------------------------
-- A passkey identifies a person, not one family's profile of that person, so
-- teacher_id holds users.id here (the column name is kept for compatibility).
-- The table is empty at the time of this migration.
ALTER TABLE public.teacher_biometric_credentials
  DROP CONSTRAINT IF EXISTS teacher_biometric_credentials_teacher_id_fkey;
ALTER TABLE public.teacher_biometric_credentials
  ADD CONSTRAINT teacher_biometric_credentials_teacher_id_fkey
  FOREIGN KEY (teacher_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE public.teacher_biometric_credentials
  ADD COLUMN IF NOT EXISTS transports text[];

COMMENT ON COLUMN public.teacher_biometric_credentials.teacher_id IS
  'users.id of the teacher who owns this passkey (not teachers.id)';
COMMENT ON COLUMN public.teacher_biometric_credentials.public_key IS
  'COSE public key, base64url encoded';

DROP POLICY IF EXISTS "Teachers can view own biometric credentials" ON public.teacher_biometric_credentials;
CREATE POLICY "Teachers can view own biometric credentials" ON public.teacher_biometric_credentials
  FOR SELECT TO authenticated USING (teacher_id = auth.uid());
DROP POLICY IF EXISTS "Teachers can insert own biometric credentials" ON public.teacher_biometric_credentials;
DROP POLICY IF EXISTS "Teachers can update own biometric credentials" ON public.teacher_biometric_credentials;
DROP POLICY IF EXISTS "Teachers can delete own biometric credentials" ON public.teacher_biometric_credentials;
-- Credentials are written only by the API routes (service role) after the
-- server has verified the WebAuthn response, so there are no client-side
-- insert, update or delete policies.
