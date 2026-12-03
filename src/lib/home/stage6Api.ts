import { supabase } from '../../utils/supabaseClient';

export interface TechRow { id: string; title: string; division_code: string; trl: number; status: string }
export interface ThreadRow { id: string; partner_name: string; division_code: string; stage: string; last_contact_on: string }
export interface FaultRow { id: string; equipment_id: string; fault_summary: string; severity: string; status: string }
export interface NoDuesRow { id: string; library_ok: boolean; stores_ok: boolean; accounts_ok: boolean; it_ok: boolean; status: string }

export interface DepthHubData { techs: TechRow[]; threads: ThreadRow[]; faults: FaultRow[]; noDues: NoDuesRow[] }

function requireSb() {
  if (!supabase) throw new Error('Supabase client is not configured');
  return supabase;
}

export async function loadDepthHub(): Promise<DepthHubData> {
  const sb = requireSb();
  const [tRes, oRes, fRes, nRes] = await Promise.all([
    sb.from('technologies').select('id, title, division_code, trl, status').limit(20),
    sb.from('outside_threads').select('id, partner_name, division_code, stage, last_contact_on').limit(20),
    sb.from('equipment_faults').select('id, equipment_id, fault_summary, severity, status').order('opened_at', { ascending: false }).limit(20),
    sb.from('no_dues_clearances').select('id, library_ok, stores_ok, accounts_ok, it_ok, status').limit(10),
  ]);
  // ponytail: each list falls back to empty on its own, as before the move, so one
  // missing table does not blank the whole page.
  for (const r of [tRes, oRes, fRes, nRes]) if (r.error) console.error('Depth hub query failed', r.error);
  return {
    techs: (tRes.data ?? []) as TechRow[],
    threads: (oRes.data ?? []) as ThreadRow[],
    faults: (fRes.data ?? []) as FaultRow[],
    noDues: (nRes.data ?? []) as NoDuesRow[],
  };
}

export async function reportEquipmentFault(equipmentId: string, summary: string): Promise<void> {
  const { error } = await requireSb().rpc('equipment_fault_report', {
    p_equipment_id: equipmentId,
    p_summary: summary,
    p_severity: 'DOWN',
  });
  if (error) throw error;
}

export async function requestNoDues(): Promise<void> {
  const { error } = await requireSb().rpc('no_dues_request');
  if (error) throw error;
}

export async function submitPrivateGrievance(summary: string): Promise<void> {
  const { error } = await requireSb().rpc('private_grievance_submit', {
    p_category: 'Academic',
    p_summary: summary,
    p_against_user_id: null,
  });
  if (error) throw error;
}
