import { useCallback, useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FilterSheet, type FilterDef } from './FilterSheet';

let isMobile = false;
vi.mock('../../contexts/UIContext', () => ({ useUI: () => ({ isMobile }) }));

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'Ongoing', label: 'Ongoing' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Awarded', label: 'Awarded' },
];

const DIVISION_OPTIONS = [
  { value: 'ALL', label: 'All Divisions' },
  { value: 'D1', label: 'D1 - Materials' },
  { value: 'D2', label: 'D2 - Metals' },
  { value: 'D3', label: 'D3 - Energy' },
  { value: 'D4', label: 'D4 - Environment' },
  { value: 'D5', label: 'D5 - Composites' },
  { value: 'D6', label: 'D6 - Modeling' },
  { value: 'D7', label: 'D7 - Ceramics' },
  { value: 'D8', label: 'D8 - Polymers' },
];

function makeFilters(
  overrides: {
    status?: string;
    division?: string;
    onStatus?: (v: string) => void;
    onDivision?: (v: string) => void;
  } = {},
): FilterDef[] {
  return [
    {
      id: 'status',
      label: 'status',
      value: overrides.status ?? 'ALL',
      options: STATUS_OPTIONS,
      onChange: overrides.onStatus ?? vi.fn(),
    },
    {
      id: 'division',
      label: 'division',
      value: overrides.division ?? 'ALL',
      options: DIVISION_OPTIONS,
      onChange: overrides.onDivision ?? vi.fn(),
    },
  ];
}

function StatefulSheet() {
  const [status, setStatus] = useState('ALL');
  const [division, setDivision] = useState('ALL');
  return (
    <FilterSheet
      filters={makeFilters({ status, division, onStatus: setStatus, onDivision: setDivision })}
      resultCount={12}
      noun={{ one: 'project', many: 'projects' }}
    />
  );
}

describe('FilterSheet', () => {
  beforeEach(() => {
    isMobile = false;
  });

  it('draws drop-downs on a computer', () => {
    render(
      <FilterSheet
        filters={makeFilters()}
        resultCount={12}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Filter by status' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Filter by division' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Filter/ })).not.toBeInTheDocument();
  });

  it('on a phone opens a sheet with buttons for a short list and a picker for a long one', () => {
    isMobile = true;
    render(
      <FilterSheet
        filters={makeFilters()}
        resultCount={12}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Filter' }));
    expect(within(sheet.getByRole('group', { name: 'Filter by status' })).getAllByRole('button')).toHaveLength(4);
    expect(sheet.getByRole('combobox', { name: 'Filter by division' })).toBeInTheDocument();
  });

  it('applies a choice at once and keeps the sheet open', () => {
    isMobile = true;
    const onStatus = vi.fn();
    const { rerender } = render(
      <FilterSheet
        filters={makeFilters({ onStatus })}
        resultCount={12}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Filter' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Ongoing' }));
    expect(onStatus).toHaveBeenCalledWith('Ongoing');
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeInTheDocument();

    rerender(
      <FilterSheet
        filters={makeFilters({ status: 'Ongoing', onStatus })}
        resultCount={3}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    expect(within(screen.getByRole('dialog', { name: 'Filter' })).getByRole('button', { name: 'Ongoing' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('says how many filters are active', () => {
    isMobile = true;
    render(
      <FilterSheet
        filters={makeFilters({ status: 'Ongoing' })}
        resultCount={5}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Filter, 1 active' })).toBeInTheDocument();
  });

  it('names the result', async () => {
    isMobile = true;
    const { rerender } = render(
      <FilterSheet
        filters={makeFilters()}
        resultCount={1}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(screen.getByRole('button', { name: 'Show 1 project' })).toBeInTheDocument();

    rerender(
      <FilterSheet
        filters={makeFilters()}
        resultCount={12}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Show 12 projects' })).toBeInTheDocument();

    rerender(
      <FilterSheet
        filters={makeFilters()}
        resultCount={undefined}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    const showBtn = screen.getByRole('button', { name: 'Show results' });
    fireEvent.click(showBtn);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Filter' })).not.toBeInTheDocument());
  });

  it('Clear all shows only with an active filter and uses onClearAll when given', () => {
    isMobile = true;
    const onStatus = vi.fn();
    const onDivision = vi.fn();
    const { rerender, unmount } = render(
      <FilterSheet
        filters={makeFilters({ onStatus, onDivision })}
        resultCount={12}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(screen.queryByRole('button', { name: 'Clear all' })).not.toBeInTheDocument();

    rerender(
      <FilterSheet
        filters={makeFilters({ status: 'Ongoing', division: 'D2', onStatus, onDivision })}
        resultCount={2}
        noun={{ one: 'project', many: 'projects' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onStatus).toHaveBeenCalledWith('ALL');
    expect(onDivision).toHaveBeenCalledWith('ALL');

    const onClearAll = vi.fn();
    onStatus.mockClear();
    onDivision.mockClear();
    rerender(
      <FilterSheet
        filters={makeFilters({ status: 'Ongoing', division: 'D2', onStatus, onDivision })}
        resultCount={2}
        noun={{ one: 'project', many: 'projects' }}
        onClearAll={onClearAll}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onClearAll).toHaveBeenCalledTimes(1);
    expect(onStatus).not.toHaveBeenCalled();
    expect(onDivision).not.toHaveBeenCalled();
    unmount();

    render(<StatefulSheet />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(screen.queryByRole('button', { name: 'Clear all' })).not.toBeInTheDocument();
  });

  it('clears all URL filter params in one update while keeping scope', () => {
    isMobile = true;
    function HelpdeskFilterHarness() {
      const [searchParams, setSearchParams] = useSearchParams();
      const location = useLocation();
      const status = searchParams.get('status') ?? 'All';
      const urgency = searchParams.get('urgency') ?? 'All';
      const category = searchParams.get('category') ?? 'All';
      const setParam = (key: string, val: string) => {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          if (val === 'All') next.delete(key);
          else next.set(key, val);
          return next;
        });
      };
      const clearFilters = useCallback(() => {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          for (const key of ['status', 'urgency', 'category']) next.delete(key);
          return next;
        });
      }, [setSearchParams]);
      return (
        <>
          <span data-testid="search">{location.search}</span>
          <FilterSheet
            filters={[
              {
                id: 'status',
                label: 'status',
                value: status,
                options: [
                  { value: 'All', label: 'All Status' },
                  { value: 'Open', label: 'Open' },
                ],
                onChange: (v) => setParam('status', v),
              },
              {
                id: 'urgency',
                label: 'urgency',
                value: urgency,
                options: [
                  { value: 'All', label: 'All Urgency' },
                  { value: 'High', label: 'High' },
                ],
                onChange: (v) => setParam('urgency', v),
              },
              {
                id: 'category',
                label: 'category',
                value: category,
                options: [
                  { value: 'All', label: 'All Categories' },
                  { value: 'IT', label: 'IT' },
                ],
                onChange: (v) => setParam('category', v),
              },
            ]}
            resultCount={4}
            noun={{ one: 'ticket', many: 'tickets' }}
            onClearAll={clearFilters}
          />
        </>
      );
    }

    render(
      <MemoryRouter initialEntries={['/?status=Open&urgency=High&scope=mine']}>
        <HelpdeskFilterHarness />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Filter, 2 active' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByTestId('search')).toHaveTextContent('?scope=mine');
  });
});
