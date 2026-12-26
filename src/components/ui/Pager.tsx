import { useState } from 'react';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PageState { page: number; pages: number; from: number; to: number; total: number; setPage: (page: number) => void }

/**
 * Splits a list into short pages. A short tail (up to a third of a page) joins the last page,
 * so a list that almost fits stays whole. A new `resetKey` (the filter in use) goes back to page 1.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function usePager<T>(items: T[], size: number, resetKey = ''): { rows: T[]; pager: PageState } {
  const [at, setAt] = useState({ key: resetKey, page: 1 });
  const total = items.length;
  const pages = Math.max(1, Math.ceil((total - Math.floor(size / 3)) / size));
  const page = at.key === resetKey ? Math.min(at.page, pages) : 1;
  const start = (page - 1) * size;
  const end = page === pages ? total : start + size;
  return {
    rows: items.slice(start, end),
    pager: { page, pages, from: total ? start + 1 : 0, to: end, total, setPage: p => setAt({ key: resetKey, page: p }) },
  };
}

/** Back and next with "1–10 of 63". On the left: the floating Ask button covers the bottom right. Shows nothing when the list fits on one page. */
export function Pager({ pager, label, className }: { pager: PageState; label: string; className?: string }) {
  const { page, pages, from, to, total, setPage } = pager;
  if (pages === 1) return null;
  const arrow = 'p-1.5 rounded-md text-text-muted hover:text-text hover:bg-surface-hover disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-blue';
  return (
    <nav aria-label={`Pages: ${label}`} className={clsx('flex items-center gap-3 text-xs text-text-muted', className)}>
      <span className="flex items-center gap-1">
        <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)} className={arrow}><ChevronLeft size={16} /></button>
        <span className="font-mono tabular-nums text-text min-w-12 text-center">{page} / {pages}</span>
        <button type="button" aria-label="Next page" disabled={page === pages} onClick={() => setPage(page + 1)} className={arrow}><ChevronRight size={16} /></button>
      </span>
      <span className="font-mono tabular-nums" aria-live="polite">{from}–{to} of {total}</span>
    </nav>
  );
}

export interface Chip { id: string; label: string; count?: number }

/** One group of a long list at a time: a year, a month, a kind. Shows nothing when there is one group. */
export function GroupChips({ label, chips, value, onChange, className }: {
  label: string; chips: Chip[]; value: string; onChange: (id: string) => void; className?: string;
}) {
  if (chips.length < 2) return null;
  return (
    <div role="group" aria-label={label} className={clsx('flex flex-wrap gap-1.5', className)}>
      {chips.map(c => (
        <button key={c.id} type="button" aria-pressed={c.id === value} onClick={() => onChange(c.id)}
          className={clsx('px-2.5 py-1 rounded-full text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-blue',
            c.id === value ? 'bg-terracotta text-ivory' : 'bg-surface border border-border text-text-muted hover:text-text hover:bg-surface-hover')}>
          {c.label}{c.count !== undefined && <span className={clsx('ml-1.5 px-1.5 rounded-full font-mono tabular-nums text-[11px]', c.id === value ? 'bg-ivory/20' : 'bg-surface-hover')}>{c.count}</span>}
        </button>
      ))}
    </div>
  );
}
