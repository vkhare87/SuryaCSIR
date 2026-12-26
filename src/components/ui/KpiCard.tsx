import type React from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { useDataLoading } from '../../contexts/DataContext';
import { cn } from '../../utils/cn';
import { useCountUp } from '../../utils/useCountUp';

interface KpiCardProps {
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  sublabel?: string;
  /** % change vs previous period; positive → up chip, negative → down chip */
  delta?: number;
  /** optional right-aligned sparkline / mini-chart slot */
  sparkline?: React.ReactNode;
  className?: string;
  /** Drill-down destination; makes the whole card a link. */
  to?: string;
  /** Defaults to the shared data-load flag; pass explicitly for values from other sources. */
  loading?: boolean;
}

export function KpiCard({ label, value, icon, sublabel, delta, sparkline, className, to, loading }: KpiCardProps) {
  const dataLoading = useDataLoading();
  const isLoading = loading ?? dataLoading;
  const numeric = typeof value === 'number' ? value : null;
  const counted = useCountUp(numeric ?? 0, 1200, numeric !== null);
  const shown = isLoading ? '—' : numeric !== null ? counted.toLocaleString() : value;
  const up = (delta ?? 0) >= 0;

  const card = (
    <div
      aria-busy={isLoading || undefined}
      className={cn(
        "@container group relative h-full overflow-hidden bg-surface-raised border border-border rounded-xl p-4 flex flex-col gap-2",
        "shadow-[var(--shadow-e2)] hover:shadow-[var(--shadow-e3)] hover:-translate-y-0.5 transition-all",
        className
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 -top-8 h-24 opacity-0 group-hover:opacity-100 transition-opacity"
           style={{ background: 'var(--gradient-glow)' }} />
      <div className="relative flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-widest text-stone-gray">{label}</span>
        {icon && <span className="hidden @[9rem]:block shrink-0 text-terracotta">{icon}</span>}
      </div>
      <div className="relative flex items-end justify-between gap-3">
        <div className="text-2xl @[11rem]:text-3xl font-[500] text-text font-serif tabular-nums">{shown}</div>
        {sparkline && <div className="h-10 w-24 shrink-0">{sparkline}</div>}
      </div>
      <div className="relative flex items-center gap-2">
        {typeof delta === 'number' && (
          <span className={cn(
            "inline-flex items-center gap-0.5 text-xs font-semibold rounded-full px-1.5 py-0.5",
            up ? "text-archive-green bg-archive-green/10"
               : "text-danger bg-danger/10"
          )}>
            {up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {Math.abs(delta)}%
          </span>
        )}
        {(isLoading || sublabel) && <span className="text-xs text-stone-gray">{isLoading ? 'Loading…' : sublabel}</span>}
      </div>
    </div>
  );

  return to ? (
    <Link to={to} className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-blue">
      {card}
    </Link>
  ) : card;
}
