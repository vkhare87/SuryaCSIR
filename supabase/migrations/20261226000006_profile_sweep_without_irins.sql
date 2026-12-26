-- IRINS papers are shown on the Research profile tab. Since whole paper lists are
-- synced, counting them here would ask every scientist to confirm hundreds of items a week.
-- Same function as the baseline, with one more condition. Grants stay as they are.
CREATE OR REPLACE FUNCTION public.profile_consistency_sweep()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    s       record;
    v_n     integer := 0;
    v_id    uuid;
    v_event uuid;
BEGIN
    FOR s IN
        SELECT st."ID" AS staff_id, st.user_id, st."Division" AS division,
               count(*) AS issues, string_agg(DISTINCT i.kind, ', ') AS kinds
          FROM public.profile_consistency_issues(NULL) i
          JOIN public.staff st ON st."ID" = i.staff_id
         WHERE st.user_id IS NOT NULL
           AND i.kind <> 'IRINS_OUTPUT_NOT_IN_SURYA'
           AND NOT EXISTS (SELECT 1 FROM public.contribution_requests c
                            WHERE left(c.dedupe_key, length('profile:' || st."ID" || ':')) = 'profile:' || st."ID" || ':'
                              AND c.status NOT IN ('done', 'declined'))
         GROUP BY st."ID", st.user_id, st."Division"
    LOOP
        v_id := NULL;
        INSERT INTO public.contribution_requests
            (domain, record_ref, division_code, title, reason, link, requested_by, assignee_id, dedupe_key)
        VALUES ('staff', s.staff_id, s.division, 'Check your research profile',
                s.issues || ' item(s) to confirm: ' || s.kinds, '/me', NULL, s.user_id,
                'profile:' || s.staff_id || ':' || public.ist_today())
        ON CONFLICT (dedupe_key) DO NOTHING
        RETURNING id INTO v_id;

        IF v_id IS NOT NULL THEN
            v_n := v_n + 1;
            INSERT INTO public.contribution_request_events (request_id, actor_id, action, from_status, to_status)
            VALUES (v_id, NULL, 'created', NULL, 'open') RETURNING id INTO v_event;
            INSERT INTO public.notifications (user_id, kind, severity, title, body, link, dedupe_key)
            VALUES (s.user_id, 'contribution', 'info', 'Check your research profile',
                    s.issues || ' item(s) where your profile and the records disagree',
                    '/work?r=' || v_id, 'contribution:' || v_id || ':' || v_event)
            ON CONFLICT (user_id, dedupe_key) DO NOTHING;
        END IF;
    END LOOP;
    RETURN v_n;
END;
$$;
