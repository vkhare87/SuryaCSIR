-- staff."Level" is the pay level at entry. Only a MasterAdmin may read it, but everyone who can read a
-- staff row could read the column. The value moves to its own table; the column stays, always empty,
-- so that file uploads and older copies of the app keep working.

CREATE TABLE IF NOT EXISTS public.staff_entry_level (
    -- Deferred: the trigger below writes this row just before the new staff row exists.
    staff_id text PRIMARY KEY REFERENCES public.staff("ID") ON DELETE CASCADE ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED,
    level text NOT NULL
);
ALTER TABLE public.staff_entry_level ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_entry_level FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_entry_level TO authenticated;
GRANT ALL ON public.staff_entry_level TO service_role;
CREATE POLICY staff_entry_level_master ON public.staff_entry_level FOR ALL TO authenticated
    USING (public.user_has_role('MasterAdmin'))
    WITH CHECK (public.user_has_role('MasterAdmin'));

-- Definer: HR may upload an entry level but not read it back. An empty value is not a change,
-- because HR's form cannot show the present one.
CREATE OR REPLACE FUNCTION public.staff_keep_entry_level()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF btrim(coalesce(NEW."Level", '')) <> '' THEN
        INSERT INTO public.staff_entry_level (staff_id, level) VALUES (NEW."ID", btrim(NEW."Level"))
        ON CONFLICT (staff_id) DO UPDATE SET level = excluded.level;
    END IF;
    NEW."Level" := NULL;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.staff_keep_entry_level() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER staff_keep_entry_level
    BEFORE INSERT OR UPDATE OF "Level" ON public.staff
    FOR EACH ROW EXECUTE FUNCTION public.staff_keep_entry_level();

-- The trigger moves each present value.
UPDATE public.staff SET "Level" = "Level" WHERE "Level" IS NOT NULL;
