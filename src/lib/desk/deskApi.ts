import { supabase } from '../../utils/supabaseClient';

function sb() {
  if (!supabase) throw new Error('Database not configured');
  return supabase;
}

export async function call(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await sb().rpc(fn, args);
  if (error) throw error;
  return data;
}

export async function select<T>(table: string, columns: string, build?: (q: any) => any): Promise<T[]> {
  let q = sb().from(table).select(columns);
  if (build) q = build(q);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as T[];
}

export interface DayRow { at: string; until: string; kind: string; title: string; place: string; starts_at: string | null }

export const fetchMyDay = async (from: string, to: string) =>
  (await call('my_day', { p_from: from, p_to: to })) as DayRow[];
export const remindRequest = async (subjectType: string, subjectId: string) =>
  Boolean(await call('request_remind', { p_subject_type: subjectType, p_subject_id: subjectId }));
export const withdrawRequest = (subjectType: string, subjectId: string) =>
  call('request_withdraw', { p_subject_type: subjectType, p_subject_id: subjectId });
export async function noticeReadCounts(noticeId: string) {
  const rows = (await call('notice_read_counts', { p_notice_id: noticeId })) as { audience: number; read: number; acked: number }[];
  return rows[0] ?? { audience: 0, read: 0, acked: 0 };
}

export const fetchDeskOfficers = (desks: string[]) =>
  select<{ desk: string; user_id: string }>('module_desks', 'desk, user_id', (q) => q.in('desk', desks));

export interface LetterToAnswer { id: string; diary_no: string | null; subject: string; from_or_to: string; due_on: string | null }
export const fetchLettersToAnswer = (userId: string) =>
  select<LetterToAnswer>('dak_letters', 'id, diary_no, subject, from_or_to, due_on',
    (q) => q.eq('assigned_to', userId).neq('status', 'CLOSED').order('due_on', { ascending: true, nullsFirst: false }).limit(5));

export interface Booking { id: string; label: string; starts_at: string; status: string; link: string }
export async function fetchMyBookings(userId: string): Promise<Booking[]> {
  const now = new Date().toISOString();
  const [rooms, instruments] = await Promise.all([
    select<{ id: string; starts_at: string; status: string; purpose: string; rooms: { name: string } | null }>(
      'room_bookings', 'id, starts_at, status, purpose, rooms(name)',
      (q) => q.eq('booked_by', userId).neq('status', 'CANCELLED').gte('starts_at', now).order('starts_at').limit(5)),
    select<{ id: string; starts_at: string; status: string; equipment_id: string }>(
      'instrument_bookings', 'id, starts_at, status, equipment_id',
      (q) => q.eq('requested_by', userId).in('status', ['PENDING', 'APPROVED']).gte('starts_at', now).order('starts_at').limit(5)),
  ]);
  return [
    ...rooms.map((r) => ({ id: r.id, label: r.rooms?.name ?? (r.purpose || 'Room'), starts_at: r.starts_at, status: r.status, link: '/rooms' })),
    ...instruments.map((i) => ({ id: i.id, label: `Instrument ${i.equipment_id}`, starts_at: i.starts_at, status: i.status, link: '/desk' })),
  ].sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 5);
}
