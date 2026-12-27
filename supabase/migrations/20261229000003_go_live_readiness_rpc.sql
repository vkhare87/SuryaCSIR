-- 20261229000003_go_live_readiness_rpc.sql
-- Phase 4 — Admin Go-Live Readiness Checklist RPC.
-- Reports live counts of unlinked accounts, missing desk officers, unverified CSIR rules,
-- instruments without in-charge, unmapped Group I-III APAR staff, stewards & access requests.

CREATE OR REPLACE FUNCTION public.go_live_readiness_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_today date := public.ist_today();
    v_desks text[] := ARRAY[
        'accounts', 'library', 'stores', 'it', 'hostel',
        'campus', 'rooms', 'hospitality', 'gate', 'safety', 'grievance'
    ];
    v_staff_total integer := 0;
    v_staff_unlinked integer := 0;
    v_desks_missing integer := 0;
    v_active_rooms integer := 0;
    v_equip_total integer := 0;
    v_equip_no_ic integer := 0;
    v_unverified_rules integer := 0;
    v_open_cycles integer := 0;
    v_open_cycle_id uuid;
    v_apar_eligible integer := 0;
    v_apar_mapped integer := 0;
    v_stewards integer := 0;
    v_pending_reqs integer := 0;
BEGIN
    IF v_caller IS NULL OR NOT public.has_any_role(ARRAY['Director', 'HRAdmin', 'SystemAdmin', 'MasterAdmin']) THEN
        RAISE EXCEPTION 'Not authorized to view go-live readiness summary';
    END IF;

    SELECT count(*)::int,
           count(*) FILTER (WHERE user_id IS NULL)::int
      INTO v_staff_total, v_staff_unlinked
      FROM public.staff
     WHERE archived_on IS NULL;

    SELECT count(*)::int
      INTO v_desks_missing
      FROM unnest(v_desks) AS d(key)
     WHERE NOT EXISTS (
         SELECT 1 FROM public.module_desks md WHERE md.desk = d.key
     );

    SELECT count(*)::int INTO v_active_rooms FROM public.rooms WHERE active = true;

    SELECT count(*)::int,
           count(*) FILTER (
               WHERE NOT EXISTS (
                   SELECT 1 FROM public.equipment_in_charge ic
                    WHERE ic.equipment_id = e."UInsID"
                      AND ic.from_on <= v_today
                      AND (ic.to_on IS NULL OR ic.to_on >= v_today)
               )
           )::int
      INTO v_equip_total, v_equip_no_ic
      FROM public.equipment e;

    SELECT count(*)::int INTO v_unverified_rules FROM public.csir_rules WHERE verified = false;

    SELECT count(*)::int INTO v_open_cycles FROM public.appraisal_cycles WHERE status = 'OPEN';
    SELECT id INTO v_open_cycle_id FROM public.appraisal_cycles WHERE status = 'OPEN' ORDER BY start_date DESC LIMIT 1;

    SELECT count(*)::int
      INTO v_apar_eligible
      FROM public.staff
     WHERE archived_on IS NULL
       AND public.apar_detect_cadre("Group") IS NOT NULL;

    IF v_open_cycle_id IS NOT NULL THEN
        SELECT count(*)::int
          INTO v_apar_mapped
          FROM public.apar_officer_mappings m
          JOIN public.staff s ON s."ID" = m.staff_id
         WHERE m.cycle_id = v_open_cycle_id
           AND s.archived_on IS NULL
           AND public.apar_detect_cadre(s."Group") IS NOT NULL
           AND m.reviewing_officer_staff_id IS NOT NULL
           AND EXISTS (
               SELECT 1 FROM public.apar_reporting_officers ro
                WHERE ro.mapping_id = m.id
           );
    END IF;

    SELECT count(*)::int INTO v_stewards FROM public.data_stewards;
    SELECT count(*)::int INTO v_pending_reqs FROM public.access_requests WHERE status = 'PENDING';

    RETURN jsonb_build_object(
        'staff_total', v_staff_total,
        'staff_unlinked_login', v_staff_unlinked,
        'desks_total', array_length(v_desks, 1),
        'desks_missing_officers', v_desks_missing,
        'active_rooms_count', v_active_rooms,
        'equipment_total', v_equip_total,
        'equipment_without_in_charge', v_equip_no_ic,
        'unverified_csir_rules_count', v_unverified_rules,
        'open_appraisal_cycles_count', v_open_cycles,
        'apar_eligible_staff_count', v_apar_eligible,
        'apar_mapped_in_open_cycle_count', v_apar_mapped,
        'data_stewards_count', v_stewards,
        'pending_access_requests_count', v_pending_reqs
    );
END;
$$;

REVOKE ALL ON FUNCTION public.go_live_readiness_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.go_live_readiness_summary() TO authenticated, service_role;

-- Allow active equipment in-charge (e.g., Technicians) to keep the usage logbook.
CREATE OR REPLACE FUNCTION public.equipment_log_usage(
    p_equipment_id text,
    p_used_on date,
    p_hours numeric,
    p_user_staff_id text,
    p_purpose text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_e  public.equipment%ROWTYPE;
    v_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    SELECT * INTO v_e FROM public.equipment WHERE "UInsID" = p_equipment_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Instrument not found'; END IF;
    IF NOT coalesce(v_e.owner_user_id = auth.uid()
                    OR public.caller_runs_instrument(p_equipment_id)
                    OR public.caller_is_pme()
                    OR (v_e.project_id IS NOT NULL AND public.project_caller_is_pi(v_e.project_id)), false) THEN
        RAISE EXCEPTION 'Only the scientist-in-charge, the project''s PI or PME keeps this logbook';
    END IF;
    IF p_used_on IS NULL OR p_used_on > public.ist_today() THEN RAISE EXCEPTION 'Give the date it was used, today or earlier'; END IF;
    IF p_hours IS NULL OR p_hours <= 0 OR p_hours > 24 THEN RAISE EXCEPTION 'Hours must be above 0 and at most 24'; END IF;
    IF coalesce(btrim(p_purpose), '') = '' THEN RAISE EXCEPTION 'Say what it was used for'; END IF;
    INSERT INTO public.equipment_usage_log (equipment_id, used_on, hours, user_staff_id, project_id, purpose, logged_by)
    VALUES (p_equipment_id, p_used_on, p_hours, nullif(btrim(p_user_staff_id), ''), v_e.project_id, btrim(p_purpose), auth.uid())
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.equipment_log_usage(text, date, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipment_log_usage(text, date, numeric, text, text) TO authenticated, service_role;
