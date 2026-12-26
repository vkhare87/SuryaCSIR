import { supabase } from '../../utils/supabaseClient';
import { parseDate } from '../../utils/dateUtils';
import { fetchAll } from '../data/fetchAll';
import type { ContractStaff } from '../../types';

/** Contact and family details. Only HR and MasterAdmin can read them (20261226000007). */
export interface ContractPrivate {
  father_name: string | null; mother_name: string | null; mobile: string | null; alternate_mobile: string | null;
  residential_address: string | null; permanent_address: string | null; aadhaar_last4: string | null;
}
export type ContractPerson = Pick<ContractStaff, 'Name' | 'Designation' | 'Division' | 'service' | 'contractor' | 'unit' | 'DateOfJoining' | 'ContractEndDate'>;

const db = () => {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
};

/** True after the contract end date. No date means the person still works here. */
export function hasLeft(c: Pick<ContractStaff, 'ContractEndDate'>, now = new Date()): boolean {
  const end = parseDate(c.ContractEndDate);
  return !!end && end < new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export const sortByUnit = (list: ContractStaff[]) =>
  [...list].sort((a, b) => a.Division.localeCompare(b.Division) || a.unit.localeCompare(b.unit) || a.Name.localeCompare(b.Name));

export async function loadContractPrivate(): Promise<Map<string, ContractPrivate>> {
  const { data, error } = await fetchAll<ContractPrivate & { contract_staff_id: string }>(
    db().from('contract_staff_private').select('*').order('contract_staff_id'));
  if (error) throw error;
  return new Map(data.map(r => [r.contract_staff_id, r]));
}

/** Adds a person (`id` null) or changes one. */
export async function saveContractStaff(id: string | null, person: ContractPerson, details: ContractPrivate): Promise<void> {
  const blankToNull = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v ?? '').trim() || null]));
  const { error } = await db().rpc('contract_staff_save', { p_id: id, p_person: blankToNull(person), p_private: blankToNull(details) });
  if (error) throw error;
}

export async function deleteContractStaff(id: string): Promise<void> {
  const { data, error } = await db().from('contract_staff').delete().eq('id', id).select('id');
  if (error) throw error;
  // Row security hides a refused delete as "0 rows"; say so instead of showing success.
  if (!data?.length) throw new Error('Nothing was deleted. You may not have permission to change this record.');
}
