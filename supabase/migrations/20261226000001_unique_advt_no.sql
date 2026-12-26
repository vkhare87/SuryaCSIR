-- One advertisement number, one advertisement. The number used to be the record's id; the id is now a uuid,
-- so this keeps the rule. Live already has it under this name, where this file changes nothing.
CREATE UNIQUE INDEX IF NOT EXISTS vacancy_advertisements_advt_no_key
    ON public.vacancy_advertisements (advt_no);
