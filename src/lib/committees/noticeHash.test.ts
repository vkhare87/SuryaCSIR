import { describe, it, expect } from 'vitest';
import { noticeHash } from './noticeHash';

const m = { meeting_no: 4, meeting_date: '2026-12-10', venue: 'Board room', title: 'Review' };
const a = { description: 'Budget' };
const b = { title: 'Hiring', description: 'x' };

describe('noticeHash', () => {
  it('is stable for the same input and changes when items are reordered', async () => {
    const h = await noticeHash('C1', m, [a, b]);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await noticeHash('C1', m, [a, b])).toBe(h);
    expect(await noticeHash('C1', m, [b, a])).not.toBe(h);
    expect(await noticeHash('C1', m, [a, { ...b, description: 'y' }])).not.toBe(h);
    expect(await noticeHash('C1', { ...m, title: 'Other' }, [a, b])).not.toBe(h);
  });
});
