-- 20261225000107_cron_and_log_retention.sql
-- Production database automation and 5-10 year CSIR audit-defensible log archival:
--   1. Harden refresh_analytics_views() so pg_cron background sessions run cleanly
--      alongside service_role, MasterAdmin, and SystemAdmin.
--   2. Create partitioned archive tables in public (yearly child partitions in archive schema)
--      for platform_audit_log, pms_audit_logs, and notifications, all RLS-protected and
--      immutable against UPDATE/DELETE.
--   3. Provide archive_operational_logs() for safe, idempotent, non-destructive archival
--      (audit tables are never deleted from; closed notifications are only pruned when opted in).
--   4. Guarded pg_cron scheduling (no-op in PGlite/local environments without pg_cron).

-- ── 1. refresh_analytics_views() hardened for pg_cron ───────────────────────

CREATE OR REPLACE FUNCTION public.refresh_analytics_views()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text := COALESCE(auth.role(), '');
    v_is_cron boolean := (
        auth.uid() IS NULL
        AND v_role = ''
        AND session_user IN ('postgres', 'supabase_admin')
    );
BEGIN
    IF v_role <> 'service_role'
       AND NOT v_is_cron
       AND NOT (public.caller_has_role('MasterAdmin') OR public.caller_has_role('SystemAdmin')) THEN
        RAISE EXCEPTION 'Not authorized to refresh analytics views' USING ERRCODE = '42501';
    END IF;

    REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_division_metrics;
    REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_portfolio_health;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_analytics_views() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_analytics_views() TO authenticated, service_role;

-- ── 2. Archive schema & immutability guard ──────────────────────────────────

CREATE SCHEMA IF NOT EXISTS archive;
REVOKE ALL ON SCHEMA archive FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA archive TO service_role;

CREATE OR REPLACE FUNCTION public.archive_table_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    RAISE EXCEPTION 'archive tables are append-only' USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.archive_table_immutable() FROM PUBLIC, anon, authenticated, service_role;

-- ── 3. Partitioned archive tables (yearly partitions 2025..2036 + default) ──

CREATE TABLE IF NOT EXISTS public.platform_audit_log_archive (
    id          bigint NOT NULL,
    actor_id    uuid,
    actor_role  text NOT NULL,
    entity      text NOT NULL,
    entity_key  text NOT NULL,
    action      text NOT NULL,
    before      jsonb,
    after       jsonb,
    created_at  timestamptz NOT NULL,
    archived_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (created_at, id)
) PARTITION BY RANGE (created_at);

CREATE TABLE IF NOT EXISTS public.pms_audit_logs_archive (
    id          uuid NOT NULL,
    user_id     uuid NOT NULL,
    action      text NOT NULL,
    entity_type text NOT NULL,
    entity_id   uuid NOT NULL,
    details     jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL,
    archived_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (created_at, id)
) PARTITION BY RANGE (created_at);

CREATE TABLE IF NOT EXISTS public.notifications_archive (
    id              uuid NOT NULL,
    user_id         uuid NOT NULL,
    kind            text NOT NULL,
    severity        text NOT NULL,
    title           text NOT NULL,
    body            text NOT NULL,
    link            text,
    source          text NOT NULL,
    dedupe_key      text NOT NULL,
    status          text NOT NULL,
    proposed_action jsonb,
    created_at      timestamptz NOT NULL,
    updated_at      timestamptz NOT NULL,
    rule_version    smallint NOT NULL DEFAULT 1,
    archived_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (created_at, id)
) PARTITION BY RANGE (created_at);

ALTER TABLE public.platform_audit_log_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_audit_log_archive FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.platform_audit_log_archive TO authenticated, service_role;

DROP POLICY IF EXISTS platform_audit_log_archive_select ON public.platform_audit_log_archive;
CREATE POLICY platform_audit_log_archive_select ON public.platform_audit_log_archive
    FOR SELECT TO authenticated
    USING (public.caller_has_role('MasterAdmin') OR public.caller_has_role('SystemAdmin'));

DROP TRIGGER IF EXISTS platform_audit_log_archive_no_change ON public.platform_audit_log_archive;
CREATE TRIGGER platform_audit_log_archive_no_change
    BEFORE UPDATE OR DELETE ON public.platform_audit_log_archive
    FOR EACH ROW EXECUTE FUNCTION public.archive_table_immutable();

ALTER TABLE public.pms_audit_logs_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pms_audit_logs_archive FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.pms_audit_logs_archive TO authenticated, service_role;

DROP POLICY IF EXISTS pms_audit_logs_archive_select ON public.pms_audit_logs_archive;
CREATE POLICY pms_audit_logs_archive_select ON public.pms_audit_logs_archive
    FOR SELECT TO authenticated
    USING (
        public.user_has_role('HRAdmin')
        OR public.user_has_role('SystemAdmin')
        OR public.user_has_role('MasterAdmin')
    );

DROP TRIGGER IF EXISTS pms_audit_logs_archive_no_change ON public.pms_audit_logs_archive;
CREATE TRIGGER pms_audit_logs_archive_no_change
    BEFORE UPDATE OR DELETE ON public.pms_audit_logs_archive
    FOR EACH ROW EXECUTE FUNCTION public.archive_table_immutable();

ALTER TABLE public.notifications_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notifications_archive FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.notifications_archive TO authenticated, service_role;

DROP POLICY IF EXISTS notifications_archive_select ON public.notifications_archive;
CREATE POLICY notifications_archive_select ON public.notifications_archive
    FOR SELECT TO authenticated
    USING (
        user_id = (SELECT auth.uid())
        OR public.caller_has_role('MasterAdmin')
        OR public.caller_has_role('SystemAdmin')
    );

DROP TRIGGER IF EXISTS notifications_archive_no_change ON public.notifications_archive;
CREATE TRIGGER notifications_archive_no_change
    BEFORE UPDATE OR DELETE ON public.notifications_archive
    FOR EACH ROW EXECUTE FUNCTION public.archive_table_immutable();

-- Create yearly partitions 2025..2036 + default partition in archive schema,
-- locking down RLS and direct privileges on every child partition.
DO $$
DECLARE
    v_tbl text;
    v_year int;
    v_part text;
    v_start text;
    v_end text;
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY['platform_audit_log_archive', 'pms_audit_logs_archive', 'notifications_archive'] LOOP
        FOR v_year IN 2025..2036 LOOP
            v_part := format('%s_y%s', v_tbl, v_year);
            v_start := format('%s-01-01 00:00:00+00', v_year);
            v_end := format('%s-01-01 00:00:00+00', v_year + 1);
            EXECUTE format(
                'CREATE TABLE IF NOT EXISTS archive.%I PARTITION OF public.%I FOR VALUES FROM (%L) TO (%L)',
                v_part, v_tbl, v_start, v_end
            );
            EXECUTE format('ALTER TABLE archive.%I ENABLE ROW LEVEL SECURITY', v_part);
            EXECUTE format('REVOKE ALL ON TABLE archive.%I FROM PUBLIC, anon, authenticated', v_part);
        END LOOP;

        v_part := format('%s_default', v_tbl);
        EXECUTE format(
            'CREATE TABLE IF NOT EXISTS archive.%I PARTITION OF public.%I DEFAULT',
            v_part, v_tbl
        );
        EXECUTE format('ALTER TABLE archive.%I ENABLE ROW LEVEL SECURITY', v_part);
        EXECUTE format('REVOKE ALL ON TABLE archive.%I FROM PUBLIC, anon, authenticated', v_part);
    END LOOP;
END;
$$;

-- ── 4. Safe non-destructive archival helper ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.archive_operational_logs(
    p_audit_older_than interval DEFAULT interval '1 year',
    p_notifications_older_than interval DEFAULT interval '180 days',
    p_prune_notifications boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text := COALESCE(auth.role(), '');
    v_is_cron boolean := (
        auth.uid() IS NULL
        AND v_role = ''
        AND session_user IN ('postgres', 'supabase_admin')
    );
    v_audit_cutoff timestamptz := now() - p_audit_older_than;
    v_notif_cutoff timestamptz := now() - p_notifications_older_than;
    v_plat_copied bigint := 0;
    v_pms_copied bigint := 0;
    v_notif_copied bigint := 0;
    v_notif_pruned bigint := 0;
BEGIN
    IF v_role <> 'service_role'
       AND NOT v_is_cron
       AND NOT (public.caller_has_role('MasterAdmin') OR public.caller_has_role('SystemAdmin')) THEN
        RAISE EXCEPTION 'Not authorized to archive operational logs' USING ERRCODE = '42501';
    END IF;

    -- Non-destructive copy for immutable audit tables (never delete from hot audit tables).
    INSERT INTO public.platform_audit_log_archive (
        id, actor_id, actor_role, entity, entity_key, action, before, after, created_at
    )
    SELECT l.id, l.actor_id, l.actor_role, l.entity, l.entity_key, l.action, l.before, l.after, l.created_at
      FROM public.platform_audit_log l
     WHERE l.created_at < v_audit_cutoff
    ON CONFLICT (created_at, id) DO NOTHING;
    GET DIAGNOSTICS v_plat_copied = ROW_COUNT;

    INSERT INTO public.pms_audit_logs_archive (
        id, user_id, action, entity_type, entity_id, details, created_at
    )
    SELECT l.id, l.user_id, l.action, l.entity_type, l.entity_id, l.details, l.created_at
      FROM public.pms_audit_logs l
     WHERE l.created_at < v_audit_cutoff
    ON CONFLICT (created_at, id) DO NOTHING;
    GET DIAGNOSTICS v_pms_copied = ROW_COUNT;

    -- Copy only closed (non-open) notifications older than the cutoff.
    INSERT INTO public.notifications_archive (
        id, user_id, kind, severity, title, body, link, source,
        dedupe_key, status, proposed_action, created_at, updated_at, rule_version
    )
    SELECT n.id, n.user_id, n.kind, n.severity, n.title, n.body, n.link, n.source,
           n.dedupe_key, n.status, n.proposed_action, n.created_at, n.updated_at, n.rule_version
      FROM public.notifications n
     WHERE n.status <> 'open'
       AND n.created_at < v_notif_cutoff
    ON CONFLICT (created_at, id) DO NOTHING;
    GET DIAGNOSTICS v_notif_copied = ROW_COUNT;

    -- Opt-in pruning strictly for closed notifications already verified in archive.
    IF COALESCE(p_prune_notifications, false) THEN
        DELETE FROM public.notifications n
         WHERE n.status <> 'open'
           AND n.created_at < v_notif_cutoff
           AND EXISTS (
               SELECT 1
                 FROM public.notifications_archive a
                WHERE a.created_at = n.created_at
                  AND a.id = n.id
           );
        GET DIAGNOSTICS v_notif_pruned = ROW_COUNT;
    END IF;

    RETURN jsonb_build_object(
        'archived_at', now(),
        'audit_cutoff', v_audit_cutoff,
        'notifications_cutoff', v_notif_cutoff,
        'platform_audit_copied', v_plat_copied,
        'pms_audit_copied', v_pms_copied,
        'notifications_copied', v_notif_copied,
        'notifications_pruned', v_notif_pruned
    );
END;
$$;

REVOKE ALL ON FUNCTION public.archive_operational_logs(interval, interval, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_operational_logs(interval, interval, boolean) TO authenticated, service_role;

-- ── 5. Guarded pg_cron schedules ────────────────────────────────────────────

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
       AND to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
        PERFORM cron.schedule(
            'refresh-analytics-views',
            '*/15 * * * *',
            'SELECT public.refresh_analytics_views();'
        );
        PERFORM cron.schedule(
            'archive-operational-logs',
            '0 3 1 * *',
            'SELECT public.archive_operational_logs(interval ''1 year'', interval ''180 days'', false);'
        );
    END IF;
END;
$$;
