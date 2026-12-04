import { describe, it, expect } from 'vitest';
import { stageIndex } from './stage';

describe('stageIndex', () => {
  it('places stages on the line and off-line stages at -1', () => {
    expect(stageIndex('HELD')).toBe(3);
    expect(stageIndex('CONFIRMED')).toBe(7);
    expect(stageIndex('ADJOURNED')).toBe(-1);
    expect(stageIndex(undefined)).toBe(-1);
  });
});
