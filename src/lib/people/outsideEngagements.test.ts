import { describe, it, expect } from 'vitest';
import { currentOrders, maxRenewalEnd, renewalState, type OutsideEngagement } from './outsideEngagements';

const row = (id: string, to_on: string, renewed_from: string | null = null): OutsideEngagement => ({
  id, kind: 'RETIRED_EXPERT', person_name: 'Dr Old', agency: null, division_code: 'D1', purpose: 'x',
  from_on: '2026-01-01', to_on, monthly_amount: null, order_ref: 'O/1', renewed_from,
});

describe('outside engagements', () => {
  it('keeps only the latest order of each chain', () => {
    expect(currentOrders([row('a', '2026-06-30'), row('b', '2026-12-29', 'a'), row('c', '2026-03-01')]).map((r) => r.id))
      .toEqual(['b', 'c']);
  });
  it('bands renewal by days left', () => {
    expect(renewalState({ to_on: '2026-12-01' }, '2026-12-06')).toBe('ended');
    expect(renewalState({ to_on: '2026-12-20' }, '2026-12-06')).toBe('due');
    expect(renewalState({ to_on: '2027-01-20' }, '2026-12-06')).toBe('soon');
    expect(renewalState({ to_on: '2027-04-01' }, '2026-12-06')).toBe('ok');
  });
  it('caps a renewal under six months from the next day', () => {
    expect(maxRenewalEnd({ to_on: '2026-06-30' })).toBe('2026-12-31');
  });
});
