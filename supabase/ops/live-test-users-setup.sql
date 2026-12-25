-- Prefer a local or branch database. If run on live, the Director and desk accounts see real data:
-- run the cleanup straight after the test.
-- Live click-through test setup (2026-12-05). Undo with live-test-users-cleanup.sql.
-- Needs these 7 auth users made first in Dashboard → Authentication → Users
-- (Add user, "Auto Confirm User" on; the owner sets the passwords):
--   t.director@surya.test  t.hod@surya.test     t.scientist@surya.test  t.tech@surya.test
--   t.desk@surya.test      t.student@surya.test t.projstaff@surya.test
-- Everything below is marked TEST or division TST; no real record is changed.
DO $$
DECLARE
    u record;
    v_id uuid;
    v_person uuid;
BEGIN
    INSERT INTO public.divisions ("divCode", "divName", "divHoD", "divHoDID", "divStatus")
    VALUES ('TST', 'TEST Division', 'TEST Head', 'TEST-S-HOD', 'Active')
    ON CONFLICT ("divCode") DO NOTHING;

    FOR u IN SELECT * FROM (VALUES
        ('t.director@surya.test',  'Director',     NULL,  'TEST-S-DIR',  'TEST Director',  '1975-01-01'),
        ('t.hod@surya.test',       'HOD',          'TST', 'TEST-S-HOD',  'TEST Head',      '1972-01-01'),
        ('t.scientist@surya.test', 'Scientist',    'TST', 'TEST-S-SCI',  'TEST Scientist', '1967-02-15'),
        ('t.tech@surya.test',      'Technician',   'TST', 'TEST-S-TECH', 'TEST Technician','1985-01-01'),
        ('t.desk@surya.test',      'Technician',   NULL,  'TEST-S-DESK', 'TEST Desk Officer','1988-01-01'),
        ('t.student@surya.test',   'Student',      'TST', NULL, NULL, NULL),
        ('t.projstaff@surya.test', 'ProjectStaff', 'TST', NULL, NULL, NULL)
    ) AS x(email, role, div, staff_id, name, dob)
    LOOP
        SELECT id INTO v_id FROM auth.users WHERE email = u.email;
        IF v_id IS NULL THEN
            RAISE EXCEPTION 'Auth user % not found: add it in Dashboard first', u.email;
        END IF;
        IF u.role <> 'DefaultUser' THEN
            DELETE FROM public.user_roles WHERE user_id = v_id AND role = 'DefaultUser';
        END IF;
        INSERT INTO public.user_roles (user_id, role, division_code, must_change_password)
        VALUES (v_id, u.role, u.div, false)
        ON CONFLICT (user_id, role) DO UPDATE SET division_code = EXCLUDED.division_code;
        UPDATE public.user_profiles SET active_role = u.role, must_change_password = false WHERE user_id = v_id;

        IF u.staff_id IS NOT NULL THEN
            INSERT INTO public.staff ("ID", "Name", "Division", "Designation", "Email", "DOB", "LabCode", user_id)
            VALUES (u.staff_id, u.name, coalesce(u.div, 'TST'), 'TEST', u.email, u.dob, 'AMPRI', v_id)
            ON CONFLICT ("ID") DO UPDATE SET user_id = EXCLUDED.user_id;
        END IF;
    END LOOP;

    -- Desk officer for every desk (no-dues, campus, grievance …).
    INSERT INTO public.module_desks (desk, user_id)
    SELECT d, (SELECT id FROM auth.users WHERE email = 't.desk@surya.test')
      FROM unnest(ARRAY['rooms','hospitality','safety','library','stores','accounts','it','hostel','gate','campus','grievance']) AS d
    ON CONFLICT DO NOTHING;

    -- Project: closes within 12 months; money ahead of time (red bar on HoD home).
    INSERT INTO public.projects ("ProjectID", "ProjectNo", "ProjectName", "FundType", "ProjectStatus",
        "StartDate", "CompletioDate", "SanctionedCost", "UtilizedAmount", "PrincipalInvestigator",
        "DivisionCode", pi_staff_id)
    VALUES ('TEST-PRJ-1', 'TEST001', 'TEST Project', 'GAP', 'Active',
        '2025-01-01', '2027-01-31', '1000000', '900000', 'TEST Scientist', 'TST', 'TEST-S-SCI')
    ON CONFLICT ("ProjectID") DO NOTHING;

    INSERT INTO public.equipment ("UInsID", "Name", "Division", "WorkingStatus", "Location", owner_user_id)
    VALUES ('TEST-EQ-1', 'TEST Instrument', 'TST', 'Working', 'TEST Lab',
            (SELECT id FROM auth.users WHERE email = 't.tech@surya.test'))
    ON CONFLICT ("UInsID") DO NOTHING;
    -- The technician home reads equipment_in_charge, not owner_user_id.
    INSERT INTO public.equipment_in_charge (equipment_id, staff_id)
    SELECT 'TEST-EQ-1', 'TEST-S-TECH'
     WHERE NOT EXISTS (SELECT 1 FROM public.equipment_in_charge WHERE equipment_id = 'TEST-EQ-1');

    INSERT INTO public.phd_students ("EnrollmentNo", "StudentName", "SupervisorName", "CurrentStatus",
        "DivisionCode", supervisor_staff_id, project_id, fellowship_end, user_id)
    VALUES ('TEST-PHD-1', 'TEST Student', 'TEST Scientist', 'Ongoing', 'TST', 'TEST-S-SCI', 'TEST-PRJ-1',
            '2027-02-28', (SELECT id FROM auth.users WHERE email = 't.student@surya.test'))
    ON CONFLICT ("EnrollmentNo") DO NOTHING;

    -- Project staff contract ending in ~6 weeks (HoD exception + extend-or-end ladder).
    SELECT id INTO v_person FROM public.project_staff_persons WHERE name = 'TEST Project Staff';
    IF v_person IS NULL THEN
        INSERT INTO public.project_staff_persons (name, user_id)
        VALUES ('TEST Project Staff', (SELECT id FROM auth.users WHERE email = 't.projstaff@surya.test'))
        RETURNING id INTO v_person;
        INSERT INTO public.project_engagements (person_id, project_id, position_code, from_on, to_on)
        VALUES (v_person, 'TEST-PRJ-1', 'Project Associate-I', '2025-02-01', '2027-01-15');
    END IF;
END $$;
