import type { ReactNode } from 'react';
import clsx from 'clsx';

interface SplitQueueLayoutProps {
  list: ReactNode;
  detail: ReactNode;
  className?: string;
}

/**
 * Responsive two-column master-detail workspace for high-volume approval queues.
 */
export function SplitQueueLayout({ list, detail, className }: SplitQueueLayoutProps) {
  return (
    <div className={clsx('grid grid-cols-1 lg:grid-cols-12 gap-5 items-start', className)}>
      <div className="lg:col-span-5 min-w-0 space-y-3">{list}</div>
      <div className="lg:col-span-7 min-w-0 lg:sticky lg:top-20">{detail}</div>
    </div>
  );
}
