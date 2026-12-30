import { fireEvent, render, screen, within } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCESS_MAP, type AccessPath } from '../../constants/access';
import { useJobGuide } from '../../hooks/useJobGuide';
import type { Role } from '../../types';
import { JobGuide } from './JobGuide';

let role: Role = 'Scientist';
let off = '';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ role, user: { id: 'u1' } }) }));
vi.mock('../../contexts/FeatureControlContext', () => ({
  useFeatureControls: () => ({ canAccess: (p: string) => p !== off && (ACCESS_MAP[p as AccessPath] as Role[]).includes(role) }),
}));

function Bar() {
  return <><JobGuide guide={useJobGuide()} /><p data-testid="at">{useLocation().pathname}</p><Link to="/publication-files/1">go deeper</Link></>;
}
const show = () => render(<MemoryRouter initialEntries={['/scientist']}><Bar /></MemoryRouter>);
const symbol = () => screen.getByRole('button', { name: /^How do I…\?/ });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const row = (title: string) => within(screen.getByText(title).closest('li')!);

describe('JobGuide', () => {
  beforeEach(() => { sessionStorage.clear(); role = 'Scientist'; off = ''; });

  it('opens the list of jobs', () => {
    show();
    expect(symbol()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(symbol());
    expect(screen.getByRole('dialog', { name: 'How do I…?' })).toBeInTheDocument();
    expect(symbol()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Run a research project/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See every page of SURYA' })).toHaveAttribute('href', '/features');
  });

  it('search narrows the list, and says when nothing is found', () => {
    show();
    fireEvent.click(symbol());
    const box = screen.getByPlaceholderText('What do you want to do?');
    fireEvent.change(box, { target: { value: 'money' } });
    expect(screen.getByRole('button', { name: /Ask for more time or money/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Run a research project/ })).toBeNull();
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText('Nothing found. Try "leave" or "paper".')).toBeInTheDocument();
  });

  it('shows Open for own steps, and the name of who acts for others', () => {
    show();
    fireEvent.click(symbol());
    click(/Run a research project/);
    expect(screen.getAllByRole('link', { name: /^Open: / })).toHaveLength(4);
    const review = row('Wait for the review');
    expect(review.getByText('PME or BD, Finance, committee, Director')).toBeInTheDocument();
    expect(review.queryByRole('link')).toBeNull();
  });

  it('Open goes to the page, closes the panel and shows the step number; the panel then marks the step', () => {
    show();
    fireEvent.click(symbol());
    click(/Run a research project/);
    expect(symbol()).not.toHaveTextContent('/5');
    fireEvent.click(screen.getByRole('link', { name: 'Open: Write the proposal' }));
    expect(screen.getByTestId('at')).toHaveTextContent('/proposals/new');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(symbol()).toHaveTextContent('1/5');
    expect(symbol()).toHaveAccessibleName('How do I…?, step 1 of 5');
    fireEvent.click(symbol());
    expect(screen.getByText('Write the proposal').closest('li')).toHaveAttribute('aria-current', 'step');
    expect(row('Write the proposal').getByText('You are here')).toBeInTheDocument();
    click(/All jobs/);
    expect(symbol()).not.toHaveTextContent('1/5');
    expect(screen.getByRole('button', { name: /Run a research project/ })).toBeInTheDocument();
  });

  it('keeps Open when the user is on another page of the present step', () => {
    show();
    fireEvent.click(symbol());
    click(/Send a paper to a journal/);
    fireEvent.click(screen.getByRole('link', { name: 'Open: Open a file for the paper' }));
    fireEvent.click(symbol());
    expect(screen.queryByRole('link', { name: 'Open: Open a file for the paper' })).toBeNull();
    fireEvent.click(screen.getByText('go deeper'));
    expect(row('Open a file for the paper').getByText('You are here')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open: Open a file for the paper' })).toBeInTheDocument();
  });

  it('a pick-any job shows no number', () => {
    show();
    fireEvent.click(symbol());
    click(/Book or ask for something/);
    fireEvent.click(screen.getByRole('link', { name: 'Open: Ask for leave' }));
    expect(screen.getByTestId('at')).toHaveTextContent('/helpdesk/new');
    expect(symbol().textContent).not.toMatch(/\d\/\d/);
  });

  it('a job of one step shows no number', () => {
    role = 'HRAdmin';
    show();
    fireEvent.click(symbol());
    click(/Run the staff APAR/);
    fireEvent.click(screen.getByRole('link', { name: 'Open: Set the officers and follow the dates' }));
    expect(symbol()).not.toHaveTextContent('1/1');
  });

  it('says when a page is switched off', () => {
    off = '/reports';
    show();
    fireEvent.click(symbol());
    click(/Run a research project/);
    const reports = row('Send progress reports');
    expect(reports.getByText('Switched off by the administrator.')).toBeInTheDocument();
    expect(reports.queryByRole('link')).toBeNull();
  });

  it('closes on Escape and outside click; Escape returns focus to the symbol', () => {
    show();
    fireEvent.click(symbol());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(symbol()).toHaveFocus();
    fireEvent.click(symbol());
    fireEvent.mouseDown(screen.getByTestId('at'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows nothing when the role has no jobs', () => {
    role = 'Guest';
    show();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
