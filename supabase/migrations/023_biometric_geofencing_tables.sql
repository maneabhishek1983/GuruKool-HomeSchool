-- 023_biometric_geofencing_tables.sql
-- Migrations 015 and 019 were never applied to production, so the tables the
-- biometric check-in and geofencing routes query did not exist. This applies
-- them in one idempotent step, with the corrected policies from 019.
-- It does not touch existing session rows.

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS home_address TEXT,
  ADD COLUMN IF NOT EXISTS home_latitude DECIMAL(10, 8),
  ADD COLUMN IF NOT EXISTS home_longitude DECIMAL(11, 8),
  ADD COLUMN IF NOT EXISTS geofence_radius_meters INTEGER DEFAULT 100
    CHECK (geofence_radius_meters BETWEEN 10 AND 1000);

CREATE INDEX IF NOT EXISTS idx_students_location
  ON public.students(home_latitude, home_longitude)
  WHERE home_latitude IS NOT NULL AND home_longitude IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.teacher_biometric_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT DEFAULT 0,
  device_name TEXT,
  device_type TEXT CHECK (device_type IN ('ios', 'android', 'web', 'other')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  is_active BOOLEAN DEFAULT TRUE,
  CONSTRAINT unique_teacher_credential UNIQUE (teacher_id, credential_id)
);
CREATE INDEX IF NOT EXISTS idx_biometric_teacher ON public.teacher_biometric_credentials(teacher_id);
CREATE INDEX IF NOT EXISTS idx_biometric_active ON public.teacher_biometric_credentials(teacher_id, is_active) WHERE is_active = TRUE;
COMMENT ON TABLE public.teacher_biometric_credentials IS 'WebAuthn credentials for teacher authentication (public keys only)';

ALTER TABLE public.teacher_sessions
  ADD COLUMN IF NOT EXISTS check_in_latitude DECIMAL(10, 8),
  ADD COLUMN IF NOT EXISTS check_in_longitude DECIMAL(11, 8),
  ADD COLUMN IF NOT EXISTS check_in_accuracy_meters DECIMAL(8, 2),
  ADD COLUMN IF NOT EXISTS check_in_address TEXT,
  ADD COLUMN IF NOT EXISTS check_out_latitude DECIMAL(10, 8),
  ADD COLUMN IF NOT EXISTS check_out_longitude DECIMAL(11, 8),
  ADD COLUMN IF NOT EXISTS check_out_accuracy_meters DECIMAL(8, 2),
  ADD COLUMN IF NOT EXISTS check_out_address TEXT,
  ADD COLUMN IF NOT EXISTS location_verified BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS biometric_verified BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS check_in_distance_meters DECIMAL(8, 2),
  ADD COLUMN IF NOT EXISTS check_out_distance_meters DECIMAL(8, 2);

CREATE INDEX IF NOT EXISTS idx_sessions_location_verified ON public.teacher_sessions(location_verified);

CREATE TABLE IF NOT EXISTS public.geofence_exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  parent_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  alternate_location TEXT,
  alternate_latitude DECIMAL(10, 8),
  alternate_longitude DECIMAL(11, 8),
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'expired')),
  approved_by UUID REFERENCES public.users(id),
  approved_at TIMESTAMPTZ,
  denial_reason TEXT,
  valid_from TIMESTAMPTZ NOT NULL,
  valid_until TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT valid_date_range CHECK (valid_until > valid_from)
);
CREATE INDEX IF NOT EXISTS idx_exceptions_teacher ON public.geofence_exceptions(teacher_id);
CREATE INDEX IF NOT EXISTS idx_exceptions_student ON public.geofence_exceptions(student_id);
CREATE INDEX IF NOT EXISTS idx_exceptions_parent ON public.geofence_exceptions(parent_id);
CREATE INDEX IF NOT EXISTS idx_exceptions_status ON public.geofence_exceptions(status);
COMMENT ON TABLE public.geofence_exceptions IS 'Requests to check in outside the geofence, approved by the parent';

CREATE TABLE IF NOT EXISTS public.location_verification_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  session_id UUID REFERENCES public.teacher_sessions(id) ON DELETE CASCADE,
  latitude DECIMAL(10, 8) NOT NULL,
  longitude DECIMAL(11, 8) NOT NULL,
  accuracy_meters DECIMAL(8, 2),
  distance_meters DECIMAL(8, 2) NOT NULL,
  within_geofence BOOLEAN NOT NULL,
  geofence_radius_meters INTEGER NOT NULL,
  verification_type TEXT NOT NULL CHECK (verification_type IN ('check_in', 'check_out', 'manual_check')),
  success BOOLEAN NOT NULL,
  error_message TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_location_log_teacher ON public.location_verification_log(teacher_id);
CREATE INDEX IF NOT EXISTS idx_location_log_student ON public.location_verification_log(student_id);
CREATE INDEX IF NOT EXISTS idx_location_log_session ON public.location_verification_log(session_id);
CREATE INDEX IF NOT EXISTS idx_location_log_created ON public.location_verification_log(created_at DESC);
COMMENT ON TABLE public.location_verification_log IS 'Audit log of location verification attempts';

ALTER TABLE public.teacher_biometric_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.geofence_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_verification_log ENABLE ROW LEVEL SECURITY;

-- teacher_id references teachers.id, so ownership goes through teachers.user_id
DROP POLICY IF EXISTS "Teachers can view own biometric credentials" ON public.teacher_biometric_credentials;
CREATE POLICY "Teachers can view own biometric credentials" ON public.teacher_biometric_credentials FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.user_id = auth.uid()));
DROP POLICY IF EXISTS "Teachers can insert own biometric credentials" ON public.teacher_biometric_credentials;
CREATE POLICY "Teachers can insert own biometric credentials" ON public.teacher_biometric_credentials FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.user_id = auth.uid()));
DROP POLICY IF EXISTS "Teachers can update own biometric credentials" ON public.teacher_biometric_credentials;
CREATE POLICY "Teachers can update own biometric credentials" ON public.teacher_biometric_credentials FOR UPDATE
  USING (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.user_id = auth.uid()));
DROP POLICY IF EXISTS "Teachers can delete own biometric credentials" ON public.teacher_biometric_credentials;
CREATE POLICY "Teachers can delete own biometric credentials" ON public.teacher_biometric_credentials FOR DELETE
  USING (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.user_id = auth.uid()));

DROP POLICY IF EXISTS "Teachers can view own exception requests" ON public.geofence_exceptions;
CREATE POLICY "Teachers can view own exception requests" ON public.geofence_exceptions FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.user_id = auth.uid()));
DROP POLICY IF EXISTS "Teachers can create exception requests" ON public.geofence_exceptions;
CREATE POLICY "Teachers can create exception requests" ON public.geofence_exceptions FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.user_id = auth.uid()));
DROP POLICY IF EXISTS "Parents can view exceptions for their students" ON public.geofence_exceptions;
CREATE POLICY "Parents can view exceptions for their students" ON public.geofence_exceptions FOR SELECT
  USING (auth.uid() = parent_id);
DROP POLICY IF EXISTS "Parents can update exceptions for their students" ON public.geofence_exceptions;
CREATE POLICY "Parents can update exceptions for their students" ON public.geofence_exceptions FOR UPDATE
  USING (auth.uid() = parent_id) WITH CHECK (auth.uid() = parent_id);

DROP POLICY IF EXISTS "Teachers can view own location logs" ON public.location_verification_log;
CREATE POLICY "Teachers can view own location logs" ON public.location_verification_log FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_id AND t.user_id = auth.uid()));
DROP POLICY IF EXISTS "Parents can view location logs for their students" ON public.location_verification_log;
CREATE POLICY "Parents can view location logs for their students" ON public.location_verification_log FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.students s WHERE s.id = location_verification_log.student_id AND s.parent_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.calculate_distance(lat1 DECIMAL, lon1 DECIMAL, lat2 DECIMAL, lon2 DECIMAL)
RETURNS DECIMAL
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  r CONSTANT DECIMAL := 6371000;
  phi1 DECIMAL := RADIANS(lat1);
  phi2 DECIMAL := RADIANS(lat2);
  delta_phi DECIMAL := RADIANS(lat2 - lat1);
  delta_lambda DECIMAL := RADIANS(lon2 - lon1);
  a DECIMAL;
BEGIN
  a := SIN(delta_phi / 2) * SIN(delta_phi / 2)
     + COS(phi1) * COS(phi2) * SIN(delta_lambda / 2) * SIN(delta_lambda / 2);
  RETURN r * 2 * ATAN2(SQRT(a), SQRT(1 - a));
END;
$$;

CREATE OR REPLACE FUNCTION public.expire_old_exceptions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;
  UPDATE public.geofence_exceptions
  SET status = 'expired'
  WHERE status = 'approved' AND valid_until < NOW();
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.expire_old_exceptions() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_expire_exceptions ON public.geofence_exceptions;
CREATE TRIGGER trigger_expire_exceptions
  AFTER INSERT OR UPDATE ON public.geofence_exceptions
  FOR EACH STATEMENT EXECUTE FUNCTION public.expire_old_exceptions();
