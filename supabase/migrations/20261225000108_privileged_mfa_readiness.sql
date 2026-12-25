-- 20261225000108_privileged_mfa_readiness.sql
-- Configurable TOTP MFA (aal2) readiness and enforcement for privileged roles:
--   Director, MasterAdmin, SystemAdmin, FinanceAdmin, HRAdmin.
--
-- Defaults to enabled = false in platform_settings ('security.require_mfa_privileged')
-- so local development and initial onboarding are never locked out.

-- ── 1. Seed default enforcement flag (disabled by default) ──────────────────

INSERT INTO public.platform_settings (key, value)
VALUES ('security.require_mfa_privileged', '{"enabled": false}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ── 2. AAL2 & privileged-role helper functions ──────────────────────────────

CREATE OR REPLACE FUNCTION public.caller_has_aal2()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE((auth.jwt() ->> 'aal') = 'aal2', false);
$$;

REVOKE ALL ON FUNCTION public.caller_has_aal2() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_has_aal2() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.caller_is_privileged_role()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT (
        public.caller_has_role('Director')
        OR public.caller_has_role('MasterAdmin')
        OR public.caller_has_role('SystemAdmin')
        OR public.caller_has_role('FinanceAdmin')
        OR public.caller_has_role('HRAdmin')
    );
$$;

REVOKE ALL ON FUNCTION public.caller_is_privileged_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_is_privileged_role() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.caller_meets_mfa_requirement()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text := COALESCE(auth.role(), '');
    v_enabled boolean;
BEGIN
    IF v_role = 'service_role'
       OR (auth.uid() IS NULL AND v_role = '' AND session_user IN ('postgres', 'supabase_admin')) THEN
        RETURN true;
    END IF;

    IF NOT public.caller_is_privileged_role() THEN
        RETURN true;
    END IF;

    SELECT COALESCE((ps.value ->> 'enabled')::boolean, false)
      INTO v_enabled
      FROM public.platform_settings ps
     WHERE ps.key = 'security.require_mfa_privileged';

    IF NOT COALESCE(v_enabled, false) THEN
        RETURN true;
    END IF;

    RETURN COALESCE((auth.jwt() ->> 'aal') = 'aal2', false);
END;
$$;

REVOKE ALL ON FUNCTION public.caller_meets_mfa_requirement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_meets_mfa_requirement() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.assert_privileged_mfa()
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
    IF NOT public.caller_meets_mfa_requirement() THEN
        RAISE EXCEPTION 'Multi-factor authentication (TOTP aal2) is required for privileged actions'
            USING ERRCODE = '42501';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_privileged_mfa() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_privileged_mfa() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.caller_mfa_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text := COALESCE(auth.role(), '');
    v_aal text;
    v_is_aal2 boolean;
    v_privileged boolean;
    v_enforced boolean;
    v_compliant boolean;
BEGIN
    IF v_role NOT IN ('authenticated', 'service_role') AND auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    v_aal := COALESCE(NULLIF(auth.jwt() ->> 'aal', ''), 'aal1');
    v_is_aal2 := (v_aal = 'aal2');
    v_privileged := public.caller_is_privileged_role();

    SELECT COALESCE((ps.value ->> 'enabled')::boolean, false)
      INTO v_enforced
      FROM public.platform_settings ps
     WHERE ps.key = 'security.require_mfa_privileged';
    v_enforced := COALESCE(v_enforced, false);

    v_compliant := (NOT v_privileged) OR (NOT v_enforced) OR v_is_aal2;

    RETURN jsonb_build_object(
        'aal', v_aal,
        'is_aal2', v_is_aal2,
        'is_privileged', v_privileged,
        'enforcement_enabled', v_enforced,
        'compliant', v_compliant
    );
END;
$$;

REVOKE ALL ON FUNCTION public.caller_mfa_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_mfa_status() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.platform_set_mfa_enforcement(p_enabled boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT COALESCE(public.caller_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'platform_set_mfa_enforcement: MasterAdmin only' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.platform_settings (key, value, updated_by, updated_at)
    VALUES (
        'security.require_mfa_privileged',
        jsonb_build_object('enabled', COALESCE(p_enabled, false)),
        auth.uid(),
        now()
    )
    ON CONFLICT (key) DO UPDATE
        SET value = EXCLUDED.value,
            updated_by = EXCLUDED.updated_by,
            updated_at = EXCLUDED.updated_at;

    RETURN public.caller_mfa_status();
END;
$$;

REVOKE ALL ON FUNCTION public.platform_set_mfa_enforcement(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_set_mfa_enforcement(boolean) TO authenticated, service_role;

-- ── 3. Wire MFA enforcement check into high-risk secret management RPCs ─────

CREATE OR REPLACE FUNCTION public.platform_set_secret(p_name text, p_ciphertext text, p_last4 text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_old text;
BEGIN
    IF NOT COALESCE(public.caller_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'platform_set_secret: MasterAdmin only' USING ERRCODE = '42501';
    END IF;
    PERFORM public.assert_privileged_mfa();

    SELECT last4 INTO v_old FROM public.platform_secrets WHERE name = p_name;
    INSERT INTO public.platform_secrets (name, ciphertext, last4, updated_by, updated_at)
    VALUES (p_name, p_ciphertext, p_last4, auth.uid(), now())
    ON CONFLICT (name) DO UPDATE
        SET ciphertext = EXCLUDED.ciphertext, last4 = EXCLUDED.last4,
            updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
    INSERT INTO public.platform_audit_log (actor_id, actor_role, entity, entity_key, action, before, after)
    VALUES (auth.uid(), coalesce(nullif(auth.role(), ''), session_user), 'platform_secrets', p_name,
            CASE WHEN v_old IS NULL THEN 'created' ELSE 'updated' END,
            CASE WHEN v_old IS NOT NULL THEN jsonb_build_object('last4', v_old) END,
            jsonb_build_object('last4', p_last4));
END;
$$;

REVOKE ALL ON FUNCTION public.platform_set_secret(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_set_secret(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_clear_secret(p_name text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_old text;
BEGIN
    IF NOT COALESCE(public.caller_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'platform_clear_secret: MasterAdmin only' USING ERRCODE = '42501';
    END IF;
    PERFORM public.assert_privileged_mfa();

    DELETE FROM public.platform_secrets WHERE name = p_name RETURNING last4 INTO v_old;
    IF v_old IS NOT NULL THEN
        INSERT INTO public.platform_audit_log (actor_id, actor_role, entity, entity_key, action, before, after)
        VALUES (auth.uid(), coalesce(nullif(auth.role(), ''), session_user), 'platform_secrets', p_name,
                'deleted', jsonb_build_object('last4', v_old), NULL);
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.platform_clear_secret(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_clear_secret(text) TO authenticated;
