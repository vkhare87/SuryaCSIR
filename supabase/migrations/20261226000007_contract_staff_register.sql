-- Contract staff in one register: which service and contractor each person comes from, and their unit in a division.
-- Contact and family details sit in their own table, because a division head may read contract_staff
-- but has no need of a home address or an identity number. Of Aadhaar only the last four digits are kept.

-- The id had no default, so adding a person by hand failed.
ALTER TABLE public.contract_staff ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.contract_staff
    ADD COLUMN IF NOT EXISTS service text,
    ADD COLUMN IF NOT EXISTS contractor text,
    ADD COLUMN IF NOT EXISTS unit text;

CREATE TABLE IF NOT EXISTS public.contract_staff_private (
    contract_staff_id text PRIMARY KEY REFERENCES public.contract_staff(id) ON DELETE CASCADE,
    father_name text,
    mother_name text,
    mobile text,
    alternate_mobile text,
    residential_address text,
    permanent_address text,
    aadhaar_last4 text CHECK (aadhaar_last4 ~ '^\d{4}$')
);
ALTER TABLE public.contract_staff_private ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contract_staff_private FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contract_staff_private TO authenticated;
GRANT ALL ON public.contract_staff_private TO service_role;
CREATE POLICY contract_staff_private_hr ON public.contract_staff_private FOR ALL TO authenticated
    USING (public.user_has_role('HRAdmin') OR public.user_has_role('MasterAdmin'))
    WITH CHECK (public.user_has_role('HRAdmin') OR public.user_has_role('MasterAdmin'));

-- Saves both halves of a person together. Invoker: row security decides who may.
-- p_id NULL adds a person. Columns that the form does not show stay as they are.
CREATE OR REPLACE FUNCTION public.contract_staff_save(p_id text, p_person jsonb, p_private jsonb)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    v     public.contract_staff := jsonb_populate_record(NULL::public.contract_staff, p_person);
    v_prv public.contract_staff_private := jsonb_populate_record(NULL::public.contract_staff_private, p_private);
    v_id  text;
BEGIN
    IF coalesce(btrim(v."Name"), '') = '' THEN RAISE EXCEPTION 'Name is required'; END IF;
    IF p_id IS NULL THEN
        INSERT INTO public.contract_staff ("Name", "Designation", "Division", service, contractor, unit, "DateOfJoining", "ContractEndDate")
        VALUES (btrim(v."Name"), v."Designation", v."Division", v.service, v.contractor, v.unit, v."DateOfJoining", v."ContractEndDate")
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.contract_staff c
           SET "Name" = btrim(v."Name"), "Designation" = v."Designation", "Division" = v."Division", service = v.service,
               contractor = v.contractor, unit = v.unit, "DateOfJoining" = v."DateOfJoining", "ContractEndDate" = v."ContractEndDate"
         WHERE c.id = p_id RETURNING c.id INTO v_id;
        IF v_id IS NULL THEN RAISE EXCEPTION 'Nothing was saved. You may not change this record, or it no longer exists.'; END IF;
    END IF;
    v_prv.contract_staff_id := v_id;
    INSERT INTO public.contract_staff_private SELECT v_prv.*
    ON CONFLICT (contract_staff_id) DO UPDATE
       SET father_name = excluded.father_name, mother_name = excluded.mother_name, mobile = excluded.mobile,
           alternate_mobile = excluded.alternate_mobile, residential_address = excluded.residential_address,
           permanent_address = excluded.permanent_address, aadhaar_last4 = excluded.aadhaar_last4;
    RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.contract_staff_save(text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contract_staff_save(text, jsonb, jsonb) TO authenticated;

-- Who added, changed or deleted a person. Not on the private table: the log would copy the details out of it.
CREATE TRIGGER contract_staff_platform_audit
    AFTER INSERT OR UPDATE OR DELETE ON public.contract_staff
    FOR EACH ROW EXECUTE FUNCTION public.platform_audit_row('id');
