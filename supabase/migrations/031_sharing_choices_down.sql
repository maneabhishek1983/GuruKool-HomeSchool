-- Reverses 031_sharing_choices.sql. Every share goes back to seeing
-- everything the report shows.
BEGIN;
ALTER TABLE public.provider_children
  DROP CONSTRAINT IF EXISTS provider_children_scopes_check,
  DROP COLUMN IF EXISTS scopes_updated_at,
  DROP COLUMN IF EXISTS scopes;
COMMIT;
