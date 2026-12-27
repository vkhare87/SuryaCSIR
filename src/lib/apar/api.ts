import { supabase } from '../../utils/supabaseClient';
import type {
  AparCadreGroup,
  AparGradeCode,
  AparOfficerMapping,
  AparReport,
  AparReportBundle,
  AparReportingOfficerMap,
} from '../../types/apar';

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

export interface AparCycleOption {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  status: string;
}

export async function fetchAparCycles(): Promise<AparCycleOption[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('appraisal_cycles')
    .select('id, name, start_date, end_date, status')
    .order('start_date', { ascending: false });
  if (error) throw error;
  return (data ?? []) as AparCycleOption[];
}

export async function fetchAparMappings(cycleId: string): Promise<AparOfficerMapping[]> {
  if (!supabase) return [];
  const { data: maps, error } = await sb()
    .from('apar_officer_mappings')
    .select('*')
    .eq('cycle_id', cycleId)
    .order('staff_id');
  if (error) throw error;
  const rows = (maps ?? []) as AparOfficerMapping[];
  if (rows.length === 0) return [];
  const { data: ros } = await sb()
    .from('apar_reporting_officers')
    .select('*')
    .in('mapping_id', rows.map((r) => r.id));
  const roRows = (ros ?? []) as AparReportingOfficerMap[];
  return rows.map((m) => ({
    ...m,
    reporting_officers: roRows.filter((r) => r.mapping_id === m.id),
  }));
}

export async function fetchAparReportsForCycle(cycleId: string): Promise<AparReport[]> {
  if (!supabase) return [];
  const { data, error } = await sb().rpc('apar_reports_visible', { p_cycle_id: cycleId });
  if (error) throw error;
  return (data ?? []) as AparReport[];
}

export async function fetchAllVisibleAparReports(): Promise<AparReport[]> {
  if (!supabase) return [];
  const { data, error } = await sb().rpc('apar_reports_visible');
  if (error) throw error;
  return (data ?? []) as AparReport[];
}

export async function fetchMyPendingRoReportIds(userId: string): Promise<string[]> {
  if (!supabase || !userId) return [];
  const { data, error } = await sb()
    .from('apar_ro_appraisals')
    .select('report_id')
    .eq('ro_user_id', userId)
    .neq('status', 'SUBMITTED');
  if (error) throw error;
  return ((data ?? []) as { report_id: string }[]).map((r) => r.report_id);
}

export async function fetchMyPendingRevoReportIds(userId: string): Promise<string[]> {
  if (!supabase || !userId) return [];
  const { data, error } = await sb()
    .from('apar_revo_appraisals')
    .select('report_id')
    .eq('revo_user_id', userId)
    .neq('status', 'SUBMITTED');
  if (error) throw error;
  return ((data ?? []) as { report_id: string }[]).map((r) => r.report_id);
}

export async function getAparSignedPdfUrl(filePath: string): Promise<string> {
  const { data, error } = await sb().storage.from('apar-documents').createSignedUrl(filePath, 300);
  if (error) throw error;
  if (!data?.signedUrl) throw new Error('Unable to generate signed download URL');
  return data.signedUrl;
}

export async function bulkInitAparMappings(cycleId: string): Promise<number> {
  const { data, error } = await sb().rpc('apar_bulk_initialize_mappings', { p_cycle_id: cycleId });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function saveAparMapping(input: {
  cycle_id: string;
  staff_id: string;
  cadre_group: AparCadreGroup;
  revo_staff_id: string | null;
  ro_staff_ids: string[];
  notes?: string;
}): Promise<string> {
  const { data, error } = await sb().rpc('apar_mapping_save', {
    p_cycle_id: input.cycle_id,
    p_staff_id: input.staff_id,
    p_cadre_group: input.cadre_group,
    p_revo_staff_id: input.revo_staff_id,
    p_ro_staff_ids: input.ro_staff_ids,
    p_notes: input.notes ?? '',
  });
  if (error) throw error;
  return String(data);
}

export async function createOrGetAparReport(cycleId: string, staffId?: string | null): Promise<string> {
  const { data, error } = await sb().rpc('apar_report_create_or_get', {
    p_cycle_id: cycleId,
    p_staff_id: staffId ?? null,
  });
  if (error) throw error;
  return String(data);
}

export async function fetchAparBundle(reportId: string): Promise<AparReportBundle> {
  const { data, error } = await sb().rpc('apar_get_report_bundle', { p_report_id: reportId });
  if (error) throw error;
  return data as AparReportBundle;
}

export async function saveAparSection(
  reportId: string,
  sectionKey: string,
  data: Record<string, unknown>,
  proxyNote?: string,
): Promise<void> {
  const { error } = await sb().rpc('apar_section_save', {
    p_report_id: reportId,
    p_section_key: sectionKey,
    p_data: data,
    p_proxy_note: proxyNote ?? null,
  });
  if (error) throw error;
}

export async function bulkInitiateAparReports(cycleId: string): Promise<number> {
  const { data, error } = await sb().rpc('apar_bulk_initiate', { p_cycle_id: cycleId });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function bulkCommunicateAparReports(cycleId: string): Promise<number> {
  const { data, error } = await sb().rpc('apar_bulk_communicate', { p_cycle_id: cycleId });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function bulkFinalizeExpiredAparReports(cycleId: string): Promise<number> {
  const { data, error } = await sb().rpc('apar_bulk_finalize_expired', { p_cycle_id: cycleId });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function submitAparReport(reportId: string): Promise<void> {
  const { error } = await sb().rpc('apar_report_submit', { p_report_id: reportId });
  if (error) throw error;
}

export async function verifyAparPart1(reportId: string): Promise<void> {
  const { error } = await sb().rpc('apar_part1_verify', { p_report_id: reportId });
  if (error) throw error;
}

export async function saveAparRoAppraisal(
  reportId: string,
  payload: Record<string, unknown>,
  submit: boolean,
): Promise<void> {
  const { error } = await sb().rpc('apar_ro_save', {
    p_report_id: reportId,
    p_payload: payload,
    p_submit: submit,
  });
  if (error) throw error;
}

export async function hrForwardAparToRevo(reportId: string, reason: string): Promise<void> {
  const { error } = await sb().rpc('apar_hr_forward_to_revo', {
    p_report_id: reportId,
    p_reason: reason,
  });
  if (error) throw error;
}

export async function saveAparRevoAppraisal(
  reportId: string,
  payload: Record<string, unknown>,
  submit: boolean,
): Promise<void> {
  const { error } = await sb().rpc('apar_revo_save', {
    p_report_id: reportId,
    p_payload: payload,
    p_submit: submit,
  });
  if (error) throw error;
}

export async function headDecideApar(input: {
  report_id: string;
  remarks: string;
  final_grade_code?: AparGradeCode | null;
  final_total_100?: number | null;
}): Promise<void> {
  const { error } = await sb().rpc('apar_head_decide', {
    p_report_id: input.report_id,
    p_remarks: input.remarks,
    p_final_grade_code: input.final_grade_code ?? null,
    p_final_total_100: input.final_total_100 ?? null,
  });
  if (error) throw error;
}

export async function communicateApar(reportId: string): Promise<void> {
  const { error } = await sb().rpc('apar_communicate', { p_report_id: reportId });
  if (error) throw error;
}

export async function submitAparRepresentation(reportId: string, grounds: string): Promise<string> {
  const { data, error } = await sb().rpc('apar_representation_submit', {
    p_report_id: reportId,
    p_grounds: grounds,
  });
  if (error) throw error;
  return String(data);
}

export async function finalizeApar(reportId: string): Promise<void> {
  const { error } = await sb().rpc('apar_finalize', { p_report_id: reportId });
  if (error) throw error;
}

export async function uploadAparSignedPdf(reportId: string, file: File): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${reportId}/${Date.now()}_${safeName}`;
  const { error: upErr } = await sb().storage.from('apar-documents').upload(path, file, { upsert: true });
  if (upErr) throw upErr;
  const { error: rpcErr } = await sb().rpc('apar_attach_signed_pdf', {
    p_report_id: reportId,
    p_file_path: path,
  });
  if (rpcErr) throw rpcErr;
  return path;
}
