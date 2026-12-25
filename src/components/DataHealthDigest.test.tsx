import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DataHealthDigest } from './DataHealthDigest';

const { reads, auth } = vi.hoisted(() => ({ reads: [] as string[], auth: { role: 'Scientist' } }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', activeRole: auth.role }, divisionCode: null }) }));
vi.mock('../contexts/PMSContext', () => ({ usePMS: () => ({ evaluations: [], reports: [] }) }));
vi.mock('../contexts/DataContext', () => ({
  useData: () => new Proxy({}, { get: (_t, field) => { reads.push(String(field)); return []; } }),
  useDataLoading: () => false,
}));

// Reading a field loads its table, and this component is on every home page.
describe('DataHealthDigest', () => {
  it('loads nothing for a role that never gets a data item', () => {
    render(<MemoryRouter><DataHealthDigest /></MemoryRouter>);
    expect(reads).toEqual([]);
  });

  it('checks the tables for the Director', () => {
    auth.role = 'Director';
    render(<MemoryRouter><DataHealthDigest /></MemoryRouter>);
    expect(reads).toContain('mous');
  });
});
