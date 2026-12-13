-- 030_council_sharing.sql
--
-- Lets a parent share a child's visit records with their local council, and
-- see every time the council (or a provider) opens them. ADDITIVE ONLY.
--
--   providers.kind          'provider' (default, as before) or 'council'
--   providers.email_domain  for a council: the only email domain its staff
--                           may use (e.g. 'reading.gov.uk')
--   provider_access_log     one row each time provider or council staff
--                           open a child's report or its CSV
--   parent_education_updates a parent's own account of a term's education
--                           for one child, shown in the monthly report
--
-- Sharing still needs an unrevoked provider_children row created by the
-- child's parent (029). New tables: RLS on, no policies, server only.
-- Reverse with 030_council_sharing_down.sql.

BEGIN;

ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'provider',
  ADD COLUMN IF NOT EXISTS email_domain text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'providers_kind_check') THEN
    ALTER TABLE public.providers
      ADD CONSTRAINT providers_kind_check CHECK (kind IN ('provider', 'council'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'providers_council_domain_check') THEN
    ALTER TABLE public.providers
      ADD CONSTRAINT providers_council_domain_check CHECK (
        kind <> 'council'
        OR (email_domain IS NOT NULL
            AND email_domain = lower(btrim(email_domain))
            AND email_domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$')
      );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.provider_access_log (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id     uuid NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE,
  student_id      uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  viewer_user_id  uuid REFERENCES public.users(id) ON DELETE SET NULL,
  viewer_email    text,
  action          text NOT NULL CHECK (action IN ('report', 'csv')),
  month           text CHECK (month IS NULL OR month ~ '^\d{4}-\d{2}$'),
  viewed_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS provider_access_log_student_idx
  ON public.provider_access_log (student_id, viewed_at DESC);

CREATE TABLE IF NOT EXISTS public.parent_education_updates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  student_id  uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  -- e.g. 'Autumn 2026'
  term        text NOT NULL CHECK (term ~ '^(Autumn|Spring|Summer) \d{4}$'),
  body        text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 4000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, term)
);

ALTER TABLE public.provider_access_log      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parent_education_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.provider_access_log, public.parent_education_updates
  FROM anon, authenticated;

COMMIT;
