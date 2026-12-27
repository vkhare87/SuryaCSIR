import { Badge } from '../ui/Cards';
import { STATUS_LABEL, daysRemaining } from '../../lib/apar/scoring';
import type { AparStatus } from '../../types/apar';

const VARIANT: Record<AparStatus, 'neutral' | 'warning' | 'info' | 'success' | 'danger'> = {
  DRAFT: 'neutral',
  SUBMITTED_TO_RO: 'warning',
  SUBMITTED_TO_REVO: 'info',
  HEAD_OF_LAB_REVIEW: 'warning',
  REVIEWED_PENDING_DISCLOSURE: 'info',
  COMMUNICATED: 'info',
  REPRESENTATION_FILED: 'danger',
  FINALIZED: 'success',
};

export function AparStatusBadge({ status }: { status: AparStatus }) {
  return <Badge variant={VARIANT[status]}>{STATUS_LABEL[status]}</Badge>;
}

export function AparSlaPill({ dueAt, labelPrefix = 'RO window' }: { dueAt: string | null; labelPrefix?: string }) {
  const days = daysRemaining(dueAt);
  if (days === null) return null;
  if (days < 0) {
    return (
      <Badge variant="danger">
        {labelPrefix}: overdue {Math.abs(days)}d (manual forward only)
      </Badge>
    );
  }
  return (
    <Badge variant={days <= 7 ? 'warning' : 'neutral'}>
      {labelPrefix}: {days}d left
    </Badge>
  );
}
