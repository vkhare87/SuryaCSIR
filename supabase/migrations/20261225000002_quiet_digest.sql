-- Ranking item 4: the Monday digest names only the numbers that moved more than usual.
-- Each number is compared with its own monthly history (metric_snapshots, last value of each of
-- the last 24 months). Normal range = mean ± 2.66 × average month-to-month change (the XmR chart
-- limits, i.e. 3 sigma). Fewer than 12 months of history: the digest says so and judges nothing.

CREATE OR REPLACE FUNCTION public.metric_normal_range(p_key text, p_scope jsonb)
RETURNS TABLE (points integer, low numeric, high numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
    WITH monthly AS (
        SELECT DISTINCT ON (date_trunc('month', s.as_on)) s.as_on, s.value
          FROM public.metric_snapshots s
         WHERE s.metric_key = p_key AND s.scope = p_scope AND s.value IS NOT NULL
           AND s.as_on >= (public.ist_today() - interval '24 months')::date AND s.as_on <= public.ist_today()
         ORDER BY date_trunc('month', s.as_on), s.as_on DESC
    ), moves AS (
        SELECT m.value, abs(m.value - lag(m.value) OVER (ORDER BY m.as_on)) AS move FROM monthly m
    )
    SELECT count(*)::integer, avg(value) - 2.66 * coalesce(avg(move), 0), avg(value) + 2.66 * coalesce(avg(move), 0)
      FROM moves;
$$;
REVOKE ALL ON FUNCTION public.metric_normal_range(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.metric_normal_range(text, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.metric_digest_run()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_n integer;
    v_week text := to_char(public.ist_today(), 'IYYY-IW');
BEGIN
    IF auth.uid() IS NOT NULL AND NOT coalesce(public.caller_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'Only MasterAdmin runs the digest';
    END IF;
    WITH readers AS (
        -- One digest per user: the widest role wins (institute before division).
        SELECT DISTINCT ON (r.user_id) r.user_id, r.role,
               CASE WHEN r.role IN ('HOD', 'DivisionHead') THEN r.division_code END AS division
          FROM public.user_roles r
         WHERE r.role IN ('Director', 'MasterAdmin', 'HRAdmin', 'PME', 'HOD', 'DivisionHead')
         ORDER BY r.user_id, (r.role IN ('HOD', 'DivisionHead')), r.role
    ), wanted AS (
        SELECT rd.user_id, rd.division, m.key, m.label, m.unit, m.sort,
               CASE WHEN rd.division IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('division', rd.division) END AS scope
          FROM readers rd JOIN public.metrics m
            ON (rd.role IN ('Director', 'MasterAdmin', 'HOD', 'DivisionHead'))
            OR (rd.role = 'HRAdmin' AND m.owner_role = 'HRAdmin')
            OR (rd.role = 'PME' AND m.owner_role = 'PME')
    ), judged AS (
        SELECT w.*, v.now_v, r.low, r.high,
               CASE WHEN v.now_v IS NULL OR r.points < 12 THEN 'short'
                    WHEN v.now_v < r.low OR v.now_v > r.high THEN 'outside'
                    ELSE 'normal' END AS verdict
          FROM wanted w
         CROSS JOIN LATERAL (SELECT public.metric_value(w.key, w.scope) AS now_v) v
         CROSS JOIN LATERAL public.metric_normal_range(w.key, w.scope) r
    ), worded AS (
        SELECT j.*, j.label || ' ' || coalesce(CASE j.unit WHEN 'pct' THEN j.now_v || '%'
                                                           WHEN 'inr' THEN '₹' || to_char(j.now_v, 'FM99,99,99,99,999')
                                                           ELSE j.now_v::text END, '—') AS words
          FROM judged j
    ), bodies AS (
        SELECT w.user_id, w.division,
               count(*) FILTER (WHERE w.verdict = 'outside') AS moved,
               concat_ws('. ',
                   'Outside normal range: ' || string_agg(w.words || CASE WHEN w.now_v > w.high THEN ' (high)' ELSE ' (low)' END, ' · ' ORDER BY w.sort)
                       FILTER (WHERE w.verdict = 'outside'),
                   'Within normal range: ' || string_agg(w.words, ' · ' ORDER BY w.sort) FILTER (WHERE w.verdict = 'normal'),
                   'History too short to judge: ' || string_agg(w.words, ' · ' ORDER BY w.sort) FILTER (WHERE w.verdict = 'short')) AS body
          FROM worded w
         GROUP BY w.user_id, w.division
    )
    INSERT INTO public.notifications (user_id, kind, severity, title, body, link, source, dedupe_key)
    SELECT b.user_id, 'metric-digest', CASE WHEN b.moved > 0 THEN 'warning' ELSE 'info' END,
           'Weekly numbers' || coalesce(' · ' || b.division, '')
               || CASE WHEN b.moved > 0 THEN ' · ' || b.moved || ' to look at' ELSE '' END,
           b.body, '/divisions', 'rule', 'metric-digest:' || v_week
      FROM bodies b
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;

INSERT INTO public.notification_rules (kind, version, note)
VALUES ('metric-digest', 2, 'Judges each number against its own monthly history')
ON CONFLICT (kind) DO UPDATE SET version = EXCLUDED.version, changed_on = public.ist_today(), note = EXCLUDED.note;
