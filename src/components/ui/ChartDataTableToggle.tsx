import { useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { BarChart3, Table2 } from 'lucide-react';

export interface ChartTableColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

interface ChartDataTableToggleProps {
  title: string;
  columns: ChartTableColumn[];
  rows: Record<string, string | number>[];
  children: ReactNode;
  className?: string;
}

/**
 * Accessible chart container allowing keyboard and screen-reader users to toggle
 * between visual chart rendering and an equivalent structured HTML data table.
 */
export function ChartDataTableToggle({
  title,
  columns,
  rows,
  children,
  className,
}: ChartDataTableToggleProps) {
  const [view, setView] = useState<'chart' | 'table'>('chart');

  return (
    <div className={clsx('space-y-3', className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        <div
          className="inline-flex rounded-lg border border-border bg-surface p-0.5 no-print"
          role="group"
          aria-label={`${title} display mode`}
        >
          <button
            type="button"
            aria-pressed={view === 'chart'}
            onClick={() => setView('chart')}
            className={clsx(
              'inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors',
              view === 'chart' ? 'bg-surface-hover text-text' : 'text-text-muted hover:text-text',
            )}
          >
            <BarChart3 size={13} aria-hidden="true" />
            <span>Chart</span>
          </button>
          <button
            type="button"
            aria-pressed={view === 'table'}
            onClick={() => setView('table')}
            className={clsx(
              'inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors',
              view === 'table' ? 'bg-surface-hover text-text' : 'text-text-muted hover:text-text',
            )}
          >
            <Table2 size={13} aria-hidden="true" />
            <span>Table</span>
          </button>
        </div>
      </div>

      {view === 'chart' ? (
        children
      ) : rows.length === 0 ? (
        <p className="text-xs text-text-muted py-4">No tabular data available.</p>
      ) : (
        <div className="overflow-x-auto border border-border rounded-lg">
          <table className="w-full text-sm ledger">
            <caption className="sr-only">{title} data table</caption>
            <thead>
              <tr className="bg-surface-hover border-b border-border">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={clsx(
                      'px-3 py-2',
                      col.align === 'right' ? 'text-right' : 'text-left',
                    )}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={idx}>
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={clsx(
                        'px-3 py-2 text-text',
                        col.align === 'right' ? 'text-right font-mono tabular-nums' : 'text-left',
                      )}
                    >
                      {row[col.key] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
