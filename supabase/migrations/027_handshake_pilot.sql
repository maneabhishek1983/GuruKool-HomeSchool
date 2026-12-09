-- 027_handshake_pilot.sql
--
-- Two-phone handshake check-in (pilot). ADDITIVE ONLY:
--   * widens teacher_sessions.verification_method to allow 'handshake'
--     (the CHECK and the list in normalise_teacher_session())
--   * adds five new tables, all with row-level security
-- Nothing existing is dropped, renamed or given a new meaning.
-- Reverse with 027_handshake_pilot_down.sql.

BEGIN;

-- 1. Allow the new method. Same four values as before, plus 'handshake'.
ALTER TABLE public.teacher_sessions
  DROP CONSTRAINT IF EXISTS teacher_sessions_verification_method_check;
ALTER TABLE public.teacher_sessions
  ADD CONSTRAINT teacher_sessions_verification_method_check
  CHECK ((verification_method)::text = ANY (ARRAY[
    'qr_code'::text, 'face_recognition'::text, 'biometric'::text,
    'manual'::text, 'handshake'::text
  ]));

-- 1b. The BEFORE trigger from migration 024 relabels any method outside its
--     own list as 'manual'. Add 'handshake' to that list too, editing the
--     live function text in place so nothing else in it changes.
DO $$
DECLARE
  old_list constant text := $l$('qr_code', 'face_recognition', 'biometric', 'manual')$l$;
  new_list constant text := $l$('qr_code', 'face_recognition', 'biometric', 'manual', 'handshake')$l$;
  def text;
BEGIN
  def := pg_get_functiondef('public.normalise_teacher_session()'::regprocedure);
  IF position(new_list IN def) > 0 THEN
    RETURN; -- already applied
  END IF;
  IF (length(def) - length(replace(def, old_list, ''))) / length(old_list) <> 1 THEN
    RAISE EXCEPTION 'normalise_teacher_session() is not as expected; stopping';
  END IF;
  EXECUTE replace(def, old_list, new_list);
END $$;

-- 2. Stand-in links: a named person who may show the family's code.
--    Only SHA-256 of the link token is stored; revocation is a timestamp.
CREATE TABLE IF NOT EXISTS public.handshake_standin_links (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  standin_name  text NOT NULL CHECK (char_length(btrim(standin_name)) BETWEEN 1 AND 80),
  token_hash    text NOT NULL UNIQUE,
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS handshake_standin_links_parent_idx
  ON public.handshake_standin_links (parent_id, created_at DESC);

-- 3. Codes. Server-generated; only HMAC hashes are stored. ~45 s, single use.
CREATE TABLE IF NOT EXISTS public.handshake_codes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id          uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash          text NOT NULL,
  token_hash         text NOT NULL UNIQUE,
  mode               text NOT NULL DEFAULT 'in_person' CHECK (mode IN ('in_person', 'online')),
  shown_by           text,
  standin_link_id    uuid REFERENCES public.handshake_standin_links(id) ON DELETE SET NULL,
  issued_at          timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz NOT NULL,
  used_at            timestamptz,
  used_by_teacher_id uuid REFERENCES public.teachers(id) ON DELETE SET NULL,
  used_for           text CHECK (used_for IN ('start', 'mid_check', 'end')),
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS handshake_codes_lookup_idx
  ON public.handshake_codes (parent_id, code_hash) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS handshake_codes_expiry_idx
  ON public.handshake_codes (expires_at);

-- 4. Visits: one per handshake session, 1:1 with teacher_sessions.
CREATE TABLE IF NOT EXISTS public.handshake_visits (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id          uuid NOT NULL UNIQUE REFERENCES public.teacher_sessions(id) ON DELETE CASCADE,
  parent_id           uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  teacher_id          uuid NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  student_id          uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  mode                text NOT NULL CHECK (mode IN ('in_person', 'online')),
  shown_by            text,
  start_code_id       uuid NOT NULL UNIQUE REFERENCES public.handshake_codes(id),
  mid_check_code_id   uuid UNIQUE REFERENCES public.handshake_codes(id),
  end_code_id         uuid UNIQUE REFERENCES public.handshake_codes(id),
  started_at          timestamptz NOT NULL,
  mid_check_due_at    timestamptz NOT NULL,
  mid_check_status    text NOT NULL DEFAULT 'pending'
                        CHECK (mid_check_status IN ('pending', 'passed', 'missed', 'not_due')),
  mid_check_at        timestamptz,
  ended_at            timestamptz,
  start_location      jsonb,
  end_location        jsonb,
  client_response     text CHECK (client_response IN ('agree', 'question')),
  client_question     text CHECK (client_question IS NULL OR char_length(client_question) <= 1000),
  client_response_at  timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS handshake_visits_parent_idx
  ON public.handshake_visits (parent_id, started_at DESC);
CREATE INDEX IF NOT EXISTS handshake_visits_teacher_open_idx
  ON public.handshake_visits (teacher_id) WHERE ended_at IS NULL;

-- 5. Wrong-code attempts, for the per-teacher lock-out.
CREATE TABLE IF NOT EXISTS public.handshake_attempts (
  id              bigserial PRIMARY KEY,
  teacher_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  ok              boolean NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS handshake_attempts_recent_idx
  ON public.handshake_attempts (teacher_user_id, created_at DESC);

-- 6. Idempotency: a repeated request returns the first response.
CREATE TABLE IF NOT EXISTS public.handshake_idempotency (
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  key         text NOT NULL CHECK (char_length(key) BETWEEN 8 AND 100),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
  http_status integer,
  response    jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

-- Row-level security. The API uses the service role; these policies are the
-- second line: a signed-in browser can only ever read its own family's rows.
ALTER TABLE public.handshake_standin_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handshake_codes         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handshake_visits        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handshake_attempts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handshake_idempotency   ENABLE ROW LEVEL SECURITY;

-- Codes, attempts and idempotency: no client policies at all (service role only).

DROP POLICY IF EXISTS handshake_standin_links_parent_read ON public.handshake_standin_links;
CREATE POLICY handshake_standin_links_parent_read ON public.handshake_standin_links
  FOR SELECT TO authenticated
  USING (parent_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS handshake_visits_family_read ON public.handshake_visits;
CREATE POLICY handshake_visits_family_read ON public.handshake_visits
  FOR SELECT TO authenticated
  USING (
    parent_id = (SELECT auth.uid())
    OR teacher_id IN (
      SELECT t.id FROM public.teachers t WHERE t.user_id = (SELECT auth.uid())
    )
  );

REVOKE ALL ON public.handshake_codes, public.handshake_attempts, public.handshake_idempotency
  FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.handshake_standin_links, public.handshake_visits
  FROM anon, authenticated;
REVOKE ALL ON public.handshake_standin_links, public.handshake_visits FROM anon;

COMMIT;
