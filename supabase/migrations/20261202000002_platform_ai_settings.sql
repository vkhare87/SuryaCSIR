-- 20261202000002_platform_ai_settings
-- Master Admin control plane, milestone 2: which AI model each use runs on, and
-- the API keys for hosted models.
--
-- platform_settings  plain settings, e.g. 'llm.ask' = {provider, model, base_url}.
--                    MasterAdmin writes, admins read; every change is logged.
-- platform_secrets   API keys, encrypted by the Ask SURYA service (Fernet) with a
--                    key that lives only in the server env (SURYA_SECRETS_KEY).
--                    The database never sees a plain key and no client can read
--                    the table; the functions below are the only door.
--
-- Trade-off (agreed in the M2 plan): the Ask SURYA service holds no service key, so
-- it reads the encrypted key as the asking user, through platform_llm_config(). That
-- returns ciphertext only to callers already allowed to use Ask SURYA or the import
-- mapper, and ciphertext is useless without the server's key.
--
-- Tests: scripts/db/platformAi.db.test.ts.

CREATE TABLE IF NOT EXISTS public.platform_settings (
    key         text PRIMARY KEY CHECK (key ~ '^[a-z]+\.[a-z_]+$'),
    value       jsonb NOT NULL,
    updated_by  uuid DEFAULT auth.uid(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_settings FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.platform_settings TO authenticated;
GRANT SELECT ON TABLE public.platform_settings TO service_role;

CREATE POLICY platform_settings_select ON public.platform_settings FOR SELECT TO authenticated
    USING (caller_has_role('MasterAdmin') OR caller_has_role('SystemAdmin'));
CREATE POLICY platform_settings_insert ON public.platform_settings FOR INSERT TO authenticated
    WITH CHECK (caller_has_role('MasterAdmin'));
CREATE POLICY platform_settings_update ON public.platform_settings FOR UPDATE TO authenticated
    USING (caller_has_role('MasterAdmin')) WITH CHECK (caller_has_role('MasterAdmin'));
CREATE POLICY platform_settings_delete ON public.platform_settings FOR DELETE TO authenticated
    USING (caller_has_role('MasterAdmin'));

CREATE TRIGGER platform_settings_updated_at BEFORE UPDATE ON public.platform_settings
    FOR EACH ROW EXECUTE FUNCTION public.pms_set_updated_at();
CREATE TRIGGER platform_settings_platform_audit
    AFTER INSERT OR UPDATE OR DELETE ON public.platform_settings
    FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('key');

CREATE TABLE IF NOT EXISTS public.platform_secrets (
    name        text PRIMARY KEY CHECK (name ~ '^[a-z]+\.[a-z_]+$'),
    ciphertext  text NOT NULL,
    last4       text NOT NULL CHECK (length(last4) <= 4),
    updated_by  uuid,
    updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.platform_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_secrets FROM PUBLIC, anon, authenticated, service_role;
-- No policies and no grants on purpose: only the SECURITY DEFINER functions below.

-- Gate for the Ask SURYA admin endpoints (rag/api.py _scoped needs a no-arg RPC).
CREATE OR REPLACE FUNCTION public.caller_is_master_admin()
RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT public.caller_has_role('MasterAdmin');
$$;
REVOKE ALL ON FUNCTION public.caller_is_master_admin() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.caller_is_master_admin() TO authenticated;

-- Called by the Ask SURYA service with the admin's own token, after it encrypted
-- the key. The log keeps the last four characters only, never the ciphertext.
CREATE OR REPLACE FUNCTION public.platform_set_secret(p_name text, p_ciphertext text, p_last4 text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_old text;
BEGIN
    IF NOT COALESCE(caller_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'platform_set_secret: MasterAdmin only' USING ERRCODE = '42501';
    END IF;
    SELECT last4 INTO v_old FROM platform_secrets WHERE name = p_name;
    INSERT INTO platform_secrets (name, ciphertext, last4, updated_by, updated_at)
    VALUES (p_name, p_ciphertext, p_last4, auth.uid(), now())
    ON CONFLICT (name) DO UPDATE
        SET ciphertext = EXCLUDED.ciphertext, last4 = EXCLUDED.last4,
            updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
    INSERT INTO platform_audit_log (actor_id, actor_role, entity, entity_key, action, before, after)
    VALUES (auth.uid(), coalesce(nullif(auth.role(), ''), session_user), 'platform_secrets', p_name,
            CASE WHEN v_old IS NULL THEN 'created' ELSE 'updated' END,
            CASE WHEN v_old IS NOT NULL THEN jsonb_build_object('last4', v_old) END,
            jsonb_build_object('last4', p_last4));
END;
$$;
REVOKE ALL ON FUNCTION public.platform_set_secret(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_set_secret(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_clear_secret(p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_old text;
BEGIN
    IF NOT COALESCE(caller_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'platform_clear_secret: MasterAdmin only' USING ERRCODE = '42501';
    END IF;
    DELETE FROM platform_secrets WHERE name = p_name RETURNING last4 INTO v_old;
    IF v_old IS NOT NULL THEN
        INSERT INTO platform_audit_log (actor_id, actor_role, entity, entity_key, action, before, after)
        VALUES (auth.uid(), coalesce(nullif(auth.role(), ''), session_user), 'platform_secrets', p_name,
                'deleted', jsonb_build_object('last4', v_old), NULL);
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_clear_secret(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_clear_secret(text) TO authenticated;

-- What the admin screen may show: the name, ****last4, and when.
CREATE OR REPLACE FUNCTION public.platform_secret_status()
RETURNS TABLE (name text, last4 text, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NOT COALESCE(caller_has_role('MasterAdmin') OR caller_has_role('SystemAdmin'), false) THEN
        RAISE EXCEPTION 'platform_secret_status: MasterAdmin or SystemAdmin only' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY SELECT s.name, s.last4, s.updated_at FROM platform_secrets s ORDER BY s.name;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_secret_status() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_secret_status() TO authenticated;

-- The model for one use ('ask' or 'ingest'), for the Ask SURYA service and the
-- worker. NULL when the Control Plane has nothing set: the caller falls back to env.
CREATE OR REPLACE FUNCTION public.platform_llm_config(p_use text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_setting jsonb;
BEGIN
    IF NOT COALESCE(auth.role() = 'service_role' OR can_use_ask_surya() OR caller_is_admin(), false) THEN
        RAISE EXCEPTION 'platform_llm_config: not allowed' USING ERRCODE = '42501';
    END IF;
    SELECT value INTO v_setting FROM platform_settings WHERE key = 'llm.' || p_use;
    IF v_setting IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN v_setting || jsonb_build_object('api_key_ciphertext',
        (SELECT ciphertext FROM platform_secrets WHERE name = 'llm.' || (v_setting ->> 'provider')));
END;
$$;
REVOKE ALL ON FUNCTION public.platform_llm_config(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_llm_config(text) TO authenticated, service_role;
