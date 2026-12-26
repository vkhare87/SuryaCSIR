import { describe, it, expect } from 'vitest';
import { historyLine, type EarlierPerson } from './api';

const e: EarlierPerson = {
  id: 'PS1', name: 'Asha', designation: 'JRF', division: 'X', project: 'GAP-1', pi: '', joined_on: '2025-01-01',
  ends_on: '2026-03-31', archived_on: '2026-12-25', exit_reason: 'TENURE_COMPLETED', left_on: null, exit_note: null,
};

describe('historyLine', () => {
  it('shows the project, post and dates', () => {
    expect(historyLine(e, '2026-05-01')).toBe('GAP-1 · JRF · 2025-01-01 to 2026-03-31');
  });
  it('does not claim a planned end that falls after the next joining date', () => {
    expect(historyLine(e, '2026-02-01')).toBe('GAP-1 · JRF · from 2025-01-01');
    expect(historyLine(e, '')).toBe('GAP-1 · JRF · from 2025-01-01');
  });
  it('trusts the recorded last working day', () => {
    expect(historyLine({ ...e, left_on: '2026-01-31' }, '2026-02-01')).toBe('GAP-1 · JRF · 2025-01-01 to 2026-01-31');
  });
});
