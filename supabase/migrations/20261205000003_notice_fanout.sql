-- Phase 4 A3 (CD4): an issued notice reaches its audience as a notification,
-- and the issuer can see how many people read and acknowledged it.

-- Internal helper: every user a notice audience covers. Same rules as notice_matches_caller:
-- PUBLIC covers everyone; every other scope leaves out Guest / DefaultUser-only accounts.
CREATE OR REPLACE FUNCTION public.notice_audience_users(p_audience jsonb)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    WITH scope AS (SELECT COALESCE(p_audience->>'scope', 'ALL') AS s),
    everyone AS (SELECT DISTINCT ur.user_id FROM public.user_roles ur),
    staffish AS (
        SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role NOT IN ('Guest', 'DefaultUser')
    ),
    picked AS (
        SELECT e.user_id FROM everyone e, scope WHERE scope.s = 'PUBLIC'
        UNION
        SELECT st.user_id FROM staffish st, scope WHERE scope.s = 'ALL'
        UNION
        SELECT st.user_id FROM staffish st, scope
         WHERE scope.s = 'DIVISIONS'
           AND (EXISTS (SELECT 1 FROM public.staff s
                         WHERE s.user_id = st.user_id
                           AND s."Division" IN (SELECT jsonb_array_elements_text(COALESCE(p_audience->'divisions', '[]'::jsonb))))
                OR EXISTS (SELECT 1 FROM public.user_roles ur
                            WHERE ur.user_id = st.user_id
                              AND ur.division_code IN (SELECT jsonb_array_elements_text(COALESCE(p_audience->'divisions', '[]'::jsonb)))))
        UNION
        SELECT st.user_id FROM staffish st, scope
         WHERE scope.s = 'ROLES'
           AND EXISTS (SELECT 1 FROM public.user_roles ur
                        WHERE ur.user_id = st.user_id
                          AND ur.role IN (SELECT jsonb_array_elements_text(COALESCE(p_audience->'roles', '[]'::jsonb))))
        UNION
        SELECT st.user_id FROM staffish st, scope
         WHERE scope.s = 'USERS'
           AND st.user_id::text IN (SELECT jsonb_array_elements_text(COALESCE(p_audience->'user_ids', '[]'::jsonb)))
    )
    SELECT user_id FROM picked;
$$;
REVOKE ALL ON FUNCTION public.notice_audience_users(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notice_fan_out()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT u, 'notice',
           CASE WHEN NEW.must_ack THEN 'warning' ELSE 'info' END,
           initcap(replace(NEW.kind, '_', ' ')) || ' ' || NEW.notice_no || ': ' || NEW.title,
           CASE WHEN NEW.must_ack THEN 'Please read and acknowledge'
                || COALESCE(' by ' || to_char(NEW.ack_by, 'DD Mon YYYY'), '') || '.' ELSE '' END,
           '/', 'rule', 'notice:' || NEW.id
      FROM public.notice_audience_users(NEW.audience) u
     WHERE u <> NEW.issued_by
    ON CONFLICT (user_id, dedupe_key) DO NOTHING;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notice_fan_out() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notices_fan_out ON public.notices;
CREATE TRIGGER notices_fan_out AFTER INSERT ON public.notices
    FOR EACH ROW EXECUTE FUNCTION public.notice_fan_out();

-- Read / acknowledged counts for the issuer (or the Director / admins).
CREATE OR REPLACE FUNCTION public.notice_read_counts(p_notice_id uuid)
RETURNS TABLE(audience integer, read integer, acked integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_notice public.notices%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    SELECT * INTO v_notice FROM public.notices WHERE id = p_notice_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Notice not found';
    END IF;
    IF NOT COALESCE(v_notice.issued_by = auth.uid()
                    OR public.has_any_role(ARRAY['Director', 'MasterAdmin', 'SystemAdmin']), false) THEN
        RAISE EXCEPTION 'Only the issuer can see read counts';
    END IF;
    RETURN QUERY
    SELECT (SELECT count(*)::int FROM public.notice_audience_users(v_notice.audience) u WHERE u <> v_notice.issued_by),
           (SELECT count(*)::int FROM public.notice_reads r WHERE r.notice_id = p_notice_id AND r.user_id <> v_notice.issued_by),
           (SELECT count(*)::int FROM public.notice_reads r
             WHERE r.notice_id = p_notice_id AND r.acked_at IS NOT NULL AND r.user_id <> v_notice.issued_by);
END;
$$;
REVOKE ALL ON FUNCTION public.notice_read_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notice_read_counts(uuid) TO authenticated, service_role;
