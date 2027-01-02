import type { Role } from '../../types';
import { supabase } from '../../utils/supabaseClient';

/** One office role: how many people hold it, and whether one of them already works with SURYA. */
export interface RoleCover {
  role: Role;
  holders: number;
  covered: boolean;
}

/** MasterAdmin only; the server refuses everybody else. */
export async function fetchRoleCover(): Promise<RoleCover[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('admin_role_cover');
  if (error) throw new Error(error.message);
  return (data ?? []) as RoleCover[];
}
