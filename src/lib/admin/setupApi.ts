import { supabase } from '../../utils/supabaseClient';
import { select } from '../desk/deskApi';

/** The desks of `module_desks_desk_check`, with what each officer does. */
export const DESKS = [
  { key: 'accounts', label: 'Accounts', does: 'Signs no-dues' },
  { key: 'library', label: 'Library', does: 'Signs no-dues' },
  { key: 'stores', label: 'Stores', does: 'Signs no-dues' },
  { key: 'it', label: 'IT', does: 'Signs no-dues' },
  { key: 'hostel', label: 'Hostel', does: 'Signs no-dues' },
  { key: 'campus', label: 'Campus', does: 'Decides vehicle, guest room and campus requests' },
  { key: 'rooms', label: 'Rooms', does: 'Manages room bookings' },
  { key: 'hospitality', label: 'Refreshments', does: 'Decides meeting refreshments' },
  { key: 'gate', label: 'Gate', does: 'Checks visitors in and out' },
  { key: 'safety', label: 'Safety', does: 'Closes safety incidents' },
  { key: 'grievance', label: 'Grievance', does: 'Reads private grievances' },
] as const;

export interface DeskOfficer { id: string; desk: string; user_id: string }
export interface SetupRoom { id: string; name: string; kind: string; building: string; capacity: number | null; active: boolean }
export interface SchemeRow { code: string; name: string; leader_user_id: string | null }
export interface InCharge { id: string; staff_id: string; from_on: string }

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

/** RLS turns a refused update or delete into "0 rows", not an error; say so. */
async function changed(q: PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<void> {
  const { data, error } = await q;
  if (error) throw error;
  if (!data?.length) throw new Error('Not saved: your role may not change this record.');
}

async function add(table: string, row: Record<string, unknown>): Promise<void> {
  const { error } = await sb().from(table).insert(row);
  if (error) throw error;
}

export const fetchAllDeskOfficers = () => select<DeskOfficer>('module_desks', 'id, desk, user_id');
export const addDeskOfficer = (desk: string, userId: string) => add('module_desks', { desk, user_id: userId });
export const removeDeskOfficer = (id: string) => changed(sb().from('module_desks').delete().eq('id', id).select('id'));

export const fetchSetupRooms = () =>
  select<SetupRoom>('rooms', 'id, name, kind, building, capacity, active', (q) => q.order('kind').order('name'));
export const addRoom = (r: { name: string; kind: string; building: string; capacity: number | null }) => add('rooms', r);
export const setRoomActive = (id: string, active: boolean) =>
  changed(sb().from('rooms').update({ active }).eq('id', id).select('id'));

export const addLab = (code: string, name: string, divCode: string) =>
  add('labs', { lab_code: code, lab_name: name, div_code: divCode || null });

export const fetchSchemes = () => select<SchemeRow>('project_schemes', 'code, name, leader_user_id', (q) => q.order('code'));
export const setSchemeLeader = (code: string, userId: string | null) =>
  changed(sb().from('project_schemes').update({ leader_user_id: userId }).eq('code', code).select('code'));

export const fetchInCharge = (equipmentId: string, todayIso: string) =>
  select<InCharge>('equipment_in_charge', 'id, staff_id, from_on',
    (q) => q.eq('equipment_id', equipmentId).or(`to_on.is.null,to_on.gte.${todayIso}`).order('from_on'));
export const addInCharge = (equipmentId: string, staffId: string) =>
  add('equipment_in_charge', { equipment_id: equipmentId, staff_id: staffId });
export const removeInCharge = (id: string) => changed(sb().from('equipment_in_charge').delete().eq('id', id).select('id'));
