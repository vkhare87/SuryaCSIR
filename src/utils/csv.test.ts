import { describe, it, expect } from 'vitest';
import { rowsToCsv } from './csv';

describe('rowsToCsv', () => {
  it('escapes commas and quotes', () => {
    expect(rowsToCsv(['Name', 'Note'], [['A, B', 'Say "hi"']])).toBe('Name,Note\n"A, B","Say ""hi"""');
  });
});
