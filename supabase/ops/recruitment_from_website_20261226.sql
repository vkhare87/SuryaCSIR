-- Recruitment drives from the AMPRI careers page (https://ampri.res.in/hi/?page_id=343), read 2026-12-26.
-- Covers the two current tabs. Left out: the archive tabs, and adverts run by other bodies (AIIMS JRF, AcSIR).
-- One transaction: all or nothing. A second run stops at the check below and changes nothing.
-- Live has uuid ids and the repo has text ids; gen_random_uuid() fits both, so rows are matched by advt_no.
--
-- status:      Open = applications open; Published = applications closed, no result yet; Closed = result declared.
-- drive_stage: the last step the website shows. HR moves it on in the app.
--              Uses the stage names from before migration 20261226000002, which renames these rows. Ran on live 2026-12-26.
-- created_at follows issue_date, because the page sorts and counts "days open" by it.
BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.vacancy_advertisements WHERE advt_no IN ('PROJ-08/2026', 'RECT-03/2025')) THEN
        RAISE EXCEPTION 'Already loaded: these adverts exist';
    END IF;
END $$;

INSERT INTO public.vacancy_advertisements
    (id, advt_no, title, staff_category, status, drive_stage, issue_date, closing_date, created_at, description)
SELECT gen_random_uuid(), v.no, v.title, v.category, v.status, v.stage, v.issued::date, v.closes::date, v.issued::date,
       'Source: https://ampri.res.in/hi/' || v.src
  FROM (VALUES
    ('PROJ-08/2026', 'Engagement of Project Staff (PROJ-08/2026)', 'Project', 'Open',   'Advertised', '2026-12-16', '2027-01-03', 'wp-content/uploads/2026/12/Advt-PROJ-082026.pdf'),
    ('PROJ-07/2026', 'Engagement of Project Staff (PROJ-07/2026)', 'Project', 'Closed', 'Selection',  '2026-10-14', '2026-10-28', 'wp-content/uploads/2026/10/Advt-PROJ-072026.pdf'),
    ('PROJ-06/2026', 'Engagement of Project Staff (PROJ-06/2026)', 'Project', 'Closed', 'Selection',  '2026-08-29', '2026-09-15', 'wp-content/uploads/2026/08/Advt-PROJ-062026.pdf'),
    ('PROJ-05/2026', 'Engagement of Project Staff (PROJ-05/2026)', 'Project', 'Closed', 'Selection',  '2026-07-24', '2026-08-09', 'wp-content/uploads/2026/07/Advt-PROJ-052026.pdf'),
    ('PROJ-04/2026', 'Engagement of Project Staff (PROJ-04/2026)', 'Project', 'Closed', 'Selection',  '2026-06-16', '2026-06-30', 'wp-content/uploads/2026/06/Advt-PROJ-042026.pdf'),
    ('PROJ-03/2026', 'Engagement of Project Staff (PROJ-03/2026)', 'Project', 'Closed', 'Selection',  '2026-05-12', '2026-05-27', 'wp-content/uploads/2026/05/Advt-PROJ-032026.pdf'),
    ('PROJ-02/2026', 'Engagement of Project Staff (PROJ-02/2026)', 'Project', 'Closed', 'Selection',  '2026-04-01', '2026-04-17', 'wp-content/uploads/2026/03/Advt-PROJ-02-2026.pdf'),
    ('PROJ-01/2026', 'Engagement of Project Staff (PROJ-01/2026)', 'Project', 'Closed', 'Selection',  '2026-01-21', '2026-02-11', 'wp-content/uploads/2026/01/Advt-PROJ-01-2026.pdf'),
    ('CONS-01/2026', 'Engagement of Consultant (CONS-01/2026)',    'Project', 'Closed', 'Selection',  '2026-03-27', '2026-04-16', 'wp-content/uploads/2026/03/C-01-2026-Consultant-English.pdf'),
    ('RECT-04/2025', 'Recruitment of Technical Assistants and Technician (1) (RECT-04/2025)', 'Permanent', 'Closed', 'Selection', '2025-12-10', '2026-01-04', '?page_id=9512'),
    ('RECT-02/2026', 'Recruitment of Technical Officer, Security Officer, Security Assistant, Technician (1) and Multi Tasking Staff (RECT-02/2026)',
                                                                   'Permanent', 'Published', 'Applications Closed', '2026-10-07', '2026-11-23', '?page_id=11080'),
    ('RECT-01/2026', 'Recruitment of Junior Hindi Translator and Multi Tasking Staff (RECT-01/2026)',
                                                                   'Permanent', 'Published', 'Applications Closed', '2026-01-29', '2026-02-19', '?page_id=9729'),
    ('RECT-03/2025', 'Recruitment of Scientist and Senior Scientist (RECT-03/2025)', 'Permanent', 'Published', 'Applications Closed', '2025-11-18', '2025-12-10', '?page_id=9334')
  ) AS v(no, title, category, status, stage, issued, closes, src);

-- pay: A and B are the two usual two-rate scales; any other value is the text itself.
INSERT INTO public.vacancy_posts (id, post_code, advertisement_id, designation, no_of_positions, age_limit, pay_level, status)
SELECT gen_random_uuid(), p.code, a.id, p.designation, p.n, p.age || ' years',
       CASE p.pay WHEN 'A' THEN 'Rs. 31,000 + HRA with NET/GATE; Rs. 25,000 + HRA for others'
                  WHEN 'B' THEN 'Rs. 35,000 + HRA with NET/GATE; Rs. 28,000 + HRA for others'
                  ELSE p.pay END,
       CASE WHEN p.advt = 'RECT-01/2026' AND p.code = 'MTS' THEN 'Cancelled'
            WHEN a.status = 'Closed' THEN 'Closed' ELSE 'Open' END
  FROM (VALUES
    ('PROJ-08/2026', '01', 'Research Associate-I', 1, 40, 'Rs. 58,000 + HRA'),
    ('PROJ-08/2026', '02', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-08/2026', '03', 'Project Associate-I', 1, 35, 'A'),

    ('PROJ-07/2026', '01', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-07/2026', '02', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-07/2026', '03', 'Project Assistant-II', 1, 35, 'Rs. 20,000 + HRA'),
    ('PROJ-07/2026', '04', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-07/2026', '05', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-07/2026', '06', 'Project Associate-I', 2, 35, 'A'),
    ('PROJ-07/2026', '07', 'Project Associate-I', 1, 35, 'A'),

    ('PROJ-06/2026', '01', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-06/2026', '02', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-06/2026', '03', 'Project Associate-I', 2, 35, 'A'),
    ('PROJ-06/2026', '04', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-06/2026', '05', 'Junior Research Fellow', 1, 35, 'Rs. 37,000 + HRA in years 1 and 2; Rs. 42,000 + HRA in year 3'),
    ('PROJ-06/2026', '06', 'Project Research Scientist-I', 1, 35, 'Rs. 56,000 + HRA'),

    ('PROJ-05/2026', '01', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-05/2026', '02', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '03', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '04', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '05', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '06', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '07', 'Project Associate-I', 2, 35, 'A'),
    ('PROJ-05/2026', '08', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-05/2026', '09', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '10', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '11', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-05/2026', '12', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '13', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '14', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-05/2026', '15', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '16', 'Project Associate-II', 2, 35, 'B'),
    ('PROJ-05/2026', '17', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-05/2026', '18', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-05/2026', '19', 'Project Associate-II', 1, 35, 'B'),

    ('PROJ-04/2026', '01', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-04/2026', '02', 'Project Associate-II', 3, 35, 'B'),
    ('PROJ-04/2026', '03', 'Project Associate-I', 2, 35, 'A'),
    ('PROJ-04/2026', '04', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-04/2026', '05', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-04/2026', '06', 'Project Scientist-I', 2, 35, 'Rs. 56,000 + HRA'),
    ('PROJ-04/2026', '07', 'Project Associate-I', 2, 35, 'A'),
    ('PROJ-04/2026', '08', 'Project Assistant-II', 1, 35, 'Rs. 20,000 + HRA'),

    ('PROJ-03/2026', '01', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-03/2026', '02', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-03/2026', '03', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-03/2026', '04', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-03/2026', '05', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-03/2026', '06', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-03/2026', '07', 'Project Associate-I', 2, 35, 'A'),
    ('PROJ-03/2026', '08', 'Principal Project Associate', 1, 40, 'Rs. 49,000 + HRA'),
    ('PROJ-03/2026', '09', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-03/2026', '10', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-03/2026', '11', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-03/2026', '12', 'Project Assistant-II', 1, 35, 'Rs. 20,000 + HRA'),
    ('PROJ-03/2026', '13', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-03/2026', '14', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-03/2026', '15', 'Project Scientist-I', 1, 35, 'Rs. 56,000 + HRA'),
    ('PROJ-03/2026', '16', 'Project Scientist-I', 1, 35, 'Rs. 56,000 + HRA'),
    ('PROJ-03/2026', '17', 'Project Assistant-II', 2, 35, 'Rs. 20,000 + HRA'),
    ('PROJ-03/2026', '18', 'Project Associate-I', 3, 35, 'Rs. 25,000 + HRA'),

    ('PROJ-02/2026', '01', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-02/2026', '02', 'Project Associate-II', 2, 35, 'B'),
    ('PROJ-02/2026', '03', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-02/2026', '04', 'Project Assistant-II', 1, 35, 'Rs. 20,000 + HRA'),
    ('PROJ-02/2026', '05', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-02/2026', '06', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-02/2026', '07', 'Project Research Scientist-II', 1, 40, 'Rs. 67,000 + HRA'),
    ('PROJ-02/2026', '08', 'Project Associate-I', 1, 35, 'Rs. 25,000 + HRA'),
    ('PROJ-02/2026', '09', 'Project Associate-II', 1, 35, 'Rs. 28,000 + HRA'),
    ('PROJ-02/2026', '10', 'Project Associate-I', 2, 35, 'Rs. 25,000 + HRA'),
    ('PROJ-02/2026', '11', 'Project Associate-I', 2, 35, 'Rs. 25,000 + HRA'),
    ('PROJ-02/2026', '12', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-02/2026', '13', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-02/2026', '14', 'Project Associate-I', 2, 35, 'A'),
    ('PROJ-02/2026', '15', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-02/2026', '16', 'Project Associate-I', 1, 35, 'A'),

    ('PROJ-01/2026', '01', 'Project Associate-I', 1, 35, 'Rs. 25,000 + HRA'),
    ('PROJ-01/2026', '02', 'Project Associate-I', 2, 35, 'A'),
    ('PROJ-01/2026', '03', 'Project Assistant-II', 1, 35, 'Rs. 20,000 + HRA'),
    ('PROJ-01/2026', '04', 'Senior Project Associate', 1, 40, 'Rs. 42,000 + HRA'),
    ('PROJ-01/2026', '05', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-01/2026', '06', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-01/2026', '07', 'Project Scientist-II (Non-Medical)', 1, 40, 'Rs. 67,000 + HRA'),
    ('PROJ-01/2026', '08', 'Project Associate-I', 1, 35, 'Rs. 25,000 + HRA'),
    ('PROJ-01/2026', '09', 'Project Associate-II', 1, 35, 'B'),
    ('PROJ-01/2026', '10', 'Principal Project Associate', 1, 40, 'Rs. 49,000 + HRA'),
    ('PROJ-01/2026', '11', 'Project Associate-I', 1, 35, 'A'),
    ('PROJ-01/2026', '12', 'Project Associate-I', 1, 35, 'A'),

    ('CONS-01/2026', 'C-01', 'Secretarial Consultant', 1, 64, 'Fixed from last basic pay, as per DoE rules'),

    ('RECT-04/2025', 'TA',  'Technical Assistant', 5, 28, 'Level 6'),
    ('RECT-04/2025', 'T1',  'Technician (1)', 8, 28, 'Level 2'),
    ('RECT-02/2026', 'TO',  'Technical Officer', 7, 30, 'Level 7'),
    ('RECT-02/2026', 'SO',  'Security Officer', 1, 35, 'Level 7'),
    ('RECT-02/2026', 'SA',  'Security Assistant', 1, 28, 'Level 6'),
    ('RECT-02/2026', 'T1',  'Technician (1)', 4, 28, 'Level 2'),
    ('RECT-02/2026', 'MTS', 'Multi Tasking Staff', 1, 25, 'Level 1'),
    ('RECT-01/2026', 'JHT', 'Junior Hindi Translator', 1, 30, 'Level 6'),
    ('RECT-01/2026', 'MTS', 'Multi Tasking Staff', 3, 25, 'Level 1'),
    ('RECT-03/2025', 'SCI', 'Scientist', 17, 32, 'Level 11'),
    ('RECT-03/2025', 'SRS', 'Senior Scientist', 3, 37, 'Level 12')
  ) AS p(advt, code, designation, n, age, pay)
  JOIN public.vacancy_advertisements a ON a.advt_no = p.advt;

-- The dated step the website shows for each drive. actor stays empty: no SURYA user made these moves.
INSERT INTO public.recruitment_events (advt_id, at, from_stage, to_stage, note)
SELECT a.id, e.on_date::date, NULL, a.drive_stage, 'From the AMPRI website: ' || e.note
  FROM (VALUES
    ('PROJ-07/2026', '2026-11-12', 'result notice'),
    ('PROJ-06/2026', '2026-09-23', 'result notice'),
    ('PROJ-05/2026', '2026-08-31', 'result notice'),
    ('PROJ-04/2026', '2026-07-17', 'result notice'),
    ('PROJ-03/2026', '2026-06-12', 'result notice'),
    ('PROJ-02/2026', '2026-05-07', 'result notice for post code 02; the other results came on 2026-04-27'),
    ('PROJ-01/2026', '2026-04-13', 'result notice for post codes 02 and 07; the other results came on 2026-03-16'),
    ('CONS-01/2026', '2026-06-10', 'result notice'),
    ('RECT-04/2025', '2026-12-14', 'selected panel and wait list declared'),
    ('RECT-02/2026', '2026-11-23', 'last date for applications, after extension (13 Nov for Technical Officer and Technician)'),
    ('RECT-01/2026', '2026-02-19', 'last date for applications'),
    ('RECT-01/2026', '2026-10-05', 'Multi Tasking Staff posts cancelled'),
    ('RECT-03/2025', '2025-12-10', 'last date for applications')
  ) AS e(advt, on_date, note)
  JOIN public.vacancy_advertisements a ON a.advt_no = e.advt;

COMMIT;
