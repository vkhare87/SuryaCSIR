import { describe, it, expect } from 'vitest';
import { rowsToCsv } from './csv';

describe('rowsToCsv', () => {
  it('escapes commas and quotes', () => {
    expect(rowsToCsv(['Name', 'Note'], [['A, B', 'Say "hi"']])).toBe('Name,Note\n"A, B","Say ""hi"""');
  });
  it('defuses formula text but keeps negative numbers', () => {
    expect(rowsToCsv(['a', 'b', 'c'], [['=1+1', '@SUM(A1)', -5]])).toBe("a,b,c\n'=1+1,'@SUM(A1),-5");
    expect(rowsToCsv(['a', 'b'], [['  =cmd', '|calc']])).toBe("a,b\n'  =cmd,'|calc");
  });
  it('quotes a cell holding a CR so it cannot start a new row', () => {
    expect(rowsToCsv(['a'], [['x\r=1+1']])).toBe('a\n"x\r=1+1"');
  });
});
