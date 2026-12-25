import { Card } from '../ui/Cards';
import { useDashboardSummary } from '../../hooks/useDashboardSummary';

/**
 * Compact server-aggregated KPI strip backed by `institute_dashboard_summary()`
 * with 60s SWR caching so dashboards render live counts before full tables load.
 */
export function InstituteSummaryStrip() {
  const { summary } = useDashboardSummary();
  if (!summary) return null;

  const items = [
    { label: 'Active Projects', value: summary.projects_active, sub: `of ${summary.projects_total}` },
    { label: 'Staff on Roll', value: summary.staff_total, sub: `${summary.divisions_total} divisions` },
    { label: 'Expiring Contracts (90d)', value: summary.engagements_expiring_90d, sub: 'project staff' },
    { label: 'Pending Work Reports', value: summary.work_reports_pending, sub: 'awaiting review' },
    { label: 'Open Tickets', value: summary.tickets_open, sub: 'helpdesk' },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3" aria-label="Live server summary">
      {items.map((item) => (
        <Card key={item.label} className="px-3.5 py-2.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted truncate">
            {item.label}
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-xl font-semibold text-text font-mono tabular-nums">{item.value}</span>
            <span className="text-[11px] text-text-muted truncate">{item.sub}</span>
          </div>
        </Card>
      ))}
    </div>
  );
}
