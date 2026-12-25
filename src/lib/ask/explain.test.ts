import { describe, it, expect } from 'vitest';
import { explainQuestion } from './explain';

describe('explainQuestion', () => {
  it('names the page, metric, value, period and set filters only', () => {
    expect(explainQuestion({
      page: 'HoD home', metric: 'instruments down', currentValue: 3, period: 'today',
      filters: { division: 'MSD', lab: null, status: '' },
    })).toBe('Explain this number on the HoD home: instruments down is 3 for today (division MSD). '
      + 'What makes up this number, and what changed recently?');
  });
  it('works without period or filters', () => {
    expect(explainQuestion({ page: 'Director home', metric: 'active projects', currentValue: '42' }))
      .toBe('Explain this number on the Director home: active projects is 42. What makes up this number, and what changed recently?');
  });
});
