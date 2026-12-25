-- Register full-text search (tsvector + GIN) and composite pagination indexes
-- for the highest-growth registers: scientific_outputs, tickets, project_staff,
-- platform_audit_log, audit_log, and pms_audit_logs.

CREATE OR REPLACE FUNCTION public.immutable_join_text_array(arr text[])
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
  SELECT array_to_string(arr, ' ');
$$;

-- 1. scientific_outputs
ALTER TABLE public.scientific_outputs
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      'simple',
      coalesce(title, '') || ' ' ||
      coalesce(journal, '') || ' ' ||
      coalesce(doi, '') || ' ' ||
      coalesce(public.immutable_join_text_array(authors), '')
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS scientific_outputs_search_tsv_gin_idx
  ON public.scientific_outputs USING gin (search_tsv);

CREATE INDEX IF NOT EXISTS scientific_outputs_year_id_idx
  ON public.scientific_outputs (year DESC, id ASC);

-- 2. tickets
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      'simple',
      coalesce(token, '') || ' ' ||
      coalesce(subject, '') || ' ' ||
      coalesce(description, '')
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS tickets_search_tsv_gin_idx
  ON public.tickets USING gin (search_tsv);

CREATE INDEX IF NOT EXISTS tickets_status_urgency_created_idx
  ON public.tickets (status, urgency, created_at DESC, id);

CREATE INDEX IF NOT EXISTS tickets_category_created_idx
  ON public.tickets (category, created_at DESC, id);

CREATE INDEX IF NOT EXISTS tickets_created_id_idx
  ON public.tickets (created_at DESC, id);

-- 3. project_staff
ALTER TABLE public.project_staff
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      'simple',
      coalesce("StaffName", '') || ' ' ||
      coalesce("Designation", '') || ' ' ||
      coalesce("ProjectNo", '') || ' ' ||
      coalesce("PIName", '') || ' ' ||
      coalesce("DivisionCode", '')
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS project_staff_search_tsv_gin_idx
  ON public.project_staff USING gin (search_tsv);

CREATE INDEX IF NOT EXISTS project_staff_roster_sort_idx
  ON public.project_staff ("ProjectNo", "StaffName", id);

CREATE INDEX IF NOT EXISTS project_staff_division_sort_idx
  ON public.project_staff ("DivisionCode", "ProjectNo", "StaffName", id);

CREATE INDEX IF NOT EXISTS project_staff_missing_doj_idx
  ON public.project_staff ("ProjectNo", "StaffName", id)
  WHERE "DateOfJoining" IS NULL OR "DateOfJoining" = '';

-- 4. Audit logs
ALTER TABLE public.platform_audit_log
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      'simple',
      coalesce(entity, '') || ' ' ||
      coalesce(entity_key, '') || ' ' ||
      coalesce(actor_role, '') || ' ' ||
      coalesce(action, '')
    )
  ) STORED;

CREATE INDEX IF NOT EXISTS platform_audit_log_search_tsv_gin_idx
  ON public.platform_audit_log USING gin (search_tsv);

CREATE INDEX IF NOT EXISTS platform_audit_log_entity_created_idx
  ON public.platform_audit_log (entity, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS audit_log_entity_created_idx
  ON public.audit_log (entity_type, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS pms_audit_logs_entity_created_idx
  ON public.pms_audit_logs (entity_type, created_at DESC, id DESC);
