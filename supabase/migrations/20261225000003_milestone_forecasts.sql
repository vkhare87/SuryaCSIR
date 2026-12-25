-- Ranking item 5: a milestone keeps every date it ever had, with who moved it and why.
-- Before this, no screen could change target_date and a direct change left no trace.
--   BASELINE  the date when the milestone was made (or when this history began)
--   TARGET    the agreed date moved
--   FORECAST  the project team expects another date; the agreed date did not move

CREATE TABLE IF NOT EXISTS public.project_milestone_forecasts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    milestone_id uuid NOT NULL REFERENCES public.project_milestones (id) ON DELETE CASCADE,
    reported_on date NOT NULL DEFAULT public.ist_today(),
    forecast_date date NOT NULL,
    reason text NOT NULL DEFAULT '',
    recorded_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
    source text NOT NULL CHECK (source IN ('BASELINE', 'TARGET', 'FORECAST')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS project_milestone_forecasts_milestone_idx ON public.project_milestone_forecasts (milestone_id, created_at);
CREATE INDEX IF NOT EXISTS project_milestone_forecasts_recorded_by_idx ON public.project_milestone_forecasts (recorded_by);
ALTER TABLE public.project_milestone_forecasts ENABLE ROW LEVEL SECURITY;
-- Whoever sees the milestone sees its dates. Nobody writes: the trigger and the RPC below do.
CREATE POLICY project_milestone_forecasts_select ON public.project_milestone_forecasts FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM public.project_milestones m WHERE m.id = milestone_id));
REVOKE ALL ON public.project_milestone_forecasts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.project_milestone_forecasts TO authenticated;
GRANT ALL ON public.project_milestone_forecasts TO service_role;

INSERT INTO public.project_milestone_forecasts (milestone_id, reported_on, forecast_date, reason, source)
SELECT m.id, public.ist_today(), m.target_date, 'Date on record when this history began', 'BASELINE'
  FROM public.project_milestones m
 WHERE NOT EXISTS (SELECT 1 FROM public.project_milestone_forecasts f WHERE f.milestone_id = m.id);

CREATE OR REPLACE FUNCTION public.project_milestone_keep_date()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.project_milestone_forecasts (milestone_id, forecast_date, recorded_by, source)
        VALUES (NEW.id, NEW.target_date, auth.uid(), 'BASELINE');
    ELSIF NEW.target_date IS DISTINCT FROM OLD.target_date THEN
        INSERT INTO public.project_milestone_forecasts (milestone_id, forecast_date, reason, recorded_by, source)
        VALUES (NEW.id, NEW.target_date, COALESCE(current_setting('surya.milestone_reason', true), ''), auth.uid(), 'TARGET');
        INSERT INTO public.project_events (project_id, actor, kind, summary, ref_id)
        VALUES (NEW.project_id, auth.uid(), 'milestone',
                'Milestone "' || NEW.title || '": date moved from ' || to_char(OLD.target_date, 'DD Mon YYYY')
                    || ' to ' || to_char(NEW.target_date, 'DD Mon YYYY'), NEW.id::text);
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.project_milestone_keep_date() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_project_milestones_keep_date ON public.project_milestones;
CREATE TRIGGER trg_project_milestones_keep_date AFTER INSERT OR UPDATE OF target_date ON public.project_milestones
    FOR EACH ROW EXECUTE FUNCTION public.project_milestone_keep_date();

-- PME moves the agreed date. The team moves its own proposal; after PME accepts the plan, the
-- team can only forecast, so the agreed date stays PME's decision. Returns what it did.
CREATE OR REPLACE FUNCTION public.project_milestone_set_date(p_id uuid, p_date date, p_reason text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_m public.project_milestones%ROWTYPE;
    v_office boolean;
    v_party boolean;
BEGIN
    SELECT * INTO v_m FROM public.project_milestones WHERE id = p_id FOR UPDATE;
    v_office := COALESCE(public.project_caller_is_office(v_m.project_id), false);
    v_party := COALESCE(public.project_caller_is_party(v_m.project_id), false);
    IF NOT (v_office OR v_party) THEN
        RAISE EXCEPTION 'Only PME or the project team changes a milestone date' USING ERRCODE = '42501';
    END IF;
    IF v_m.status NOT IN ('PROPOSED', 'PLANNED') THEN
        RAISE EXCEPTION 'Only an open milestone can change its date';
    END IF;
    IF p_date IS NULL OR COALESCE(btrim(p_reason), '') = '' THEN
        RAISE EXCEPTION 'Give the new date and say why';
    END IF;
    IF v_office OR v_m.status = 'PROPOSED' THEN
        IF p_date = v_m.target_date THEN RAISE EXCEPTION 'That is already the date'; END IF;
        PERFORM set_config('surya.milestone_reason', btrim(p_reason), true);
        UPDATE public.project_milestones SET target_date = p_date, updated_at = now() WHERE id = p_id;
        PERFORM set_config('surya.milestone_reason', '', true);
        RETURN 'TARGET';
    END IF;
    INSERT INTO public.project_milestone_forecasts (milestone_id, forecast_date, reason, recorded_by, source)
    VALUES (p_id, p_date, btrim(p_reason), auth.uid(), 'FORECAST');
    INSERT INTO public.project_events (project_id, actor, kind, summary, ref_id)
    VALUES (v_m.project_id, auth.uid(), 'milestone',
            'Milestone "' || v_m.title || '": team expects ' || to_char(p_date, 'DD Mon YYYY'), v_m.id::text);
    RETURN 'FORECAST';
END;
$$;
REVOKE ALL ON FUNCTION public.project_milestone_set_date(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.project_milestone_set_date(uuid, date, text) TO authenticated;
