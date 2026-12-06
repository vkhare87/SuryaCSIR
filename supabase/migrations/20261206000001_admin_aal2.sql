-- Phase 7.4a: mandatory admin 2FA.
-- 1. caller_is_admin() (and proposals_caller_is_admin()) is true only for an admin whose session passed a TOTP challenge (JWT aal = aal2).
--    An admin signed in with a password only (aal1) is refused by every admin-only RPC and policy that
--    goes through caller_is_admin(). The app sends such an admin to the enrol / challenge screen first.
-- 2. admin_mfa_reset(email): another aal2 admin removes a lost phone's TOTP factor, so the owner can enrol again.
-- Roll-out: each HRAdmin / SystemAdmin / MasterAdmin enrols in the app (Settings) before this is pushed,
-- or at their next sign-in (the app forces it). If the last admin loses their phone, use the SQL in
-- supabase/ops/README.md ("Lost admin authenticator").

-- The check lives in proposals_caller_is_admin(), which caller_is_admin() wraps, so the many policies
-- that call either one directly are covered. Not covered: direct has_any_role(ARRAY['MasterAdmin', ...])
-- checks (listed in the Phase 7 PR as follow-up).
CREATE OR REPLACE FUNCTION public.proposals_caller_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $$
  SELECT (public.proposals_caller_has_role('HRAdmin')
       OR public.proposals_caller_has_role('SystemAdmin')
       OR public.proposals_caller_has_role('MasterAdmin'))
     AND COALESCE(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

CREATE OR REPLACE FUNCTION public.admin_mfa_reset(p_email text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_n integer;
    v_user_id uuid;
BEGIN
    IF auth.uid() IS NULL OR NOT COALESCE(public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'Only an admin who signed in with 2FA can reset a factor';
    END IF;
    SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = lower(btrim(COALESCE(p_email, ''))) LIMIT 1;
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'No user with that email';
    END IF;
    IF v_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Ask another admin to reset your own factor';
    END IF;
    DELETE FROM auth.mfa_factors WHERE user_id = v_user_id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    INSERT INTO public.platform_audit_log (actor_id, actor_role, entity, entity_key, action, before, after)
    VALUES (auth.uid(), 'authenticated', 'mfa_factors', v_user_id::text, 'deleted',
            jsonb_build_object('factors', v_n), NULL);
    RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_mfa_reset(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mfa_reset(text) TO authenticated;
