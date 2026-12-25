-- Prefer a local or branch database; this pair was run once on live (2026-12-05).
-- Removes everything live-test-users-setup.sql made, plus rows the click-through created.
-- Division TST and ids starting TEST- exist only for this test (TST had 0 rows on 2026-12-05).
DO $$
DECLARE
    r record;
    v_users uuid[] := ARRAY(SELECT id FROM auth.users WHERE email IN (
        't.director@surya.test', 't.hod@surya.test', 't.scientist@surya.test', 't.tech@surya.test',
        't.desk@surya.test', 't.student@surya.test', 't.projstaff@surya.test'));
BEGIN
    -- Any public row filed under division TST (technologies, threads, reports, …).
    FOR r IN
        SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND column_name IN ('division_code', 'DivisionCode', 'Division')
           AND table_name IN (SELECT table_name FROM information_schema.tables
                               WHERE table_schema = 'public' AND table_type = 'BASE TABLE')
    LOOP
        EXECUTE format('DELETE FROM public.%I WHERE %I = %L', r.table_name, r.column_name, 'TST');
    END LOOP;

    DELETE FROM public.projects WHERE "ProjectID" = 'TEST-PRJ-1';
    DELETE FROM public.equipment WHERE "UInsID" = 'TEST-EQ-1';
    DELETE FROM public.phd_students WHERE "EnrollmentNo" = 'TEST-PHD-1';
    DELETE FROM public.project_staff_persons WHERE name = 'TEST Project Staff';
    DELETE FROM public.staff WHERE "ID" LIKE 'TEST-S-%';
    DELETE FROM public.divisions WHERE "divCode" = 'TST';
    DELETE FROM public.module_desks WHERE user_id = ANY (v_users);

    -- Rows that hang off the test users cascade with them.
    DELETE FROM auth.users WHERE id = ANY (v_users);
END $$;
