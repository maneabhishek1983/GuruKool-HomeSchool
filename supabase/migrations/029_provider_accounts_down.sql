-- Reverses 029_provider_accounts.sql. Deletes all providers, their staff
-- lists, requests and every parent's consent record.
BEGIN;
DROP TABLE IF EXISTS public.provider_children;
DROP TABLE IF EXISTS public.provider_family_requests;
DROP TABLE IF EXISTS public.provider_members;
DROP TABLE IF EXISTS public.providers;
COMMIT;
