import { supabase } from '../../utils/supabaseClient';
import type { ProjectSchemeCategory, ProjectSchemeGroup, ProjectSchemeRecord } from '../../types';

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

export async function fetchProjectSchemes(): Promise<ProjectSchemeRecord[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_schemes')
    .select('code, name, leader_user_id, scheme_group, default_overhead_pct, requires_bd_vetting, requires_mou, active, justification')
    .order('scheme_group')
    .order('code');
  if (error) throw error;
  return (data ?? []).map((r) => ({
    code: String(r.code),
    name: String(r.name),
    leader_user_id: (r.leader_user_id as string | null) ?? null,
    scheme_group: (r.scheme_group as ProjectSchemeGroup) ?? 'INTERNAL',
    default_overhead_pct: Number(r.default_overhead_pct ?? 0),
    requires_bd_vetting: Boolean(r.requires_bd_vetting),
    requires_mou: Boolean(r.requires_mou),
    active: Boolean(r.active ?? true),
    justification: String(r.justification ?? ''),
  }));
}

export async function fetchProjectSchemeCategories(): Promise<ProjectSchemeCategory[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('project_scheme_categories')
    .select('code, scheme_code, name, min_months, max_months, target_trl, allows_works_head, active, justification')
    .order('scheme_code')
    .order('code');
  if (error) throw error;
  return (data ?? []).map((r) => ({
    code: String(r.code),
    scheme_code: String(r.scheme_code),
    name: String(r.name),
    min_months: r.min_months != null ? Number(r.min_months) : null,
    max_months: r.max_months != null ? Number(r.max_months) : null,
    target_trl: (r.target_trl as string | null) ?? null,
    allows_works_head: Boolean(r.allows_works_head),
    active: Boolean(r.active ?? true),
    justification: String(r.justification ?? ''),
  }));
}

export interface SaveProjectSchemeInput {
  code: string;
  name: string;
  scheme_group: ProjectSchemeGroup;
  default_overhead_pct: number;
  requires_bd_vetting: boolean;
  requires_mou: boolean;
  active: boolean;
  justification: string;
}

export async function saveProjectScheme(input: SaveProjectSchemeInput): Promise<string> {
  const { data, error } = await sb().rpc('project_scheme_save', {
    p_code: input.code,
    p_name: input.name,
    p_scheme_group: input.scheme_group,
    p_default_overhead_pct: input.default_overhead_pct,
    p_requires_bd_vetting: input.requires_bd_vetting,
    p_requires_mou: input.requires_mou,
    p_active: input.active,
    p_justification: input.justification,
  });
  if (error) throw error;
  return String(data);
}

export interface SaveSchemeCategoryInput {
  code: string;
  scheme_code: string;
  name: string;
  min_months: number | null;
  max_months: number | null;
  target_trl: string | null;
  allows_works_head: boolean;
  active: boolean;
  justification: string;
}

export async function saveProjectSchemeCategory(input: SaveSchemeCategoryInput): Promise<string> {
  const { data, error } = await sb().rpc('project_scheme_category_save', {
    p_code: input.code,
    p_scheme_code: input.scheme_code,
    p_name: input.name,
    p_min_months: input.min_months,
    p_max_months: input.max_months,
    p_target_trl: input.target_trl,
    p_allows_works_head: input.allows_works_head,
    p_active: input.active,
    p_justification: input.justification,
  });
  if (error) throw error;
  return String(data);
}

export interface InstituteTechnology {
  id: string;
  title: string;
  division_code: string;
  lead_staff_id: string | null;
  trl: number;
  trl_on: string;
  status: string;
}

export interface InstituteOutsideThread {
  id: string;
  partner_name: string;
  partner_type: string;
  division_code: string;
  stage: string;
  next_step: string;
  next_step_by: string;
  next_step_due: string | null;
  last_contact_on: string;
  status: string;
}

export async function fetchAllTechnologies(): Promise<InstituteTechnology[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('technologies')
    .select('id, title, division_code, lead_staff_id, trl, trl_on, status')
    .order('trl', { ascending: false })
    .order('title');
  if (error) throw error;
  return (data ?? []) as InstituteTechnology[];
}

export async function fetchAllOpenThreads(): Promise<InstituteOutsideThread[]> {
  if (!supabase) return [];
  const { data, error } = await sb()
    .from('outside_threads')
    .select('id, partner_name, partner_type, division_code, stage, next_step, next_step_by, next_step_due, last_contact_on, status')
    .eq('status', 'OPEN')
    .order('last_contact_on');
  if (error) throw error;
  return (data ?? []) as InstituteOutsideThread[];
}
