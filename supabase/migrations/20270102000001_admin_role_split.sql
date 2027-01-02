-- HR Admin and IT Admin (SystemAdmin) do the daily work. MasterAdmin may still do
-- everything, but work is sent to them only while nobody else covers the role.
-- Design: docs/superpowers/specs/2027-01-02-admin-role-split-design.md

-- --- 1. Who covers a role ---

-- Real holders of any of the roles (an acting charge counts), with `active` = has signed in
-- and has not left. MasterAdmin holds HRAdmin and SystemAdmin automatically: not a real holder.
CREATE OR REPLACE FUNCTION public.role_real_holders(p_roles text[])
RETURNS TABLE(user_id uuid, active boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT h.user_id,
           COALESCE(bool_or(up.last_seen_at IS NOT NULL), false)
           AND NOT EXISTS (SELECT 1 FROM public.staff s WHERE s.user_id = h.user_id AND s.archived_on IS NOT NULL)
      FROM (
          SELECT ur.user_id
            FROM public.user_roles ur
           WHERE ur.role = ANY (p_roles)
             AND NOT (ur.role IN ('HRAdmin', 'SystemAdmin')
                      AND EXISTS (SELECT 1 FROM public.user_roles m
                                   WHERE m.user_id = ur.user_id AND m.role = 'MasterAdmin'))
          UNION
          SELECT aa.acting_user_id
            FROM public.acting_assignments aa
           WHERE aa.role = ANY (p_roles)
             AND public.ist_today() BETWEEN aa.from_on AND aa.to_on
      ) h
      LEFT JOIN public.user_profiles up ON up.user_id = h.user_id
     GROUP BY h.user_id;
$$;

-- Who gets the work of these roles: the real holders, and every MasterAdmin while none of them is active.
CREATE OR REPLACE FUNCTION public.duty_holders(p_roles text[])
RETURNS TABLE(user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT h.user_id FROM public.role_real_holders(p_roles) h
    UNION
    SELECT m.user_id
      FROM public.user_roles m
     WHERE m.role = 'MasterAdmin'
       AND NOT EXISTS (SELECT 1 FROM public.role_real_holders(p_roles) a WHERE a.active);
$$;

CREATE OR REPLACE FUNCTION public.caller_on_duty(p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (SELECT 1 FROM public.duty_holders(p_roles) d WHERE d.user_id = (SELECT auth.uid()));
$$;

CREATE OR REPLACE FUNCTION public.admin_role_cover()
RETURNS TABLE(role text, holders integer, covered boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT COALESCE(public.user_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'not authorized';
    END IF;
    RETURN QUERY
    SELECT r.name, count(h.user_id)::integer, COALESCE(bool_or(h.active), false)
      FROM unnest(ARRAY['Director', 'HRAdmin', 'SystemAdmin', 'FinanceAdmin', 'PME', 'BD']) AS r(name)
      LEFT JOIN LATERAL public.role_real_holders(ARRAY[r.name]) h ON true
     GROUP BY r.name;
END;
$$;

REVOKE ALL ON FUNCTION public.role_real_holders(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.duty_holders(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caller_on_duty(text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_role_cover() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.role_real_holders(text[]), public.duty_holders(text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.caller_on_duty(text[]), public.admin_role_cover() TO authenticated, service_role;

-- --- 2. Who may give a role ---

CREATE OR REPLACE FUNCTION public.admin_set_user_roles(p_user_id uuid, p_roles text[], p_active_role text, p_division text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_allowed     text[] := ARRAY[
        'Director','DivisionHead','HOD','Scientist','Technician',
        'HRAdmin','FinanceAdmin','SystemAdmin','MasterAdmin','Student',
        'ProjectStaff','Guest','DefaultUser','EmpoweredCommittee','PME','BD'
    ];
    v_role        text;
    v_current     text[];
    v_added       text[];
    v_removed     text[];
    v_caller      uuid := auth.uid();
    v_guarded     text;
BEGIN
    -- 1. Authz
    IF NOT (public.user_has_role('SystemAdmin') OR public.user_has_role('MasterAdmin')) THEN
        RAISE EXCEPTION 'not authorized';
    END IF;

    -- 2. Validation
    IF array_length(p_roles, 1) IS NULL THEN
        RAISE EXCEPTION 'no roles selected';
    END IF;
    FOREACH v_role IN ARRAY p_roles LOOP
        IF NOT (v_role = ANY(v_allowed)) THEN
            RAISE EXCEPTION 'invalid role: %', v_role;
        END IF;
    END LOOP;
    IF NOT (p_active_role = ANY(p_roles)) THEN
        RAISE EXCEPTION 'active role must be one of the assigned roles';
    END IF;

    -- A MasterAdmin also works as HR Admin and IT Admin (the role switch needs the rows).
    IF 'MasterAdmin' = ANY(p_roles) THEN
        p_roles := ARRAY(SELECT DISTINCT unnest(p_roles || ARRAY['HRAdmin', 'SystemAdmin']));
    END IF;

    -- Current roles for the target user.
    SELECT COALESCE(array_agg(role), ARRAY[]::text[]) INTO v_current
        FROM public.user_roles WHERE user_id = p_user_id;

    -- 3. Only a MasterAdmin gives or removes an admin role or the Director role.
    IF NOT COALESCE(public.user_has_role('MasterAdmin'), false) THEN
        SELECT g INTO v_guarded
          FROM unnest(ARRAY['MasterAdmin', 'Director', 'HRAdmin', 'FinanceAdmin', 'SystemAdmin']) g
         WHERE (g = ANY(p_roles)) IS DISTINCT FROM (g = ANY(v_current))
         LIMIT 1;
        IF v_guarded IS NOT NULL THEN
            RAISE EXCEPTION 'only a MasterAdmin can give or remove this role: %', v_guarded;
        END IF;
    END IF;

    -- A MasterAdmin always remains: one may remove another, never themselves.
    IF p_user_id = v_caller AND 'MasterAdmin' = ANY(v_current) AND NOT ('MasterAdmin' = ANY(p_roles)) THEN
        RAISE EXCEPTION 'cannot remove your own MasterAdmin role';
    END IF;

    -- 4. Diff
    SELECT COALESCE(array_agg(r), ARRAY[]::text[]) INTO v_added
        FROM unnest(p_roles) r WHERE NOT (r = ANY(v_current));
    SELECT COALESCE(array_agg(r), ARRAY[]::text[]) INTO v_removed
        FROM unnest(v_current) r WHERE NOT (r = ANY(p_roles));

    -- 5. Apply
    DELETE FROM public.user_roles
        WHERE user_id = p_user_id AND NOT (role = ANY(p_roles));
    FOREACH v_role IN ARRAY p_roles LOOP
        INSERT INTO public.user_roles (user_id, role, division_code, must_change_password)
        VALUES (p_user_id, v_role, p_division, false)
        ON CONFLICT (user_id, role) DO UPDATE SET division_code = EXCLUDED.division_code;
    END LOOP;

    -- 6. Active role
    UPDATE public.user_profiles SET active_role = p_active_role WHERE user_id = p_user_id;

    -- 7. Audit
    INSERT INTO public.pms_audit_logs (user_id, action, entity_type, entity_id, details)
    VALUES (
        v_caller, 'ROLES_UPDATED', 'user_roles', p_user_id,
        jsonb_build_object(
            'added', to_jsonb(v_added),
            'removed', to_jsonb(v_removed),
            'active_role', p_active_role,
            'division', p_division
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_access_request(p_request_id uuid, p_roles text[], p_division text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
    v_user uuid;
    v_role text;
    v_guarded text;
BEGIN
    IF NOT (public.user_has_role('SystemAdmin') OR public.user_has_role('MasterAdmin')) THEN
        RAISE EXCEPTION 'not authorized';
    END IF;
    IF array_length(p_roles, 1) IS NULL THEN
        RAISE EXCEPTION 'no roles selected';
    END IF;
    SELECT user_id INTO v_user FROM public.access_requests
        WHERE id = p_request_id AND status = 'PENDING';
    IF v_user IS NULL THEN
        RAISE EXCEPTION 'request not found or not pending';
    END IF;

    IF NOT COALESCE(public.user_has_role('MasterAdmin'), false) THEN
        SELECT g INTO v_guarded
          FROM unnest(ARRAY['MasterAdmin', 'Director', 'HRAdmin', 'FinanceAdmin', 'SystemAdmin']) g
         WHERE g = ANY(p_roles)
           AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = v_user AND ur.role = g)
         LIMIT 1;
        IF v_guarded IS NOT NULL THEN
            RAISE EXCEPTION 'only a MasterAdmin can give or remove this role: %', v_guarded;
        END IF;
    END IF;
    IF 'MasterAdmin' = ANY(p_roles) THEN
        p_roles := p_roles || ARRAY(SELECT r FROM unnest(ARRAY['HRAdmin', 'SystemAdmin']) r WHERE NOT (r = ANY(p_roles)));
    END IF;

    FOREACH v_role IN ARRAY p_roles LOOP
        INSERT INTO public.user_roles (user_id, role, division_code, must_change_password)
        VALUES (v_user, v_role, p_division, false)
        ON CONFLICT (user_id, role) DO UPDATE SET division_code = EXCLUDED.division_code;
    END LOOP;

    DELETE FROM public.user_roles WHERE user_id = v_user AND role = 'DefaultUser';
    UPDATE public.user_profiles SET active_role = p_roles[1] WHERE user_id = v_user;

    UPDATE public.access_requests
        SET status = 'APPROVED', review_note = NULL, reviewed_by = auth.uid(), reviewed_at = now()
        WHERE id = p_request_id;
END;
$$;

INSERT INTO public.user_roles (user_id, role, division_code, must_change_password)
SELECT m.user_id, r.role, NULL, false
  FROM public.user_roles m
 CROSS JOIN (VALUES ('HRAdmin'), ('SystemAdmin')) AS r(role)
 WHERE m.role = 'MasterAdmin'
ON CONFLICT (user_id, role) DO NOTHING;

-- --- 3. HR Admin keeps the holiday list too ---

DROP POLICY IF EXISTS "holidays_insert" ON public.holidays;
CREATE POLICY "holidays_insert" ON public.holidays FOR INSERT TO authenticated WITH CHECK ((SELECT public.has_any_role(ARRAY['HRAdmin', 'SystemAdmin', 'MasterAdmin'])));
DROP POLICY IF EXISTS "holidays_update" ON public.holidays;
CREATE POLICY "holidays_update" ON public.holidays FOR UPDATE TO authenticated USING ((SELECT public.has_any_role(ARRAY['HRAdmin', 'SystemAdmin', 'MasterAdmin']))) WITH CHECK ((SELECT public.has_any_role(ARRAY['HRAdmin', 'SystemAdmin', 'MasterAdmin'])));
DROP POLICY IF EXISTS "holidays_delete" ON public.holidays;
CREATE POLICY "holidays_delete" ON public.holidays FOR DELETE TO authenticated USING ((SELECT public.has_any_role(ARRAY['HRAdmin', 'SystemAdmin', 'MasterAdmin'])));
