import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AWPProvider, useAWP } from './AWPContext';

const h = vi.hoisted(() => {
  const loads: string[] = [];
  const chain = { select: () => chain, order: () => chain };
  const supabase = {
    rpc: () => Promise.resolve({ data: 'S1', error: null }),
    from: (table: string) => { loads.push(table); return chain; },
  };
  return { loads, supabase, auth: { user: null as { id: string } | null } };
});

vi.mock('../utils/supabaseClient', () => ({ supabase: h.supabase, isProvisioned: () => true }));
vi.mock('./AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('../lib/data/fetchAll', () => ({ fetchAll: () => Promise.resolve({ data: [], error: null }) }));

const onRender = vi.fn();
/** Stays mounted after sign-out, like the to-do list. */
function Reader() {
  const { isLoading } = useAWP();
  onRender();
  // Stops the loop, so that a fault fails the test and does not hang it.
  if (onRender.mock.calls.length > 200) throw new Error('render loop');
  return <p>{isLoading ? 'loading' : 'ready'}</p>;
}
const tree = () => <AWPProvider><Reader /></AWPProvider>;

describe('AWPContext: a reader that stays mounted', () => {
  beforeEach(() => {
    onRender.mockClear();
    h.loads.length = 0;
    h.auth = { user: { id: 'u1' } };
  });

  it('comes to rest after sign-out, and loads again for the next user', async () => {
    const view = render(tree());
    await waitFor(() => expect(screen.getByText('ready')).toBeInTheDocument());
    expect(h.loads).toContain('pms_awps');

    h.auth = { user: null };
    await act(async () => { view.rerender(tree()); });
    expect(screen.getByText('ready')).toBeInTheDocument();
    expect(onRender.mock.calls.length).toBeLessThan(30);

    h.loads.length = 0;
    h.auth = { user: { id: 'u2' } };
    await act(async () => { view.rerender(tree()); });
    await waitFor(() => expect(h.loads).toContain('pms_awps'));
  });
});
