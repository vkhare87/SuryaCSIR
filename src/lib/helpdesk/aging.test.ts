import { describe, it, expect } from 'vitest';
import { ageBucket, agingCounts } from './aging';

const now = new Date('2026-12-10T12:00:00Z');
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

describe('ageBucket', () => {
  it('puts each boundary in exactly one bucket', () => {
    expect(ageBucket(hoursAgo(23 + 59 / 60), now)).toBe('<24h');
    expect(ageBucket(hoursAgo(24), now)).toBe('1–3d');
    expect(ageBucket(hoursAgo(72), now)).toBe('3–7d');
    expect(ageBucket(hoursAgo(168), now)).toBe('>7d');
  });
});

describe('agingCounts', () => {
  it('counts only Open and InProgress tickets', () => {
    const counts = agingCounts([
      { status: 'Open', created_at: hoursAgo(1) },
      { status: 'InProgress', created_at: hoursAgo(200) },
      { status: 'Resolved', created_at: hoursAgo(1) },
      { status: 'Closed', created_at: hoursAgo(200) },
    ], now);
    expect(counts).toEqual({ '<24h': 1, '1–3d': 0, '3–7d': 0, '>7d': 1 });
  });
});
