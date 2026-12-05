import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ImportHistory } from './ImportHistory';

const ev = (id: string, file_type: string, uploaded_at: string) =>
  ({ id, file_type, row_count: 5, uploaded_by: 'u', uploaded_by_email: 'a@b.in', uploaded_at });

describe('ImportHistory', () => {
  it('lists newest first', () => {
    render(<ImportHistory events={[ev('1', 'staff', '2026-01-01T00:00:00Z'), ev('2', 'projects', '2026-06-01T00:00:00Z')]} />);
    const cells = screen.getAllByRole('row').slice(1).map((r) => r.firstElementChild?.textContent);
    expect(cells).toEqual(['projects', 'staff']);
  });
  it('shows an empty state', () => {
    render(<ImportHistory events={[]} />);
    expect(screen.getByText('No imports yet.')).toBeInTheDocument();
  });
});
