-- 025_qr_code_rotation.sql
--
-- Lets a parent replace a teacher's QR code with a new one.
--
-- The code a parent shows is "GK:{teacher_qr_codes.id}". The old unique
-- constraint allowed only one row per teacher–student pair, ever, so
-- "regenerate" could not issue a new id and a photographed code stayed valid
-- for good. Uniqueness now applies to the active code only: retiring a code
-- and inserting a replacement gives a new id and kills the old one.
--
-- Safe to run more than once.

ALTER TABLE public.teacher_qr_codes
  DROP CONSTRAINT IF EXISTS teacher_qr_codes_teacher_id_student_id_qr_code_type_key;

CREATE UNIQUE INDEX IF NOT EXISTS teacher_qr_codes_one_active_per_pair
  ON public.teacher_qr_codes (teacher_id, student_id, qr_code_type)
  WHERE is_active;
