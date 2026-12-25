import type { LucideIcon } from 'lucide-react';
import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useDataLoading, useDataLoadFailed } from '../../contexts/DataContext';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: { label: string; to: string };
  className?: string;
  variant?: 'empty' | 'error';
}

export function EmptyState({ icon: Icon, title, description, action, className, variant = 'empty' }: EmptyStateProps) {
  const dataLoading = useDataLoading();
  const loadFailed = useDataLoadFailed();
  const isError = variant === 'error';
  // Tables load when a page first reads them: "nothing here" is not known until they answer.
  if (dataLoading && !isError) {
    return (
      <div className={clsx('rounded-[12px] border border-dashed border-border bg-surface px-6 py-12 text-center text-sm text-text-muted', className)} role="status">
        Loading…
      </div>
    );
  }
  const ResolvedIcon = Icon ?? (isError ? AlertTriangle : undefined);
  return (
    <div
      className={clsx(
        'flex flex-col items-center justify-center text-center',
        'rounded-[12px] border border-dashed bg-surface',
        'px-6 py-12 gap-3',
        isError ? 'border-danger/40' : 'border-border',
        className
      )}
      role={isError ? 'alert' : undefined}
    >
      {ResolvedIcon ? (
        <ResolvedIcon
          className={clsx('w-10 h-10', isError ? 'text-danger' : 'text-text-muted')}
          aria-hidden="true"
        />
      ) : null}
      <h3 className={clsx('text-base font-semibold', isError ? 'text-danger' : 'text-text')}>{title}</h3>
      {description ? <p className="text-sm text-text-muted max-w-md">{description}</p> : null}
      {loadFailed && !isError ? (
        <p role="alert" className="text-sm text-danger max-w-md">Some data did not load, so this list may be incomplete. Reload the page to try again.</p>
      ) : null}
      {action ? (
        <Link
          to={action.to}
          className="mt-2 inline-flex items-center rounded-md bg-brand-blue px-4 py-2 text-sm font-medium text-ivory hover:opacity-90 transition-opacity"
        >
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}
