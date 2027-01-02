import { useState } from 'react';
import { Filter, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import clsx from 'clsx';
import { useUI } from '../../contexts/UIContext';
import { Sheet } from './Sheet';

export interface FilterDef {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  icon?: LucideIcon;
}

interface FilterSheetProps {
  filters: FilterDef[];
  resultCount?: number;
  noun: { one: string; many: string };
  onClearAll?: () => void;
}

export function FilterSheet({ filters, resultCount, noun, onClearAll }: FilterSheetProps) {
  const { isMobile } = useUI();
  const [open, setOpen] = useState(false);

  if (!isMobile) {
    return (
      <>
        {filters.map((f) => {
          const Icon = f.icon ?? Filter;
          return (
            <div key={f.id} className="relative">
              <Icon className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
              <select
                aria-label={`Filter by ${f.label}`}
                value={f.value}
                onChange={(e) => f.onChange(e.target.value)}
                className="w-full sm:w-auto sm:max-w-xs max-w-full pl-9 pr-8 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm appearance-none cursor-pointer"
              >
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
          );
        })}
      </>
    );
  }

  const activeFilters = filters.filter((f) => f.options.length > 0 && f.value !== f.options[0].value);
  const activeCount = activeFilters.length;
  const resultLabel = resultCount === undefined
    ? 'Show results'
    : `Show ${resultCount} ${resultCount === 1 ? noun.one : noun.many}`;

  const handleClearAll = () => {
    if (onClearAll) {
      onClearAll();
      return;
    }
    for (const f of activeFilters) {
      f.onChange(f.options[0].value);
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label={activeCount > 0 ? `Filter, ${activeCount} active` : 'Filter'}
        onClick={() => setOpen(true)}
        className="min-h-11 w-full inline-flex items-center justify-center gap-2 px-4 rounded-lg bg-surface border border-border text-sm font-medium text-text hover:bg-surface-hover"
      >
        <SlidersHorizontal size={16} className="text-text-muted shrink-0" />
        <span>Filter</span>
        {activeCount > 0 && (
          <span
            aria-hidden="true"
            className="min-w-5 h-5 px-1.5 inline-flex items-center justify-center rounded-full bg-terracotta text-ivory font-mono tabular-nums text-[11px] font-semibold"
          >
            {activeCount}
          </span>
        )}
      </button>

      <Sheet isOpen={open} onClose={() => setOpen(false)} side="bottom" title="Filter">
        <div className="space-y-5">
          {filters.map((f) => (
            <div key={f.id} className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                {f.label}
              </p>
              {f.options.length <= 6 ? (
                <div
                  role="group"
                  aria-label={`Filter by ${f.label}`}
                  className="flex flex-wrap gap-2"
                >
                  {f.options.map((o) => {
                    const selected = f.value === o.value;
                    return (
                      <button
                        key={o.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => f.onChange(o.value)}
                        className={clsx(
                          'min-h-11 rounded-full px-4 text-sm font-medium transition-colors',
                          selected
                            ? 'bg-terracotta text-ivory'
                            : 'bg-surface border border-border text-text hover:bg-surface-hover',
                        )}
                      >
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <select
                  aria-label={`Filter by ${f.label}`}
                  value={f.value}
                  onChange={(e) => f.onChange(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 bg-surface border border-border rounded-lg text-base text-text focus:ring-2 focus:ring-focus-blue outline-none"
                >
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              )}
            </div>
          ))}
        </div>

        <div className="mt-6 space-y-2">
          {activeCount > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="min-h-11 w-full text-sm font-medium text-text-muted hover:text-text"
            >
              Clear all
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="min-h-12 w-full rounded-lg bg-terracotta hover:bg-terracotta-hover text-ivory text-sm font-semibold transition-colors"
          >
            {resultLabel}
          </button>
        </div>
      </Sheet>
    </>
  );
}
