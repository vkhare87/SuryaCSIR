-- 20261229000002_apar_bulk_and_proxy.sql
-- Phase 2 — APAR Usability, Bulk HR Operations & Audited Proxy Entry:
--   1. Add `entered_on_behalf_by` and `entered_on_behalf_note` on `apar_reports`
--      and record them in `apar_section_save()` when HR/MasterAdmin edits another
--      employee's DRAFT APAR.
--   2. Add bulk HR RPCs:
--      - `apar_bulk_initiate(p_cycle_id)`
--      - `apar_bulk_communicate(p_cycle_id)`
--      - `apar_bulk_finalize_expired(p_cycle_id)`

-- ── 1. Proxy / clerk entry columns ──────────────────────────────────────────

ALTER TABLE public.apar_reports
    ADD COLUMN IF NOT EXISTS entered_on_behalf_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS entered_on_behalf_note text NOT NULL DEFAULT '';

-- Drop old 3-arg signature so PostgREST resolves the 4-arg version unambiguously.
DROP FUNCTION IF EXISTS public.apar_section_save(uuid, text, jsonb);

CREATE OR REPLACE FUNCTION public.apar_section_save(
    p_report_id uuid,
    p_section_key text,
    p_data jsonb,
    p_proxy_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rep public.apar_reports%ROWTYPE;
    v_is_proxy boolean;
BEGIN
    IF v_caller IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
    SELECT * INTO v_rep FROM public.apar_reports WHERE id = p_report_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'APAR report not found'; END IF;

    IF v_rep.employee_user_id IS DISTINCT FROM v_caller
       AND NOT public.has_any_role(ARRAY['HRAdmin', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Not authorized to edit this APAR';
    END IF;
    IF v_rep.status <> 'DRAFT' THEN
        RAISE EXCEPTION 'APAR can only be edited while in DRAFT status';
    END IF;

    v_is_proxy := v_rep.employee_user_id IS DISTINCT FROM v_caller;

    INSERT INTO public.apar_sections (report_id, section_key, data, updated_at)
    VALUES (p_report_id, btrim(p_section_key), coalesce(p_data, '{}'::jsonb), now())
    ON CONFLICT (report_id, section_key) DO UPDATE
       SET data = EXCLUDED.data,
           updated_at = now();

    UPDATE public.apar_reports
       SET entered_on_behalf_by = CASE WHEN v_is_proxy THEN v_caller ELSE entered_on_behalf_by END,
           entered_on_behalf_note = CASE
               WHEN v_is_proxy AND NULLIF(btrim(coalesce(p_proxy_note, '')), '') IS NOT NULL
               THEN btrim(p_proxy_note)
               ELSE entered_on_behalf_note
           END,
           updated_at = now()
     WHERE id = p_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.apar_section_save(uuid, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_section_save(uuid, text, jsonb, text) TO authenticated, service_role;

-- ── 2. Bulk HR RPCs ─────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.apar_bulk_initiate(p_cycle_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rec record;
    v_count integer := 0;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only HRAdmin, Director, or MasterAdmin may bulk-initiate APARs';
    END IF;

    FOR v_rec IN
        SELECT m.staff_id
          FROM public.apar_officer_mappings m
         WHERE m.cycle_id = p_cycle_id
           AND NOT EXISTS (
               SELECT 1 FROM public.apar_reports r
                WHERE r.cycle_id = p_cycle_id AND r.staff_id = m.staff_id
           )
    LOOP
        PERFORM public.apar_report_create_or_get(p_cycle_id, v_rec.staff_id);
        v_count := v_count + 1;
    END LOOP;

    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.apar_bulk_initiate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_bulk_initiate(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.apar_bulk_communicate(p_cycle_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_rec record;
    v_count integer := 0;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only HRAdmin, Director, or MasterAdmin may bulk-communicate APARs';
    END IF;

    FOR v_rec IN
        SELECT r.id
          FROM public.apar_reports r
         WHERE r.cycle_id = p_cycle_id
           AND r.status = 'REVIEWED_PENDING_DISCLOSURE'
    LOOP
        PERFORM public.apar_communicate(v_rec.id);
        v_count := v_count + 1;
    END LOOP;

    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.apar_bulk_communicate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_bulk_communicate(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.apar_bulk_finalize_expired(p_cycle_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_count integer := 0;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['HRAdmin', 'Director', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Only HRAdmin, Director, or MasterAdmin may bulk-finalize expired APARs';
    END IF;

    UPDATE public.apar_reports r
       SET status = 'FINALIZED',
           finalized_at = now(),
           updated_at = now()
     WHERE r.cycle_id = p_cycle_id
       AND r.status = 'COMMUNICATED'
       AND r.representation_due_at IS NOT NULL
       AND r.representation_due_at <= now()
       AND NOT EXISTS (
           SELECT 1 FROM public.apar_representations rep
            WHERE rep.report_id = r.id AND rep.status = 'PENDING'
       );

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.apar_bulk_finalize_expired(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apar_bulk_finalize_expired(uuid) TO authenticated, service_role;
