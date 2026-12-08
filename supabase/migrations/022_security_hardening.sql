-- 022_security_hardening.sql
-- Closes the gaps found in the December 2026 review:
--   * five tables exposed without row level security
--   * anyone could insert a users row with any role (including admin)
--   * a signed-in user could change their own role
--   * is_admin() read a JWT claim that nothing sets, so it was always false
--   * privileged functions callable without signing in
--   * summary views bypassing row level security

-- 1. Admin check reads the profile table (the same source the API routes use).
--    SECURITY DEFINER avoids policy recursion on public.users.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.role = 'admin'
      AND COALESCE(u.is_deleted, false) = false
  );
$$;

-- 2. Row level security on the exposed tables (their admin policies already exist).
ALTER TABLE public.auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timesheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_rates ENABLE ROW LEVEL SECURITY;

-- 3. teacher_rates: keep the parent and teacher flows working under RLS.
DROP POLICY IF EXISTS "Parents manage rates for their teachers" ON public.teacher_rates;
CREATE POLICY "Parents manage rates for their teachers"
  ON public.teacher_rates FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_rates.teacher_id AND t.parent_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_rates.teacher_id AND t.parent_id = auth.uid()));

DROP POLICY IF EXISTS "Teachers read own rates" ON public.teacher_rates;
CREATE POLICY "Teachers read own rates"
  ON public.teacher_rates FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_rates.teacher_id AND t.user_id = auth.uid()));

-- 4. users: self-registration may only create a parent or teacher profile,
--    for an auth account created in the last 15 minutes with the same email.
CREATE OR REPLACE FUNCTION public.can_self_register(uid uuid, mail text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users au
    WHERE au.id = uid
      AND lower(au.email) = lower(mail)
      AND au.created_at > now() - interval '15 minutes'
  );
$$;
REVOKE ALL ON FUNCTION public.can_self_register(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_self_register(uuid, text) TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Service can create users" ON public.users;
DROP POLICY IF EXISTS "Self registration as parent or teacher" ON public.users;
CREATE POLICY "Self registration as parent or teacher"
  ON public.users FOR INSERT TO anon, authenticated
  WITH CHECK (
    role IN ('parent', 'teacher')
    AND public.can_self_register(id, email::text)
    AND (auth.uid() IS NULL OR auth.uid() = id)
  );

-- 5. users: a client session cannot change its own role or lift a suspension.
CREATE OR REPLACE FUNCTION public.prevent_privilege_self_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(auth.role(), '') IN ('anon', 'authenticated') AND NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Only an administrator can change a user role' USING ERRCODE = '42501';
    END IF;
    IF NEW.account_status IS DISTINCT FROM OLD.account_status
       AND NEW.account_status::text <> 'deleted' THEN
      RAISE EXCEPTION 'Only an administrator can change account status' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.prevent_privilege_self_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS users_privilege_lock ON public.users;
CREATE TRIGGER users_privilege_lock
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.prevent_privilege_self_change();

-- 6. Privileged functions are not part of the public API.
REVOKE EXECUTE ON FUNCTION public.cleanup_expired_auth_sessions() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_data_sheet_from_template(uuid, uuid, uuid, uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_user_session_stats(uuid, public.user_role) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_teacher_session_to_timesheet() FROM PUBLIC, anon, authenticated;

-- 7. Summary views respect the caller's row level security.
ALTER VIEW public.teacher_timesheet_summary SET (security_invoker = true);
ALTER VIEW public.parent_timesheet_summary SET (security_invoker = true);

-- 8. Pin search_path on every remaining public function.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
      AND (p.proconfig IS NULL
           OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'))
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions, pg_temp', r.sig);
  END LOOP;
END $$;
