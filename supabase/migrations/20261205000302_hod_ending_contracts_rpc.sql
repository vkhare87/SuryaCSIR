-- 20261205000301 let a division head SELECT every engagement in the division, and
-- project_staff_persons follows engagement visibility, so the head could also read
-- category, gender and date of birth. HH1 needs only who ends soon: replace the
-- policy with a read that returns name, project and end date for the next p_days.
DROP POLICY IF EXISTS "project_engagements_select_division_head" ON public.project_engagements;

CREATE OR REPLACE FUNCTION public.division_ending_contracts(p_days integer DEFAULT 90)
RETURNS TABLE (id uuid, project_id text, to_on date, name text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_divs text[] := public.caller_division_codes();
BEGIN
    IF NOT (COALESCE(public.caller_has_role('HOD'), false) OR COALESCE(public.caller_has_role('DivisionHead'), false)
            OR cardinality(v_divs) > 0) THEN
        RAISE EXCEPTION 'Only a division head can list ending contracts' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
        SELECT e.id, e.project_id, e.to_on, p.name
          FROM public.project_engagements e
          JOIN public.projects pr ON pr."ProjectID" = e.project_id
          JOIN public.project_staff_persons p ON p.id = e.person_id
         WHERE pr."DivisionCode" = ANY (v_divs)
           AND e.to_on BETWEEN public.ist_today() AND public.ist_today() + LEAST(GREATEST(COALESCE(p_days, 90), 1), 180)
         ORDER BY e.to_on;
END;
$$;
REVOKE ALL ON FUNCTION public.division_ending_contracts(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.division_ending_contracts(integer) TO authenticated;
