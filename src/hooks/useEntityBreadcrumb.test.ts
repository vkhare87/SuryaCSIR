import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useEntityBreadcrumb } from './useEntityBreadcrumb';

vi.mock('../contexts/DataContext', () => ({
  useData: () => ({ staff: [], projects: [{ ProjectID: 'AMPRI/RD/2025-26/0017', ProjectNo: 'GAP00161' }] }),
}));

// Links from the bell and the briefing are built in SQL and carry the slashes as they are.
describe('useEntityBreadcrumb', () => {
  it.each(['/projects/AMPRI/RD/2025-26/0017', '/projects/AMPRI%2FRD%2F2025-26%2F0017'])('names the project for %s', path => {
    expect(renderHook(() => useEntityBreadcrumb(path)).result.current).toBe('GAP00161');
  });
});
