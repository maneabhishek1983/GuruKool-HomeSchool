-- 031_sharing_choices.sql
--
-- What a parent shares, per child and per provider or council. ADDITIVE.
--
--   provider_children.scopes  the parts of the record this provider or
--                             council may see, beyond the visit dates and
--                             hours that every share includes:
--       tutors          tutors' names
--       verification    how the tutor checked in, the parent's confirmation,
--                       mid-visit checks, who entered a late end time
--       tutor_notes     the tutor's note on each visit
--       lesson_notes    lesson notes and activities for the day
--       parent_update   the parent's term update
--       download        downloading the CSV
--
-- Existing shares keep everything they had (the column default lists all
-- six). The app sets a smaller default when a parent shares with a council.
-- Down: 031_sharing_choices_down.sql

BEGIN;

ALTER TABLE public.provider_children
  ADD COLUMN IF NOT EXISTS scopes text[] NOT NULL DEFAULT
    ARRAY['tutors', 'verification', 'tutor_notes', 'lesson_notes', 'parent_update', 'download']::text[],
  ADD COLUMN IF NOT EXISTS scopes_updated_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'provider_children_scopes_check') THEN
    ALTER TABLE public.provider_children
      ADD CONSTRAINT provider_children_scopes_check CHECK (
        scopes <@ ARRAY['tutors', 'verification', 'tutor_notes', 'lesson_notes', 'parent_update', 'download']::text[]
      );
  END IF;
END $$;

COMMIT;
