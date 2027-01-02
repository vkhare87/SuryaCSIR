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
