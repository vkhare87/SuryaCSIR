import { describe, it, expect, vi } from 'vitest';
import { fetchServerPage, toPrefixTsQuery } from './serverPage';

describe('fetchServerPage', () => {
  it('computes inclusive range bounds and returns exact totalCount', async () => {
    const range = vi.fn().mockResolvedValue({
      data: [{ id: 'a' }, { id: 'b' }],
      count: 42,
      error: null,
    });

    const res = await fetchServerPage({ range }, { page: 3, pageSize: 10 });
    expect(range).toHaveBeenCalledWith(20, 29);
    expect(res).toEqual({
      rows: [{ id: 'a' }, { id: 'b' }],
      totalCount: 42,
      error: null,
    });
  });

  it('clamps page and pageSize below 1 and falls back to rows length when count is null', async () => {
    const range = vi.fn().mockResolvedValue({
      data: [{ id: 'x' }],
      count: null,
      error: null,
    });

    const res = await fetchServerPage({ range }, { page: 0, pageSize: 0 });
    expect(range).toHaveBeenCalledWith(0, 0);
    expect(res.totalCount).toBe(1);
    expect(res.error).toBeNull();
  });

  it('returns empty rows and error when query fails', async () => {
    const range = vi.fn().mockResolvedValue({
      data: null,
      count: null,
      error: { message: 'timeout', code: '57014' },
    });

    const res = await fetchServerPage({ range }, { page: 1, pageSize: 20 });
    expect(res).toEqual({
      rows: [],
      totalCount: 0,
      error: { message: 'timeout', code: '57014' },
    });
  });
});

describe('toPrefixTsQuery', () => {
  it('builds safe AND-joined prefix terms for multi-word input', () => {
    expect(toPrefixTsQuery('solar  nano-foam')).toBe('solar:* & nano-foam:*');
  });

  it('strips tsquery operators and punctuation', () => {
    expect(toPrefixTsQuery('a & b | !c (d):*')).toBe('a:* & b:* & c:* & d:*');
  });

  it('returns empty string when input has no searchable tokens', () => {
    expect(toPrefixTsQuery('   &|!()  ')).toBe('');
  });
});
