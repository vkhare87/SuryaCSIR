import { supabase } from '../../utils/supabaseClient';

export interface InstituteDashboardSummary {
  staff_total: number;
  divisions_total: number;
  projects_total: number;
  projects_active: number;
  sanctioned_cost_total: number;
  phd_total: number;
  equipment_total: number;
  tickets_open: number;
  engagements_expiring_90d: number;
  work_reports_pending: number;
}

/**
 * Fetches server-aggregated, RLS-scoped KPI counts from Postgres in a single
 * RPC round-trip so dashboards can render immediately without waiting on
 * 28 full-table browser fetches.
 */
export async function loadDashboardSummary(): Promise<InstituteDashboardSummary | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('institute_dashboard_summary');
  if (error) throw error;
  if (!data || typeof data !== 'object') return null;
  const r = data as Record<string, unknown>;
  return {
    staff_total: Number(r.staff_total ?? 0),
    divisions_total: Number(r.divisions_total ?? 0),
    projects_total: Number(r.projects_total ?? 0),
    projects_active: Number(r.projects_active ?? 0),
    sanctioned_cost_total: Number(r.sanctioned_cost_total ?? 0),
    phd_total: Number(r.phd_total ?? 0),
    equipment_total: Number(r.equipment_total ?? 0),
    tickets_open: Number(r.tickets_open ?? 0),
    engagements_expiring_90d: Number(r.engagements_expiring_90d ?? 0),
    work_reports_pending: Number(r.work_reports_pending ?? 0),
  };
}
