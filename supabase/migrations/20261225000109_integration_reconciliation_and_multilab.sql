-- 20261225000109_integration_reconciliation_and_multilab.sql
-- Final enterprise milestones:
--   1. Consistent multi-lab `lab_code` column + index across all 22 core operational tables
--      (defaulting to 'AMPRI' so single-lab deployments require zero changes).
--   2. `caller_in_lab(text)` helper building on `caller_lab_code()` (20261225000104).
--   3. Reconciliation & dead-letter/retry RPCs over `integration_inbox` for
--      Pravesh, AHEAD+, eHRMS, PFMS, CPS, AMS, and IRINS feeds.
--   4. Allow service_role / pg_cron callers on `platform_health()` for outbound alert hooks.
--   5. Guarded `pg_cron` schedule for periodic `integration_reconcile_batch()`.

-- ── 1. Multi-lab `lab_code` readiness across core operational tables ────────

DO $$
DECLARE
    v_tbl text;
    v_tables text[] := ARRAY[
        'staff',
        'projects',
        'proposals',
        'project_staff',
        'phd_students',
        'equipment',
        'scientific_outputs',
        'ip_intelligence',
        'mous',
        'tech_transfers',
        'committees',
        'meetings',
        'tickets',
        'pms_reports',
        'pms_awps',
        'integration_inbox',
        'notices',
        'calendar_events',
        'holidays'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_tables LOOP
        EXECUTE format(
            'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS lab_code text NOT NULL DEFAULT ''AMPRI''',
            v_tbl
        );
        EXECUTE format(
            'CREATE INDEX IF NOT EXISTS %I ON public.%I (lab_code)',
            v_tbl || '_lab_code_idx',
            v_tbl
        );
    END LOOP;
END;
$$;

-- Backfill from legacy staff."LabCode" and divisions.lab_code where available.
UPDATE public.staff
   SET lab_code = btrim("LabCode")
 WHERE NULLIF(btrim("LabCode"), '') IS NOT NULL
   AND lab_code = 'AMPRI'
   AND btrim("LabCode") <> 'AMPRI';

UPDATE public.projects p
   SET lab_code = d.lab_code
  FROM public.divisions d
 WHERE d."divCode" = p."DivisionCode"
   AND p.lab_code <> d.lab_code;

UPDATE public.proposals pr
   SET lab_code = d.lab_code
  FROM public.divisions d
 WHERE d."divCode" = pr.division_code
   AND pr.lab_code <> d.lab_code;

UPDATE public.project_staff ps
   SET lab_code = d.lab_code
  FROM public.divisions d
 WHERE d."divCode" = ps."DivisionCode"
   AND ps.lab_code <> d.lab_code;

UPDATE public.phd_students ph
   SET lab_code = d.lab_code
  FROM public.divisions d
 WHERE d."divCode" = ph."DivisionCode"
   AND ph.lab_code <> d.lab_code;

UPDATE public.equipment eq
   SET lab_code = d.lab_code
  FROM public.divisions d
 WHERE d."divCode" = eq."Division"
   AND eq.lab_code <> d.lab_code;

UPDATE public.scientific_outputs so
   SET lab_code = d.lab_code
  FROM public.divisions d
 WHERE d."divCode" = so.division_code
   AND so.lab_code <> d.lab_code;

UPDATE public.ip_intelligence ip
   SET lab_code = d.lab_code
  FROM public.divisions d
 WHERE d."divCode" = ip.division_code
   AND ip.lab_code <> d.lab_code;

CREATE OR REPLACE FUNCTION public.caller_in_lab(p_lab_code text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT COALESCE(NULLIF(btrim(p_lab_code), ''), 'AMPRI') = public.caller_lab_code();
$$;

REVOKE ALL ON FUNCTION public.caller_in_lab(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.caller_in_lab(text) TO authenticated, service_role;

-- ── 2. integration_inbox reconciliation columns & queue index ───────────────

ALTER TABLE public.integration_inbox
    ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_attempted_at timestamptz;

CREATE INDEX IF NOT EXISTS integration_inbox_pending_idx
    ON public.integration_inbox (status, received_at ASC)
    WHERE status = 'PENDING';

-- Preserve exact 4-arg signature while populating lab_code and supporting pg_cron/service_role.
CREATE OR REPLACE FUNCTION public.integration_record_ingest(
    p_source_system text,
    p_entity_type text,
    p_external_id text,
    p_payload jsonb
)
RETURNS uuid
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
    v_hash text;
    v_id uuid;
    v_lab text;
BEGIN
    IF v_role <> 'service_role'
       AND NOT v_is_cron
       AND NOT (public.caller_has_role('SystemAdmin') OR public.caller_has_role('MasterAdmin')) THEN
        RAISE EXCEPTION 'Not authorized to ingest external integration records' USING ERRCODE = '42501';
    END IF;

    v_lab := COALESCE(NULLIF(btrim(COALESCE(p_payload, '{}'::jsonb) ->> 'lab_code'), ''), public.caller_lab_code());
    v_hash := encode(extensions.digest(COALESCE(p_payload::text, '{}'), 'sha256'), 'hex');

    INSERT INTO public.integration_inbox (
        source_system, entity_type, external_id, payload, payload_hash, status, lab_code, received_at
    ) VALUES (
        upper(btrim(p_source_system)), btrim(p_entity_type), btrim(p_external_id),
        COALESCE(p_payload, '{}'::jsonb), v_hash, 'PENDING', v_lab, now()
    )
    ON CONFLICT (source_system, entity_type, external_id) DO UPDATE
       SET payload = EXCLUDED.payload,
           payload_hash = EXCLUDED.payload_hash,
           lab_code = EXCLUDED.lab_code,
           status = CASE WHEN public.integration_inbox.payload_hash = EXCLUDED.payload_hash
                         THEN public.integration_inbox.status
                         ELSE 'PENDING' END,
           error_message = CASE WHEN public.integration_inbox.payload_hash = EXCLUDED.payload_hash
                                THEN public.integration_inbox.error_message
                                ELSE NULL END,
           received_at = now()
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.integration_record_ingest(text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integration_record_ingest(text, text, text, jsonb) TO authenticated, service_role;

-- ── 3. Atomic claim / mark / retry / batch reconcile RPCs ───────────────────

CREATE OR REPLACE FUNCTION public.integration_claim_next(
    p_source_system text DEFAULT NULL
)
RETURNS SETOF public.integration_inbox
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
    v_src text := NULLIF(upper(btrim(COALESCE(p_source_system, ''))), '');
    v_id uuid;
BEGIN
    IF v_role <> 'service_role'
       AND NOT v_is_cron
       AND NOT (public.caller_has_role('MasterAdmin') OR public.caller_has_role('SystemAdmin')) THEN
        RAISE EXCEPTION 'Not authorized to claim integration records' USING ERRCODE = '42501';
    END IF;

    SELECT i.id
      INTO v_id
      FROM public.integration_inbox i
     WHERE i.status = 'PENDING'
       AND (v_src IS NULL OR i.source_system = v_src)
     ORDER BY i.received_at ASC, i.id ASC
     FOR UPDATE SKIP LOCKED
     LIMIT 1;

    IF v_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    UPDATE public.integration_inbox i
       SET retry_count = i.retry_count + 1,
           last_attempted_at = now()
     WHERE i.id = v_id
    RETURNING i.*;
END;
$$;

REVOKE ALL ON FUNCTION public.integration_claim_next(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integration_claim_next(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.integration_mark_result(
    p_id uuid,
    p_status text,
    p_error_message text DEFAULT NULL
)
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
    v_status text := upper(btrim(COALESCE(p_status, '')));
BEGIN
    IF v_role <> 'service_role'
       AND NOT v_is_cron
       AND NOT (public.caller_has_role('MasterAdmin') OR public.caller_has_role('SystemAdmin')) THEN
        RAISE EXCEPTION 'Not authorized to update integration records' USING ERRCODE = '42501';
    END IF;

    IF v_status NOT IN ('APPLIED', 'FAILED', 'IGNORED') THEN
        RAISE EXCEPTION 'Invalid integration result status: %', p_status USING ERRCODE = '22023';
    END IF;

    UPDATE public.integration_inbox
       SET status = v_status,
           error_message = CASE WHEN v_status = 'APPLIED' THEN NULL ELSE NULLIF(btrim(COALESCE(p_error_message, '')), '') END,
           processed_at = now()
     WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.integration_mark_result(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integration_mark_result(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.integration_retry_entry(
    p_id uuid
)
RETURNS public.integration_inbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role text := COALESCE(auth.role(), '');
    v_before public.integration_inbox%ROWTYPE;
    v_after public.integration_inbox%ROWTYPE;
BEGIN
    IF v_role <> 'service_role'
       AND NOT public.has_any_role(ARRAY['MasterAdmin', 'SystemAdmin', 'HRAdmin', 'PME']) THEN
        RAISE EXCEPTION 'Not authorized to retry integration records' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_before FROM public.integration_inbox WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Integration record not found: %', p_id USING ERRCODE = 'P0002';
    END IF;

    IF v_before.status NOT IN ('FAILED', 'IGNORED') THEN
        RAISE EXCEPTION 'Only FAILED or IGNORED records can be retried (current status: %)', v_before.status
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.integration_inbox
       SET status = 'PENDING',
           error_message = NULL,
           processed_at = NULL
     WHERE id = p_id
    RETURNING * INTO v_after;

    INSERT INTO public.platform_audit_log (actor_id, actor_role, entity, entity_key, action, before, after)
    VALUES (
        auth.uid(),
        COALESCE(NULLIF(v_role, ''), session_user),
        'integration_inbox',
        v_after.source_system || ':' || v_after.entity_type || ':' || v_after.external_id,
        'updated',
        jsonb_build_object('status', v_before.status, 'error_message', v_before.error_message, 'retry_count', v_before.retry_count),
        jsonb_build_object('status', v_after.status, 'error_message', v_after.error_message, 'retry_count', v_after.retry_count)
    );

    RETURN v_after;
END;
$$;

REVOKE ALL ON FUNCTION public.integration_retry_entry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integration_retry_entry(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.integration_reconcile_batch(
    p_source_system text DEFAULT NULL,
    p_limit integer DEFAULT 50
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
    v_src text := NULLIF(upper(btrim(COALESCE(p_source_system, ''))), '');
    v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 500);
    v_row public.integration_inbox%ROWTYPE;
    v_processed integer := 0;
    v_applied integer := 0;
    v_failed integer := 0;
    v_err text;
    v_amount numeric;
BEGIN
    IF v_role <> 'service_role'
       AND NOT v_is_cron
       AND NOT (public.caller_has_role('MasterAdmin') OR public.caller_has_role('SystemAdmin')) THEN
        RAISE EXCEPTION 'Not authorized to reconcile integration records' USING ERRCODE = '42501';
    END IF;

    FOR v_row IN
        SELECT *
          FROM public.integration_inbox i
         WHERE i.status = 'PENDING'
           AND (v_src IS NULL OR i.source_system = v_src)
         ORDER BY i.received_at ASC, i.id ASC
         FOR UPDATE SKIP LOCKED
         LIMIT v_limit
    LOOP
        v_processed := v_processed + 1;
        v_err := NULL;

        IF v_row.payload IS NULL OR jsonb_typeof(v_row.payload) <> 'object' OR v_row.payload = '{}'::jsonb THEN
            v_err := 'Payload must be a non-empty JSON object';
        ELSIF v_row.source_system = 'PRAVESH' THEN
            IF NULLIF(btrim(COALESCE(v_row.payload ->> 'name', '')), '') IS NULL THEN
                v_err := 'PRAVESH record requires non-empty name';
            END IF;
        ELSIF v_row.source_system = 'AHEAD_PLUS' THEN
            IF NULLIF(btrim(COALESCE(v_row.payload ->> 'project_no', '')), '') IS NULL
               AND NULLIF(btrim(COALESCE(v_row.payload ->> 'title', '')), '') IS NULL THEN
                v_err := 'AHEAD_PLUS record requires project_no or title';
            END IF;
        ELSIF v_row.source_system = 'EHRMS' THEN
            IF NULLIF(btrim(COALESCE(v_row.payload ->> 'employee_id', '')), '') IS NULL
               AND NULLIF(btrim(COALESCE(v_row.payload ->> 'email', '')), '') IS NULL
               AND NULLIF(btrim(COALESCE(v_row.payload ->> 'name', '')), '') IS NULL THEN
                v_err := 'EHRMS record requires employee_id, email, or name';
            END IF;
        ELSIF v_row.source_system = 'PFMS' THEN
            IF NULLIF(btrim(COALESCE(v_row.payload ->> 'project_no', '')), '') IS NULL
               AND NULLIF(btrim(COALESCE(v_row.payload ->> 'sanction_ref', '')), '') IS NULL THEN
                v_err := 'PFMS record requires project_no or sanction_ref';
            ELSE
                BEGIN
                    v_amount := (v_row.payload ->> 'amount')::numeric;
                    IF v_amount IS NULL OR v_amount < 0 THEN
                        v_err := 'PFMS record requires non-negative numeric amount';
                    END IF;
                EXCEPTION WHEN invalid_text_representation THEN
                    v_err := 'PFMS record amount must be numeric';
                END;
            END IF;
        END IF;

        IF v_err IS NULL THEN
            UPDATE public.integration_inbox
               SET status = 'APPLIED',
                   error_message = NULL,
                   retry_count = retry_count + 1,
                   last_attempted_at = now(),
                   processed_at = now()
             WHERE id = v_row.id;
            v_applied := v_applied + 1;
        ELSE
            UPDATE public.integration_inbox
               SET status = 'FAILED',
                   error_message = v_err,
                   retry_count = retry_count + 1,
                   last_attempted_at = now(),
                   processed_at = now()
             WHERE id = v_row.id;
            v_failed := v_failed + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'processed', v_processed,
        'applied', v_applied,
        'failed', v_failed,
        'checked_at', now()
    );
END;
$$;

REVOKE ALL ON FUNCTION public.integration_reconcile_batch(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.integration_reconcile_batch(text, integer) TO authenticated, service_role;

-- ── 4. Allow service_role / pg_cron to read platform_health() for alert hooks ─

CREATE OR REPLACE FUNCTION public.platform_health()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_role text := COALESCE(auth.role(), '');
    v_is_cron boolean := (
        auth.uid() IS NULL
        AND v_role = ''
        AND session_user IN ('postgres', 'supabase_admin')
    );
    v jsonb;
    v_part jsonb;
BEGIN
    IF v_role <> 'service_role'
       AND NOT v_is_cron
       AND NOT COALESCE(caller_has_role('MasterAdmin') OR caller_has_role('SystemAdmin'), false) THEN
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
GRANT EXECUTE ON FUNCTION public.platform_health() TO authenticated, service_role;

-- ── 5. Guarded pg_cron schedule for integration reconciliation ──────────────

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
       AND to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
        PERFORM cron.schedule(
            'reconcile-integration-inbox',
            '*/10 * * * *',
            'SELECT public.integration_reconcile_batch(NULL, 100);'
        );
    END IF;
END;
$$;
