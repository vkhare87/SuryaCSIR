-- Sanctioned strength per post, as the establishment list gives it: totals, no names.
-- sanctioned_posts needs one row and one holder per filled post; the list has only counts, and merit promotion
-- means a holder's grade is not the grade of the post.
CREATE TABLE public.cadre_strength (
    sl_no      integer PRIMARY KEY,
    section    text NOT NULL,
    post       text NOT NULL UNIQUE,
    sanctioned integer NOT NULL CHECK (sanctioned >= 0),
    filled     integer NOT NULL CHECK (filled >= 0),
    vacant     integer GENERATED ALWAYS AS (sanctioned - filled) STORED,
    remarks    text,
    as_on      date NOT NULL
);
COMMENT ON COLUMN public.cadre_strength.vacant IS 'Below zero when more people are in position than posts are sanctioned.';
ALTER TABLE public.cadre_strength ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cadre_strength FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cadre_strength TO authenticated;
GRANT ALL ON public.cadre_strength TO service_role;
-- The same people as the Sanctioned Posts page.
CREATE POLICY cadre_strength_select ON public.cadre_strength FOR SELECT TO authenticated
    USING (public.caller_sees_all_personnel() OR public.caller_is_div_manager());

ALTER TABLE public.vacancy_posts
    ADD COLUMN cadre_sl_no integer REFERENCES public.cadre_strength(sl_no) ON DELETE SET NULL,
    ADD COLUMN schedule text;
CREATE INDEX vacancy_posts_cadre_sl_no_fk_idx ON public.vacancy_posts (cadre_sl_no);
COMMENT ON COLUMN public.vacancy_posts.schedule IS 'Planned or completed dates of screening, test and result, in words.';
