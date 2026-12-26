import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { assembleProfile } from '../lib/irins/parser';
import ScientistProfile from './ScientistProfile';

const read = (f: string) => readFileSync(join(process.cwd(), 'scripts/irins/__fixtures__', f), 'utf8');

it('shows the whole IRINS profile and finds a paper', () => {
  const profile = assembleProfile(read('profile-625115.html'), [read('publications-625115-page0.html')]);
  render(<MemoryRouter><ScientistProfile profile={profile} error="" vidwanId="625115" canSync={false} /></MemoryRouter>);
  for (const h of ['Posts held', 'Education', 'Papers', 'Projects', 'Patents', 'Awards']) expect(screen.getByRole('heading', { name: new RegExp(`^${h}`) })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: /^PhD theses/ })).toBeNull();
  expect(screen.getByText(/IRINS counts 212 papers/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search papers'), { target: { value: 'haptic sensor' } });
  expect(screen.getByRole('heading', { name: 'Papers 1' })).toBeTruthy();
});

it('offers the sync page only to an admin when nothing is stored', () => {
  const view = (canSync: boolean) => <MemoryRouter><ScientistProfile profile={null} error="" vidwanId="1" canSync={canSync} /></MemoryRouter>;
  const { rerender } = render(view(false));
  expect(screen.queryByText('Add it on IRINS Sync')).toBeNull();
  rerender(view(true));
  expect(screen.getByText('Add it on IRINS Sync')).toBeTruthy();
});
