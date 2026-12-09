-- 027_handshake_pilot_down.sql – reverses 027_handshake_pilot.sql.
--
-- Run only after switching NEXT_PUBLIC_ENABLE_HANDSHAKE off and redeploying.
--
-- Sessions recorded by handshake stay in teacher_sessions and timesheets,
-- untouched. Because of them, the widened CHECK is kept when any such row
-- exists (allowing an unused extra value is harmless); it is narrowed back to
-- the original four values only when there are none.
--
-- The handshake_* tables (codes, visits, client answers, stand-in links) are
-- dropped. Export first if you need them, e.g. in the SQL editor:
--   SELECT * FROM public.handshake_visits;  -- then download as CSV

BEGIN;

DROP TABLE IF EXISTS public.handshake_idempotency;
DROP TABLE IF EXISTS public.handshake_attempts;
DROP TABLE IF EXISTS public.handshake_visits;
DROP TABLE IF EXISTS public.handshake_codes;
DROP TABLE IF EXISTS public.handshake_standin_links;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.teacher_sessions WHERE verification_method = 'handshake'
  ) THEN
    ALTER TABLE public.teacher_sessions
      DROP CONSTRAINT IF EXISTS teacher_sessions_verification_method_check;
    ALTER TABLE public.teacher_sessions
      ADD CONSTRAINT teacher_sessions_verification_method_check
      CHECK ((verification_method)::text = ANY (ARRAY[
        'qr_code'::text, 'face_recognition'::text, 'biometric'::text, 'manual'::text
      ]));
    EXECUTE replace(
      pg_get_functiondef('public.normalise_teacher_session()'::regprocedure),
      $l$('qr_code', 'face_recognition', 'biometric', 'manual', 'handshake')$l$,
      $l$('qr_code', 'face_recognition', 'biometric', 'manual')$l$
    );
  ELSE
    RAISE NOTICE 'Handshake sessions exist; keeping the widened CHECK and trigger list.';
  END IF;
END $$;

COMMIT;
