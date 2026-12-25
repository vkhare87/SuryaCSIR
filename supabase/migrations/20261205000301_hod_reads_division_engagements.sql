-- The HoD home lists project staff contracts ending within 90 days (HH1), but a
-- division head could read only engagements on projects they were a party to.
-- Add a read for the head of the project's division; project_staff_persons
-- already follows engagement visibility, so the names come with it.
DROP POLICY IF EXISTS "project_engagements_select_division_head" ON public.project_engagements;
CREATE POLICY "project_engagements_select_division_head" ON public.project_engagements
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.projects pr
         WHERE pr."ProjectID" = project_engagements.project_id
           AND pr."DivisionCode" = ANY (public.caller_division_codes())
    ));
