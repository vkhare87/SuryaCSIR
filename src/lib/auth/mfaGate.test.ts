import { describe, it, expect } from 'vitest';
import { adminMfaStep } from './mfaGate';

describe('adminMfaStep', () => {
  it('lets non-admins through at aal1', () => {
    expect(adminMfaStep(['Scientist', 'HOD'], 'aal1', false)).toBe('ok');
  });
  it('sends an admin without a factor to enrol, and one with a factor to the challenge', () => {
    expect(adminMfaStep(['Scientist', 'HRAdmin'], 'aal1', false)).toBe('enrol');
    expect(adminMfaStep(['FinanceAdmin'], 'aal1', true)).toBe('challenge');
    expect(adminMfaStep(['MasterAdmin'], undefined, undefined)).toBe('enrol');
  });
  it('lets an aal2 admin through', () => {
    expect(adminMfaStep(['SystemAdmin'], 'aal2', true)).toBe('ok');
  });
});
