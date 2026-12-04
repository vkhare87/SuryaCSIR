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

export async function select<T>(table: string, columns: string, build?: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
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
