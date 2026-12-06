-- Phase 7.3 registers.
-- 1. Recruitment case file (EH2): a drive points to its selection committee meeting, so the case file can
--    show the committee seats and the COI declarations of that meeting. HR sets it (existing update policy).
-- 2. Outsourcing and retired-expert register (EP11): engagements of at most 6 months. This is a register
--    of orders already approved off-system: HR (or an admin, signed in with 2FA) records and renews;
--    nobody approves anything here.
--    A daily sweep reminds HR at 60 and 30 days left, and the division head at 30 (Phase 5 ladder pattern).

ALTER TABLE public.vacancy_advertisements
    ADD COLUMN IF NOT EXISTS selection_meeting_id uuid REFERENCES public.meetings(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.outside_engagements (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('OUTSOURCED', 'RETIRED_EXPERT')),
    person_name text NOT NULL CHECK (length(btrim(person_name)) > 0),
    agency text,
    division_code text NOT NULL,
    purpose text NOT NULL CHECK (length(btrim(purpose)) > 0),
    from_on date NOT NULL,
    to_on date NOT NULL,
    monthly_amount numeric(12,2) CHECK (monthly_amount IS NULL OR monthly_amount >= 0),
    order_ref text NOT NULL CHECK (length(btrim(order_ref)) > 0),
    renewed_from uuid REFERENCES public.outside_engagements(id) ON DELETE SET NULL,
    created_by uuid NOT NULL REFERENCES auth.users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (to_on >= from_on AND to_on < from_on + interval '6 months')
);
CREATE INDEX IF NOT EXISTS outside_engagements_to_on_idx ON public.outside_engagements (to_on);
ALTER TABLE public.outside_engagements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.outside_engagements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.outside_engagements TO authenticated;
GRANT ALL ON public.outside_engagements TO service_role;

DROP POLICY IF EXISTS outside_engagements_read ON public.outside_engagements;
CREATE POLICY outside_engagements_read ON public.outside_engagements FOR SELECT TO authenticated USING (
    public.has_any_role(ARRAY['Director', 'HRAdmin', 'FinanceAdmin', 'MasterAdmin', 'SystemAdmin'])
    OR public.caller_in_division(division_code)
);

CREATE OR REPLACE FUNCTION public.outside_engagement_record(
    p_kind text, p_person_name text, p_division_code text, p_purpose text,
    p_from_on date, p_to_on date, p_order_ref text,
    p_agency text DEFAULT NULL, p_monthly_amount numeric DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_id uuid;
BEGIN
    IF NOT COALESCE(public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'Only HR records outside engagements';
    END IF;
    INSERT INTO public.outside_engagements (kind, person_name, agency, division_code, purpose, from_on, to_on,
                                            monthly_amount, order_ref, created_by)
    VALUES (p_kind, btrim(p_person_name), NULLIF(btrim(p_agency), ''), p_division_code, btrim(p_purpose),
            p_from_on, p_to_on, p_monthly_amount, btrim(p_order_ref), auth.uid())
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

-- Renewal is a new row from the day after the old one ends, so each 6-month order stays on record.
CREATE OR REPLACE FUNCTION public.outside_engagement_renew(p_id uuid, p_to_on date, p_order_ref text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_old public.outside_engagements%ROWTYPE;
    v_id uuid;
BEGIN
    IF NOT COALESCE(public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'Only HR renews outside engagements';
    END IF;
    SELECT * INTO v_old FROM public.outside_engagements WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Engagement not found';
    END IF;
    IF EXISTS (SELECT 1 FROM public.outside_engagements WHERE renewed_from = p_id) THEN
        RAISE EXCEPTION 'This engagement was already renewed';
    END IF;
    INSERT INTO public.outside_engagements (kind, person_name, agency, division_code, purpose, from_on, to_on,
                                            monthly_amount, order_ref, renewed_from, created_by)
    VALUES (v_old.kind, v_old.person_name, v_old.agency, v_old.division_code, v_old.purpose, v_old.to_on + 1, p_to_on,
            v_old.monthly_amount, btrim(p_order_ref), p_id, auth.uid())
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.outside_engagement_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_n integer;
BEGIN
    -- Cron runs with no auth.uid(); a signed-in caller must be an admin.
    IF auth.uid() IS NOT NULL AND NOT COALESCE(public.caller_is_admin(), false) THEN
        RAISE EXCEPTION 'Not authorized to run the outside engagement sweep';
    END IF;
    WITH due AS (
        SELECT o.id, o.person_name, o.to_on, o.division_code,
               CASE WHEN o.to_on - public.ist_today() <= 30 THEN 30 ELSE 60 END AS band
          FROM public.outside_engagements o
         WHERE o.to_on BETWEEN public.ist_today() AND public.ist_today() + 60
           AND NOT EXISTS (SELECT 1 FROM public.outside_engagements r WHERE r.renewed_from = o.id)
    ), targets AS (
        SELECT d.*, ur.user_id FROM due d JOIN public.user_roles ur ON ur.role = 'HRAdmin'
        UNION
        SELECT d.*, h.user_id FROM due d
          JOIN public.divisions dv ON dv."divCode" = d.division_code
          JOIN public.staff h ON h."ID" = dv."divHoDID"
         WHERE d.band = 30 AND h.user_id IS NOT NULL
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT t.user_id, 'outside-engagement-due', CASE WHEN t.band = 30 THEN 'warning' ELSE 'info' END,
           'Renew or end: ' || t.person_name,
           t.person_name || ' (' || t.division_code || ') ends on ' || to_char(t.to_on, 'DD Mon YYYY') || '.',
           '/staff/outside', 'rule', 'outside:' || t.id || ':' || t.band
      FROM targets t
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION
    public.outside_engagement_record(text, text, text, text, date, date, text, text, numeric),
    public.outside_engagement_renew(uuid, date, text),
    public.outside_engagement_sweep()
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
    public.outside_engagement_record(text, text, text, text, date, date, text, text, numeric),
    public.outside_engagement_renew(uuid, date, text),
    public.outside_engagement_sweep()
TO authenticated, service_role;

SELECT cron.schedule('outside-engagement-sweep', '25 2 * * *', 'select public.outside_engagement_sweep()');
