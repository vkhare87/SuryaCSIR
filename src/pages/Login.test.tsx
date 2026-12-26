import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Login from './Login';

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ login: vi.fn(), isAuthenticated: false, role: null, mfaPending: false, idleSignedOut: false }),
}));
vi.mock('../components/NetworkCanvas', () => ({ NetworkCanvas: () => null }));

const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const news = () => screen.getByText('Did you know').nextElementSibling as HTMLElement;

describe('Login', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('names the browser tab', () => {
    render(<MemoryRouter><Login /></MemoryRouter>);
    expect(document.title).toBe('Sign in — SURYA');
  });

  it('one button stops the slides and the news line, and the news stays readable', () => {
    render(<MemoryRouter><Login /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'CSIR Today' }));
    const first = news().textContent;
    pass(4500);
    expect(news().textContent).not.toBe(first);

    pass(3600); // inside the fade between two news lines
    expect(news().style.opacity).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Pause moving content' }));
    const held = news().textContent;
    expect(news().style.opacity).toBe('1');
    pass(30_000);
    expect(news().textContent).toBe(held);
  });
});
