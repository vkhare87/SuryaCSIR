-- 20261202000001_platform_audit_health
-- Master Admin control plane, milestone 1.
--
-- 1. platform_audit_log: who changed which access setting, with the row before
--    and after. Covers feature flags, per-user feature grants, role grants and
--    CSIR rules. The older audit_log cannot hold these: its entity_id is a uuid
--    and these rows are keyed by text (feature_key, rule_key, user + role).
--    Append-only: no client may write it, nobody may update or delete it.
-- 2. platform_health(): live numbers for the Health tab (database size,
--    migrations, RLS coverage, storage, scheduled jobs). Replaces fixed text.
--
-- Tests: scripts/db/platformAudit.db.test.ts.

CREATE TABLE IF NOT EXISTS public.platform_audit_log (
    id          bigserial PRIMARY KEY,
    actor_id    uuid,                -- auth.uid(); NULL for server scripts and jobs
    actor_role  text NOT NULL,       -- JWT role, or the database role for scripts
    entity      text NOT NULL,       -- table name
    entity_key  text NOT NULL,
    action      text NOT NULL CHECK (action IN ('created', 'updated', 'deleted')),
    before      jsonb,
    after       jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_audit_log_created_idx ON public.platform_audit_log (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS platform_audit_log_entity_idx ON public.platform_audit_log (entity, entity_key);

ALTER TABLE public.platform_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_audit_log FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.platform_audit_log_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.platform_audit_log TO authenticated, service_role;

CREATE POLICY platform_audit_log_select ON public.platform_audit_log
    FOR SELECT TO authenticated
    USING (caller_has_role('MasterAdmin') OR caller_has_role('SystemAdmin'));

-- The grants already stop clients; this also stops the table owner's scripts.
CREATE OR REPLACE FUNCTION public.platform_audit_log_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    RAISE EXCEPTION 'platform_audit_log is append-only' USING ERRCODE = '42501';
END;
$$;
REVOKE ALL ON FUNCTION public.platform_audit_log_immutable() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER platform_audit_log_no_change
    BEFORE UPDATE OR DELETE ON public.platform_audit_log
    FOR EACH ROW EXECUTE FUNCTION public.platform_audit_log_immutable();

-- Trigger arguments name the columns that make up entity_key.
CREATE OR REPLACE FUNCTION public.platform_audit_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_old jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
    v_new jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
    v_row jsonb := coalesce(v_new, v_old);
    v_key text;
BEGIN
    IF v_old IS NOT DISTINCT FROM v_new THEN
        RETURN NULL;
    END IF;
    SELECT string_agg(coalesce(v_row ->> c, ''), ':' ORDER BY i)
      INTO v_key
      FROM unnest(TG_ARGV) WITH ORDINALITY AS a(c, i);

    INSERT INTO public.platform_audit_log (actor_id, actor_role, entity, entity_key, action, before, after)
    VALUES (auth.uid(), coalesce(nullif(auth.role(), ''), session_user), TG_TABLE_NAME, v_key,
            CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'UPDATE' THEN 'updated' ELSE 'deleted' END,
            v_old, v_new);
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_audit_row() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER feature_controls_platform_audit
    AFTER INSERT OR UPDATE OR DELETE ON public.feature_controls
    FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('feature_key');
CREATE TRIGGER feature_grants_platform_audit
    AFTER INSERT OR UPDATE OR DELETE ON public.feature_grants
    FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('user_id', 'feature_key');
CREATE TRIGGER user_roles_platform_audit
    AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
    FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('user_id', 'role');
CREATE TRIGGER csir_rules_platform_audit
    AFTER INSERT OR UPDATE OR DELETE ON public.csir_rules
    FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('rule_key', 'effective_from');

-- Each optional part (migration table, pg_cron history) is read only if it
-- exists and is readable, so the function works on cloud, self-hosted and the
-- test database alike.
CREATE OR REPLACE FUNCTION public.platform_health()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v jsonb;
    v_part jsonb;
BEGIN
    IF NOT COALESCE(caller_has_role('MasterAdmin') OR caller_has_role('SystemAdmin'), false) THEN
        RAISE EXCEPTION 'platform_health: MasterAdmin or SystemAdmin only' USING ERRCODE = '42501';
    END IF;

    v := jsonb_build_object(
        'checked_at',       now(),
        'postgres_version', current_setting('server_version'),
        'db_size_bytes',    pg_database_size(current_database()),
        'users',            (SELECT count(*) FROM auth.users),
        'tables',           (SELECT count(*) FROM pg_class
                              WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')),
        'tables_without_rls', (SELECT coalesce(jsonb_agg(relname ORDER BY relname), '[]') FROM pg_class
                              WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
                                AND NOT relrowsecurity),
        'policies',         (SELECT count(*) FROM pg_policies WHERE schemaname = 'public'),
        'storage',          (SELECT coalesce(jsonb_agg(jsonb_build_object(
                                 'bucket', b.id, 'objects', s.n, 'bytes', s.bytes) ORDER BY b.id), '[]')
                               FROM storage.buckets b
                               CROSS JOIN LATERAL (
                                   SELECT count(o.id) n, coalesce(sum((o.metadata ->> 'size')::bigint), 0) bytes
                                     FROM storage.objects o WHERE o.bucket_id = b.id) s)
    );

    v_part := NULL;
    IF to_regclass('supabase_migrations.schema_migrations') IS NOT NULL THEN
        BEGIN
            EXECUTE 'SELECT jsonb_build_object(''applied'', count(*), ''latest'', max(version))
                       FROM supabase_migrations.schema_migrations' INTO v_part;
        EXCEPTION WHEN insufficient_privilege THEN v_part := NULL;
        END;
    END IF;
    v := v || jsonb_build_object('migrations', v_part);

    v_part := NULL;
    IF to_regclass('cron.job_run_details') IS NOT NULL THEN
        BEGIN
            EXECUTE 'SELECT coalesce(jsonb_agg(jsonb_build_object(
                         ''job'', j.jobname, ''schedule'', j.schedule,
                         ''last_status'', r.status, ''last_run'', r.start_time) ORDER BY j.jobname), ''[]'')
                       FROM cron.job j
                       LEFT JOIN LATERAL (SELECT status, start_time FROM cron.job_run_details d
                                           WHERE d.jobid = j.jobid ORDER BY start_time DESC LIMIT 1) r ON true'
               INTO v_part;
        EXCEPTION WHEN insufficient_privilege THEN v_part := NULL;
        END;
    END IF;
    RETURN v || jsonb_build_object('jobs', v_part);
END;
$$;
REVOKE ALL ON FUNCTION public.platform_health() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.platform_health() TO authenticated;
