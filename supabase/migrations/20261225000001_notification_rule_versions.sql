-- Ranking item 3: find the notices people ignore.
-- notification_rules holds the current version of each rule. A trigger stamps it on every
-- new notice, so none of the ~45 places that insert a notice had to change. When a migration
-- changes what a rule says or who it tells, it also raises the version here; the report then
-- shows the old and the new rule side by side.
-- A kind with no row is version 1.

CREATE TABLE IF NOT EXISTS public.notification_rules (
    kind text PRIMARY KEY,
    version smallint NOT NULL DEFAULT 1 CHECK (version > 0),
    changed_on date NOT NULL DEFAULT public.ist_today(),
    note text NOT NULL DEFAULT ''
);
ALTER TABLE public.notification_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY notification_rules_select ON public.notification_rules FOR SELECT TO authenticated
    USING (public.has_any_role(ARRAY['MasterAdmin', 'SystemAdmin']));
REVOKE ALL ON public.notification_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notification_rules TO authenticated;
GRANT ALL ON public.notification_rules TO service_role;

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS rule_version smallint NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.notification_stamp_rule_version()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    NEW.rule_version := COALESCE((SELECT r.version FROM public.notification_rules r WHERE r.kind = NEW.kind), 1);
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notification_stamp_rule_version() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notifications_stamp_rule_version ON public.notifications;
CREATE TRIGGER notifications_stamp_rule_version BEFORE INSERT ON public.notifications
    FOR EACH ROW EXECUTE FUNCTION public.notification_stamp_rule_version();

-- Counts only: no reader, title or text leaves this function.
CREATE OR REPLACE FUNCTION public.notification_rule_report(p_days integer DEFAULT 90)
RETURNS TABLE (kind text, rule_version smallint, sent integer, unopened integer, dismissed integer, dismiss_pct numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NOT COALESCE(public.caller_has_role('MasterAdmin') OR public.caller_has_role('SystemAdmin'), false) THEN
        RAISE EXCEPTION 'Only a platform admin reads the notice report' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
        SELECT n.kind, n.rule_version, count(*)::integer,
               (count(*) FILTER (WHERE n.status = 'open'))::integer,
               (count(*) FILTER (WHERE n.status = 'dismissed'))::integer,
               round(100.0 * count(*) FILTER (WHERE n.status = 'dismissed') / count(*), 1)
          FROM public.notifications n
         WHERE n.created_at >= now() - make_interval(days => LEAST(GREATEST(COALESCE(p_days, 90), 1), 366))
         GROUP BY n.kind, n.rule_version
         ORDER BY 6 DESC, 3 DESC, 1, 2;
END;
$$;
REVOKE ALL ON FUNCTION public.notification_rule_report(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notification_rule_report(integer) TO authenticated;
