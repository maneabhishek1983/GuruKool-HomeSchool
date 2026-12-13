-- Reverses 030_council_sharing.sql. Deletes the access log, every parent's
-- term updates, and any council providers' kind and domain.
BEGIN;
DROP TABLE IF EXISTS public.parent_education_updates;
DROP TABLE IF EXISTS public.provider_access_log;
ALTER TABLE public.providers
  DROP CONSTRAINT IF EXISTS providers_council_domain_check,
  DROP CONSTRAINT IF EXISTS providers_kind_check,
  DROP COLUMN IF EXISTS email_domain,
  DROP COLUMN IF EXISTS kind;
COMMIT;
