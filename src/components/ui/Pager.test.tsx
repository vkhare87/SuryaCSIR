import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Pager, usePager } from './Pager';

function List({ count, filter = '' }: { count: number; filter?: string }) {
  const { rows, pager } = usePager(Array.from({ length: count }, (_, i) => `row ${i + 1}`), 9, filter);
  return <><ul>{rows.map(r => <li key={r}>{r}</li>)}</ul><Pager pager={pager} label="rows" /></>;
}
const shown = () => screen.getAllByRole('listitem').map(li => li.textContent);

describe('usePager', () => {
  it('keeps a list whole when it almost fits', () => {
    render(<List count={12} />);
    expect(shown()).toHaveLength(12);
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('shows every row once across the pages, with a short tail on the last page', () => {
    render(<List count={21} />);
    const first = shown();
    expect(first).toHaveLength(9);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(shown()).toHaveLength(12);
    expect(new Set([...first, ...shown()]).size).toBe(21);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(screen.getByText('10–21 of 21')).toBeInTheDocument();
  });

  it('goes back to page 1 for a new filter and never past the last page', () => {
    const { rerender } = render(<List count={40} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    rerender(<List count={20} />);
    expect(shown()[0]).toBe('row 10');
    rerender(<List count={40} filter="new" />);
    expect(shown()[0]).toBe('row 1');
  });
});
