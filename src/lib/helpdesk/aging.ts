import type { Ticket } from '../../types';

export const AGE_BUCKETS = ['<24h', '1–3d', '3–7d', '>7d'] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];

const HOUR = 3_600_000;

/** Lower bound inclusive: exactly 24 h is 1–3d, exactly 72 h is 3–7d, exactly 168 h is >7d. */
export function ageBucket(createdAt: string, now: Date): AgeBucket {
  const h = (now.getTime() - new Date(createdAt).getTime()) / HOUR;
  if (h < 24) return '<24h';
  if (h < 72) return '1–3d';
  if (h < 168) return '3–7d';
  return '>7d';
}

export const isOpenTicket = (t: Pick<Ticket, 'status'>) => t.status === 'Open' || t.status === 'InProgress';

export function agingCounts(tickets: Pick<Ticket, 'status' | 'created_at'>[], now: Date): Record<AgeBucket, number> {
  const out: Record<AgeBucket, number> = { '<24h': 0, '1–3d': 0, '3–7d': 0, '>7d': 0 };
  for (const t of tickets) if (isOpenTicket(t)) out[ageBucket(t.created_at, now)]++;
  return out;
}
