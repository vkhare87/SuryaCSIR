import { supabase } from '../../utils/supabaseClient';

export interface GoLiveReadinessSummary {
  staff_total: number;
  staff_unlinked_login: number;
  desks_total: number;
  desks_missing_officers: number;
  active_rooms_count: number;
  equipment_total: number;
  equipment_without_in_charge: number;
  unverified_csir_rules_count: number;
  open_appraisal_cycles_count: number;
  apar_eligible_staff_count: number;
  apar_mapped_in_open_cycle_count: number;
  data_stewards_count: number;
  pending_access_requests_count: number;
}

export async function fetchGoLiveReadinessSummary(): Promise<GoLiveReadinessSummary | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('go_live_readiness_summary');
  if (error) throw error;
  return (data ?? null) as GoLiveReadinessSummary | null;
}
