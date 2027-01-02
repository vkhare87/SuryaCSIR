import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchRoleCover } from './roleCover';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../utils/supabaseClient', () => ({ supabase: { rpc } }));

describe('fetchRoleCover', () => {
  beforeEach(() => rpc.mockReset());

  it('reads the cover of each office role', async () => {
    rpc.mockResolvedValue({ data: [{ role: 'PME', holders: 2, covered: true }], error: null });
    await expect(fetchRoleCover()).resolves.toEqual([{ role: 'PME', holders: 2, covered: true }]);
    expect(rpc).toHaveBeenCalledWith('admin_role_cover');
  });

  it('throws when the server refuses', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'not authorized' } });
    await expect(fetchRoleCover()).rejects.toThrow('not authorized');
  });
});
