-- Two stage lists: project staff are engaged through a walk-in interview, permanent staff through tests.
-- This function is the one server copy of the lists (client copy: src/lib/recruitment/drives.ts).
CREATE OR REPLACE FUNCTION public.recruitment_stages(p_category text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public AS $$
    SELECT CASE p_category
        WHEN 'Project' THEN ARRAY['Application', 'Walk-in Interview', 'Offer Letter Issued', 'Closed']
        ELSE ARRAY['Application Started', 'Application Closed', 'Screening', 'Trade Test Due', 'Written Test Due',
                   'Document Verification Pending', 'Offer Letter Issued', 'Closed'] END
$$;
REVOKE ALL ON FUNCTION public.recruitment_stages(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recruitment_stages(text) TO authenticated, service_role;

ALTER TABLE public.vacancy_advertisements DROP CONSTRAINT vacancy_advertisements_drive_stage_check;
-- The first stage depends on the category, so the trigger below sets it.
ALTER TABLE public.vacancy_advertisements ALTER COLUMN drive_stage DROP DEFAULT;

-- Existing drives move to the matching new stage, and the stage log says so.
-- Project 'Selection' becomes 'Walk-in Interview': the result is out, but no offer letter is on record.
WITH map(category, old_stage, new_stage) AS (VALUES
    ('Project',   'Advertised',          'Application'),
    ('Project',   'Applications Closed', 'Application'),
    ('Project',   'Screening',           'Application'),
    ('Project',   'Interviews',          'Walk-in Interview'),
    ('Project',   'Selection',           'Walk-in Interview'),
    ('Project',   'Offers Issued',       'Offer Letter Issued'),
    ('Project',   'Joined',              'Offer Letter Issued'),
    ('Permanent', 'Advertised',          'Application Started'),
    ('Permanent', 'Applications Closed', 'Application Closed'),
    ('Permanent', 'Interviews',          'Written Test Due'),
    ('Permanent', 'Selection',           'Document Verification Pending'),
    ('Permanent', 'Offers Issued',       'Offer Letter Issued'),
    ('Permanent', 'Joined',              'Offer Letter Issued')
), moved AS (
    UPDATE public.vacancy_advertisements a SET drive_stage = m.new_stage
      FROM map m WHERE a.staff_category = m.category AND a.drive_stage = m.old_stage
    RETURNING a.id, m.old_stage, m.new_stage
)
INSERT INTO public.recruitment_events (advt_id, from_stage, to_stage, note)
SELECT id, old_stage, new_stage, 'Stage list changed' FROM moved;

ALTER TABLE public.vacancy_advertisements ADD CONSTRAINT vacancy_advertisements_drive_stage_check
    CHECK (drive_stage = ANY (public.recruitment_stages(staff_category)));

CREATE OR REPLACE FUNCTION public.vacancy_advertisements_guard_stage()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.drive_stage IS NULL OR current_user IN ('authenticated', 'anon') THEN
            NEW.drive_stage := (public.recruitment_stages(NEW.staff_category))[1];
        END IF;
    ELSIF current_user IN ('authenticated', 'anon') AND NEW.drive_stage IS DISTINCT FROM OLD.drive_stage THEN
        RAISE EXCEPTION 'A drive moves stage only through recruitment_advance';
    END IF;
    RETURN NEW;
END;
$$;

-- A drive moves forward, never back. It may pass over a stage: a Scientist post has no trade test.
-- Closing the drive also closes the advertisement, so it leaves the open positions count.
CREATE OR REPLACE FUNCTION public.recruitment_advance(p_advt_id text, p_stage text, p_document_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_stages text[];
    v_from   text;
    v_advt   public.vacancy_advertisements%ROWTYPE;
BEGIN
    IF NOT coalesce(public.caller_has_role('HRAdmin') OR public.caller_has_role('MasterAdmin'), false) THEN
        RAISE EXCEPTION 'Only HR moves a recruitment drive';
    END IF;
    SELECT * INTO v_advt FROM public.vacancy_advertisements WHERE id::text = p_advt_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Advertisement not found'; END IF;
    v_from := v_advt.drive_stage;
    v_stages := public.recruitment_stages(v_advt.staff_category);
    IF NOT coalesce(p_stage = ANY (v_stages), false) THEN
        RAISE EXCEPTION 'Unknown stage for % staff: %', lower(v_advt.staff_category), p_stage;
    END IF;
    IF v_from = 'Closed' THEN RAISE EXCEPTION 'The drive is closed'; END IF;
    IF array_position(v_stages, p_stage) <= array_position(v_stages, v_from) THEN
        RAISE EXCEPTION 'The drive is at %; it can only move forward', v_from;
    END IF;
    UPDATE public.vacancy_advertisements
       SET drive_stage = p_stage,
           status = CASE WHEN p_stage = 'Closed' AND status <> 'Cancelled' THEN 'Closed' ELSE status END
     WHERE id = v_advt.id;
    INSERT INTO public.recruitment_events (advt_id, actor, from_stage, to_stage, document_id, note)
    VALUES (v_advt.id, auth.uid(), v_from, p_stage, p_document_id, nullif(btrim(p_note), ''));
END;
$$;
