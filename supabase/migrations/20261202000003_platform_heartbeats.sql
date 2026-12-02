-- 20261202000003_platform_heartbeats
-- Master Admin control plane, milestone 3.
--
-- platform_heartbeats: the last time each background service said "I am alive",
-- with a few safe facts (model in use, documents done). The RAG worker writes it
-- every loop with its service key; the Health tab shows it to admins. Ask SURYA
-- itself is checked live from the browser (GET /health), so it has no row here.
-- No secrets and no URLs go in `info`.
--
-- Tests: scripts/db/platformHeartbeats.db.test.ts.

CREATE TABLE IF NOT EXISTS public.platform_heartbeats (
    service  text PRIMARY KEY CHECK (service IN ('rag-worker', 'rag-briefs')),
    seen_at  timestamptz NOT NULL DEFAULT now(),
    info     jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.platform_heartbeats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_heartbeats FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.platform_heartbeats TO authenticated;
-- service_role bypasses RLS; these grants are all it can do here.
GRANT SELECT, INSERT, UPDATE ON TABLE public.platform_heartbeats TO service_role;

CREATE POLICY platform_heartbeats_select ON public.platform_heartbeats
    FOR SELECT TO authenticated
    USING (caller_has_role('MasterAdmin') OR caller_has_role('SystemAdmin'));

-- The database clock, not the reporting host's, says when a service was seen,
-- so a skewed or wrong clock on the worker cannot make a stopped worker look alive.
CREATE OR REPLACE FUNCTION public.platform_heartbeats_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    NEW.seen_at := now();
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_heartbeats_stamp() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER platform_heartbeats_stamp BEFORE INSERT OR UPDATE ON public.platform_heartbeats
    FOR EACH ROW EXECUTE FUNCTION public.platform_heartbeats_stamp();
