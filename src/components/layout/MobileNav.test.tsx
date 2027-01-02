import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MobileNav } from './MobileNav';

function renderNav(overrides: Partial<React.ComponentProps<typeof MobileNav>> = {}) {
  const onOpenMenu = overrides.onOpenMenu ?? vi.fn();
  const res = render(
    <MemoryRouter>
      <MobileNav
        homePath="/"
        workCount={0}
        canWork
        canCalendar
        onOpenMenu={onOpenMenu}
        {...overrides}
      />
    </MemoryRouter>,
  );
  return { ...res, onOpenMenu };
}

describe('MobileNav', () => {
  it('shows Home, Work, Calendar and Menu, without Ask', () => {
    renderNav({ workCount: 3 });
    expect(screen.getAllByRole('link').map(l => l.getAttribute('href'))).toEqual(['/', '/work', '/calendar']);
    expect(screen.getByRole('link', { name: 'Work, 3 to do' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument();
    expect(screen.queryByText('Ask')).not.toBeInTheDocument();
  });

  it('shows no count at zero and 99+ above 99', () => {
    const { unmount } = renderNav({ workCount: 0 });
    expect(screen.getByRole('link', { name: 'Work' })).toBeInTheDocument();
    unmount();
    renderNav({ workCount: 120 });
    expect(screen.getByText('99+')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Work, 120 to do' })).toBeInTheDocument();
  });

  it('hides Work and Calendar without access', () => {
    renderNav({ canWork: false, canCalendar: false });
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('opens the menu', () => {
    const onOpenMenu = vi.fn();
    renderNav({ onOpenMenu });
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
  });
});
