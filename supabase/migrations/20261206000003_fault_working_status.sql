-- Phase 7 click-through fix: a DOWN fault now marks the instrument down, and "fault fixed" brings it back.
-- Before, equipment."WorkingStatus" never changed, so the HoD "down instruments" list never showed it.
-- Only the instrument in-charge (caller_runs_instrument) changes the status; anyone else's DOWN report
-- still notifies nobody and changes nothing, as before.

ALTER TABLE public.equipment_faults ADD COLUMN IF NOT EXISTS prev_working_status text;

CREATE OR REPLACE FUNCTION public.equipment_fault_report(
    p_equipment_id text,
    p_summary text,
    p_severity text DEFAULT 'DOWN'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_caller uuid := auth.uid();
    v_id uuid;
    v_runs boolean;
BEGIN
    IF v_caller IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF length(btrim(COALESCE(p_summary, ''))) = 0 THEN
        RAISE EXCEPTION 'Say what is wrong';
    END IF;
    v_runs := COALESCE(public.caller_runs_instrument(p_equipment_id), false);
    INSERT INTO public.equipment_faults (equipment_id, reported_by, fault_summary, severity, prev_working_status)
    VALUES (p_equipment_id, v_caller, btrim(p_summary), COALESCE(p_severity, 'DOWN'),
            (SELECT e."WorkingStatus" FROM public.equipment e WHERE e."UInsID" = p_equipment_id))
    RETURNING id INTO v_id;

    IF COALESCE(p_severity, 'DOWN') = 'DOWN' AND v_runs THEN
        UPDATE public.equipment SET "WorkingStatus" = 'Not working (fault reported ' || public.ist_today()::text || ')'
         WHERE "UInsID" = p_equipment_id;
        INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
        SELECT DISTINCT b.requested_by, 'instrument-down', 'warning', p_equipment_id || ' is down',
               'Your booking may not go ahead. Check with the instrument in-charge.', '/desk?tab=instruments', 'rule', 'fault:' || v_id
          FROM public.instrument_bookings b
         WHERE b.equipment_id = p_equipment_id
           AND b.status IN ('PENDING', 'APPROVED')
           AND b.starts_at BETWEEN now() AND now() + interval '14 days'
           AND b.requested_by <> v_caller
        ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    END IF;
    RETURN v_id;
END;
$$;

-- Fault fixed: the in-charge (or Director / admin) closes it. When no open DOWN fault is left, the
-- instrument goes back to its status before the first DOWN fault, or to 'Working' if that was not working.
CREATE OR REPLACE FUNCTION public.equipment_fault_resolve(p_fault_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_f public.equipment_faults%ROWTYPE;
    v_prev text;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_f FROM public.equipment_faults WHERE id = p_fault_id FOR UPDATE;
    IF NOT FOUND OR v_f.status = 'RESOLVED' THEN
        RAISE EXCEPTION 'Open fault not found';
    END IF;
    IF NOT (COALESCE(public.caller_runs_instrument(v_f.equipment_id), false)
            OR COALESCE(public.caller_has_role('Director'), false)
            OR COALESCE(public.caller_is_admin(), false)) THEN
        RAISE EXCEPTION 'Only the instrument in-charge can mark a fault fixed';
    END IF;
    UPDATE public.equipment_faults SET status = 'RESOLVED', resolved_at = now() WHERE id = p_fault_id;

    IF v_f.severity = 'DOWN' AND NOT EXISTS (
        SELECT 1 FROM public.equipment_faults
         WHERE equipment_id = v_f.equipment_id AND severity = 'DOWN' AND status <> 'RESOLVED') THEN
        SELECT prev_working_status INTO v_prev FROM public.equipment_faults
         WHERE equipment_id = v_f.equipment_id AND severity = 'DOWN'
           AND COALESCE(prev_working_status, '') NOT LIKE 'Not working (fault reported %'
         ORDER BY opened_at DESC LIMIT 1;
        UPDATE public.equipment
           SET "WorkingStatus" = CASE WHEN lower(btrim(COALESCE(v_prev, ''))) LIKE 'working%' THEN v_prev ELSE 'Working' END
         WHERE "UInsID" = v_f.equipment_id AND "WorkingStatus" LIKE 'Not working (fault reported %';
    END IF;
END;
$$;
