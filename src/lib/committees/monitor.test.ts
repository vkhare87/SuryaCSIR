import { describe, it, expect } from 'vitest';
import { cadenceStatus, median, minutesTurnaroundDays } from './monitor';

describe('cadenceStatus', () => {
  it('has boundaries at 100 % and 150 % of the cadence', () => {
    // 3 months = 91.32 days
    expect(cadenceStatus('2026-01-01', 3, '2026-04-01')).toBe('in-order'); // 90 days
    expect(cadenceStatus('2026-01-01', 3, '2026-04-03')).toBe('watch');    // 92 days
    expect(cadenceStatus('2026-01-01', 3, '2026-05-17')).toBe('watch');    // 136 days
    expect(cadenceStatus('2026-01-01', 3, '2026-05-19')).toBe('lapsing');  // 138 days
  });

  it('reports no cadence, and lapsing when never held', () => {
    expect(cadenceStatus('2026-01-01', null, '2026-12-01')).toBe('no-cadence');
    expect(cadenceStatus(null, 6, '2026-12-01')).toBe('lapsing');
  });
});

describe('minutes turnaround', () => {
  it('counts days to signing and takes a median', () => {
    expect(minutesTurnaroundDays('2026-03-01', '2026-03-08T10:00:00Z')).toBe(7);
    expect(minutesTurnaroundDays('2026-03-01', null)).toBeNull();
    expect(median([7, 2, 30])).toBe(7);
    expect(median([2, 4])).toBe(3);
    expect(median([])).toBeNull();
  });
});
