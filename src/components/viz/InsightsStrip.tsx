import type { ReactNode } from 'react';

interface InsightsStripProps {
  /** Most tiles in one row. Fewer when the strip itself is narrow. */
  cols?: 3 | 4 | 5 | 6;
  children: ReactNode;
}

const COLS = {
  3: 'grid-cols-1 @lg:grid-cols-3',
  4: 'grid-cols-2 @3xl:grid-cols-4',
  5: 'grid-cols-2 @lg:grid-cols-3 @4xl:grid-cols-5',
  6: 'grid-cols-2 @lg:grid-cols-3 @5xl:grid-cols-6',
};

/**
 * Row of number tiles. Columns follow the width of the strip, not of the
 * screen, because side panels often leave it only part of the screen.
 */
export function InsightsStrip({ cols = 5, children }: InsightsStripProps) {
  return (
    <div className="@container">
      <div className={`grid gap-3 ${COLS[cols]}`}>{children}</div>
    </div>
  );
}
