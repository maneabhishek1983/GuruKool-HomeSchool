-- 029_provider_accounts.sql
--
-- Provider accounts (tuition or alternative-provision providers). ADDITIVE
-- ONLY: three new tables. Nothing existing changes, and sign-in is untouched:
-- provider staff use ordinary GuruKool accounts, matched to a provider by
-- their email address.
--
--   providers               one row per provider organisation
--   provider_members        staff who can see the provider's children
--   provider_family_requests a provider asks a family to share their records
--   provider_children       a parent's consent for one child, revocable
--
-- A provider sees a child only while an unrevoked provider_children row
-- exists, and that row is only created when the child's parent accepts.
--
-- All four tables have row-level security on and no policies: only the
-- server (service role) reads or writes them, after its own checks.
-- Reverse with 029_provider_accounts_down.sql.

BEGIN;

CREATE TABLE IF NOT EXISTS public.providers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  contact_email  text CHECK (contact_email IS NULL OR position('@' IN contact_email) > 1),
  created_by     uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.provider_members (
  provider_id  uuid NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE,
  -- Always stored lower-case and trimmed.
  email        text NOT NULL CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  user_id      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  role         text NOT NULL DEFAULT 'staff' CHECK (role IN ('owner', 'staff')),
  added_by     uuid REFERENCES public.users(id) ON DELETE SET NULL,
  added_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider_id, email)
);
CREATE INDEX IF NOT EXISTS provider_members_user_idx
  ON public.provider_members (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS provider_members_email_idx
  ON public.provider_members (email);

CREATE TABLE IF NOT EXISTS public.provider_family_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id   uuid NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE,
  parent_email  text NOT NULL CHECK (parent_email = lower(btrim(parent_email)) AND position('@' IN parent_email) > 1),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  requested_by  uuid REFERENCES public.users(id) ON DELETE SET NULL,
  requested_at  timestamptz NOT NULL DEFAULT now(),
  decided_by    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  decided_at    timestamptz
);
-- One open request per provider and family.
CREATE UNIQUE INDEX IF NOT EXISTS provider_family_requests_open_uidx
  ON public.provider_family_requests (provider_id, parent_email)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS provider_family_requests_email_idx
  ON public.provider_family_requests (parent_email) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.provider_children (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id  uuid NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE,
  student_id   uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  parent_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  request_id   uuid REFERENCES public.provider_family_requests(id) ON DELETE SET NULL,
  granted_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);
-- At most one live consent per provider and child.
CREATE UNIQUE INDEX IF NOT EXISTS provider_children_live_uidx
  ON public.provider_children (provider_id, student_id)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS provider_children_parent_idx
  ON public.provider_children (parent_id);

ALTER TABLE public.providers                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_members         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_family_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_children        ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.providers, public.provider_members,
  public.provider_family_requests, public.provider_children
  FROM anon, authenticated;

COMMIT;
