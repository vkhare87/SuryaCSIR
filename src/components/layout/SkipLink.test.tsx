import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HashRouter, useLocation } from 'react-router-dom';
import { SkipLink } from './SkipLink';

function Page() {
  return <main id="main-content" tabIndex={-1}>{useLocation().pathname}</main>;
}

describe('SkipLink', () => {
  it('moves focus to the content and stays on the same page', () => {
    window.location.hash = '#/staff';
    render(<HashRouter><SkipLink /><Page /></HashRouter>);
    fireEvent.click(screen.getByText('Skip to main content'));
    expect(document.activeElement).toBe(screen.getByRole('main'));
    expect(screen.getByRole('main').textContent).toBe('/staff');
    expect(window.location.hash).toBe('#/staff');
  });
});
