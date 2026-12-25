-- Ranking items 7 and 8.
-- 7. contract_notice_sweep(): the first notice of a contract end, 180 days ahead, with the open
--    posts that carry the same designation. It reads contract_staff (HRAdmin, MasterAdmin and the
--    head of the division, held or acting) and project_engagements (HRAdmin, MasterAdmin and the
--    person, when a login is linked). notifications_sweep() still sends its contract notice at
--    60 days, to HR and MasterAdmin only, as the reminder.
-- 8. leavers(): one list of everyone who leaves (retirement, dated transfer, contract or
--    engagement end), what each still holds and where the no-dues clearance stands. Invoker: row security decides.

CREATE OR REPLACE FUNCTION public.contract_notice_sweep()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_n integer;
BEGIN
    WITH ending AS (
        SELECT 'contract-notice:' || cs.id AS ref, cs.ends_on, COALESCE(NULLIF(cs."Name", ''), cs.id) AS name,
               btrim(COALESCE(cs."Designation", '')) AS post, cs."Division" AS division, NULL::uuid AS person_user
          FROM public.contract_staff cs
        UNION ALL
        -- Only the last engagement of a person: one already followed by another is not an end.
        SELECT 'engagement-notice:' || e.id, e.to_on, ps.name, e.position_code, NULL, ps.user_id
          FROM public.project_engagements e JOIN public.project_staff_persons ps ON ps.id = e.person_id
         WHERE NOT EXISTS (SELECT 1 FROM public.project_engagements n WHERE n.person_id = e.person_id AND n.to_on > e.to_on)
    ), told AS (
        SELECT e.*, r.user_id, false AS own
          FROM ending e JOIN public.user_roles r
            ON r.role IN ('HRAdmin', 'MasterAdmin') OR (r.role IN ('HOD', 'DivisionHead') AND r.division_code = e.division)
        UNION
        SELECT e.*, aa.acting_user_id, false
          FROM ending e JOIN public.acting_assignments aa
            ON aa.role IN ('HOD', 'DivisionHead') AND aa.division_code = e.division
           AND public.ist_today() BETWEEN aa.from_on AND aa.to_on
        UNION
        SELECT e.*, e.person_user, true FROM ending e WHERE e.person_user IS NOT NULL
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT t.user_id, 'contract-notice', 'info',
           CASE WHEN t.own THEN 'Your engagement ends in ' || (t.ends_on - public.ist_today()) || ' days'
                ELSE 'Contract ends in ' || (t.ends_on - public.ist_today()) || ' days: ' || t.name END,
           COALESCE(NULLIF(t.post, '') || ' · ', '') || 'ends ' || to_char(t.ends_on, 'DD Mon YYYY') || ' · '
               || COALESCE('Open posts: ' || v.posts, 'No open post with this designation'),
           CASE WHEN t.own THEN '/' ELSE '/staff/planning' END, 'rule', t.ref || ':' || t.ends_on
      FROM told t
     CROSS JOIN LATERAL (
            SELECT string_agg(DISTINCT COALESCE(NULLIF(a.advt_no, ''), a.title), ', ') AS posts
              FROM public.vacancy_posts p JOIN public.vacancy_advertisements a ON a.id = p.advertisement_id
             WHERE t.post <> '' AND lower(t.post) IN (lower(btrim(p.designation)), lower(btrim(p.post_code)))
               AND COALESCE(p.status, 'Open') = 'Open' AND a.status IN ('Open', 'Published')
               AND (a.closing_date IS NULL OR a.closing_date >= public.ist_today())) v
     -- Inside 60 days the older rules already speak; a second notice the same day is noise.
     WHERE t.ends_on BETWEEN public.ist_today() + 61 AND public.ist_today() + 180
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.contract_notice_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.contract_notice_sweep() TO service_role;
SELECT cron.schedule('contract-notice-sweep', '35 1 * * *', 'select public.contract_notice_sweep()');

-- no_dues: NOT_STARTED, IN_PROGRESS, CLEARED, or NO_LOGIN (the person has no account to ask with).
-- A contract or project person has no staff record, so what they hold is unknown: items is NULL, not 0.
CREATE OR REPLACE FUNCTION public.leavers(p_months integer DEFAULT 12)
RETURNS TABLE (ref text, staff_id text, name text, designation text, division text, leaving_on date, reason text,
               items integer, no_dues text, desks_pending text[])
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
    WITH horizon AS (
        SELECT (public.ist_today() + make_interval(months => least(greatest(coalesce(p_months, 12), 1), 60)))::date AS until
    ), clearance AS (
        SELECT DISTINCT ON (n.applicant_user_id) n.applicant_user_id AS user_id, n.status,
               CASE WHEN n.status = 'IN_PROGRESS' THEN array_remove(ARRAY[
                   CASE WHEN NOT n.library_ok THEN 'Library' END, CASE WHEN NOT n.stores_ok THEN 'Stores' END,
                   CASE WHEN NOT n.accounts_ok THEN 'Accounts' END, CASE WHEN NOT n.it_ok THEN 'IT' END,
                   CASE WHEN NOT n.hostel_ok THEN 'Hostel' END, CASE WHEN NOT n.division_ok THEN 'Division' END], NULL) END AS pending
          FROM public.no_dues_clearances n
         ORDER BY n.applicant_user_id, n.created_at DESC
    )
    SELECT 'staff:' || l.staff_id, l.staff_id, l.name, l.designation, l.division, l.leaving_on, l.reason, l.items,
           CASE WHEN s.user_id IS NULL THEN 'NO_LOGIN' ELSE coalesce(c.status, 'NOT_STARTED') END, coalesce(c.pending, '{}'::text[])
      FROM public.leaving_staff(p_months) l
      JOIN public.staff s ON s."ID" = l.staff_id
      LEFT JOIN clearance c ON c.user_id = s.user_id
    UNION ALL
    SELECT 'contract:' || cs.id, NULL, cs."Name", cs."Designation", cs."Division", cs.ends_on, 'Contract end',
           NULL::integer, 'NO_LOGIN', '{}'::text[]
      FROM public.contract_staff cs CROSS JOIN horizon h
     WHERE cs.ends_on BETWEEN public.ist_today() AND h.until
    UNION ALL
    SELECT 'engagement:' || e.id, NULL, ps.name, e.position_code, pr."DivisionCode", e.to_on, 'Engagement end',
           NULL::integer, CASE WHEN ps.user_id IS NULL THEN 'NO_LOGIN' ELSE coalesce(c.status, 'NOT_STARTED') END, coalesce(c.pending, '{}'::text[])
      FROM public.project_engagements e
      JOIN public.project_staff_persons ps ON ps.id = e.person_id
      LEFT JOIN public.projects pr ON pr."ProjectID" = e.project_id
      LEFT JOIN clearance c ON c.user_id = ps.user_id
     CROSS JOIN horizon h
     WHERE e.to_on BETWEEN public.ist_today() AND h.until
       AND NOT EXISTS (SELECT 1 FROM public.project_engagements n WHERE n.person_id = e.person_id AND n.to_on > e.to_on)
    ORDER BY 6, 3;
$$;
REVOKE ALL ON FUNCTION public.leavers(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leavers(integer) TO authenticated, service_role;
