import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Briefcase, ChevronRight, IndianRupee, TrendingUp } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { Card } from '../../components/ui/Cards';
import { KpiCard } from '../../components/ui/KpiCard';
import { InsightsStrip } from '../../components/viz/InsightsStrip';
import { formatMetric } from '../../lib/metrics/api';
import { parseCost } from '../../utils/parseCost';
import { isActiveProject, projectStatusLabel } from '../../lib/projects/stage';
import { fetchBdEcfSummary, type BdEcfSummary } from '../../lib/bd/commercializationApi';
import { UcSeQueueCard } from '../../components/projects/UcSeQueueCard';

// Utilization outlier thresholds — low burn suggests underspend risk,
// near-100%+ suggests overrun risk. Both worth a finance officer's attention.
const LOW_UTILIZATION_PCT = 30;
const HIGH_UTILIZATION_PCT = 95;

export function FinanceAdminView() {
  const { projects } = useData();
  const [ecf, setEcf] = useState<BdEcfSummary | null>(null);

  const refreshEcf = useCallback(() => {
    fetchBdEcfSummary().then(setEcf, () => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchBdEcfSummary().then((res) => { if (!cancelled) setEcf(res); }, () => {});
    return () => { cancelled = true; };
  }, []);

  const activeProjects = projects.filter(isActiveProject).length;
  const totalSanctioned = useMemo(
    () => projects.reduce((sum, p) => sum + parseCost(p.SanctionedCost), 0),
    [projects],
  );
  const sanctionedDisplay = formatMetric(totalSanctioned, 'inr');

  const utilizationOutliers = useMemo(() => {
    return projects
      .filter(isActiveProject)
      .map((p) => {
        const sanctioned = parseCost(p.SanctionedCost);
        const utilized = parseCost(p.UtilizedAmount);
        const pct = sanctioned > 0 ? (utilized / sanctioned) * 100 : null;
        return { project: p, pct };
      })
      .filter((r): r is { project: typeof projects[number]; pct: number } =>
        r.pct !== null && (r.pct <= LOW_UTILIZATION_PCT || r.pct >= HIGH_UTILIZATION_PCT))
      .sort((a, b) => a.pct - b.pct);
  }, [projects]);

  const queues = [
    {
      key: 'uc-finance',
      count: ecf?.pending_uc_finance ?? 0,
      label: 'UC/SE awaiting Finance verification',
      detail: 'Verify GFR 12A/12C & Statement of Expenditure before Director signature',
      to: '#uc-se-queue',
    },
    {
      key: 'rev-approvals',
      count: ecf?.revenue_pending_approvals ?? 0,
      label: 'Revenue-sharing distributions pending',
      detail: 'Approve CSIR Lab / HQ / Inventor splits or mark disbursed',
      to: '/bd?tab=revenue',
    },
    {
      key: 'service-pay',
      count: ecf?.pending_service_payments ?? 0,
      label: 'Invoiced consultancy & testing awaiting payment',
      detail: 'Confirm CNP / TSP client payment receipts with UTR reference',
      to: '/bd?tab=services',
    },
    {
      key: 'ms-receipts',
      count: ecf?.pending_milestone_receipts ?? 0,
      label: 'Tech transfer milestones awaiting receipt',
      detail: 'Record upfront fees, royalties and renewal receipts',
      to: '/bd?tab=revenue',
    },
  ];

  return (
    <div className="space-y-8 pb-12">
      <div>
        <h1 className="text-3xl font-[500] text-text uppercase tracking-tight font-serif">
          Finance Administration
        </h1>
        <p className="text-text-muted mt-1 text-sm font-medium">
          Projects funding, External Cash Flow (ECF), UC/SE verification, and BD revenue approvals
        </p>
      </div>

      <InsightsStrip cols={3}>
        <KpiCard
          to="/projects"
          label="Total Projects"
          value={projects.length}
          icon={<Briefcase size={18} />}
          sublabel="All statuses"
        />
        <KpiCard
          to="/projects"
          label="Active Projects"
          value={activeProjects}
          icon={<TrendingUp size={18} />}
          sublabel="Currently running"
        />
        <KpiCard
          label="Total Sanctioned Cost"
          value={sanctionedDisplay}
          icon={<IndianRupee size={18} />}
          sublabel="Sum across all projects"
        />
      </InsightsStrip>

      {ecf && (
        <div className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            External Cash Flow (ECF) Snapshot · FY {ecf.fiscal_year}
          </h2>
          <InsightsStrip cols={4}>
            <KpiCard
              to="/bd?tab=revenue"
              label="Total ECF Received"
              value={formatMetric(ecf.total_ecf_received_inr, 'inr')}
              icon={<IndianRupee size={18} />}
              sublabel="Grants + CNP/TSP + Licensing"
            />
            <KpiCard
              to="/bd?tab=services"
              label="Consultancy & Testing"
              value={formatMetric(ecf.service_received_inr, 'inr')}
              icon={<TrendingUp size={18} />}
              sublabel={`Quoted: ${formatMetric(ecf.service_quoted_inr, 'inr')}`}
            />
            <KpiCard
              to="/bd?tab=revenue"
              label="Licensing Receipts"
              value={formatMetric(ecf.licensing_received_inr, 'inr')}
              icon={<IndianRupee size={18} />}
              sublabel={`Pipeline: ${formatMetric(ecf.licensing_pipeline_inr, 'inr')}`}
            />
            <KpiCard
              to="/projects"
              label="Grant Receipts (FY)"
              value={formatMetric(ecf.grant_receipts_fy_inr, 'inr')}
              icon={<Briefcase size={18} />}
              sublabel={`Distributed: ${formatMetric(ecf.revenue_distributed_fy_inr, 'inr')}`}
            />
          </InsightsStrip>
        </div>
      )}

      <Card className="p-0 overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <h2 className="text-base font-semibold text-text uppercase tracking-wide">
            Finance Approval &amp; Receipt Queues
          </h2>
          <Link to="/bd?tab=revenue" className="text-xs text-brand-blue hover:underline">Open Revenue Ledger</Link>
        </div>
        <ul className="divide-y divide-border">
          {queues.map((item) => (
            <li key={item.key}>
              {item.to.startsWith('#') ? (
                <button
                  type="button"
                  onClick={() => document.getElementById(item.to.slice(1))?.scrollIntoView({ behavior: 'smooth' })}
                  className="w-full text-left flex items-center gap-4 px-6 py-4 hover:bg-surface-hover transition-colors"
                >
                  <span className="w-10 text-right text-2xl font-[500] font-serif text-text tabular-nums">
                    {item.count}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-text">{item.label}</span>
                    <span className="block text-xs text-text-muted">{item.detail}</span>
                  </span>
                  <ChevronRight size={16} className="text-text-muted shrink-0" />
                </button>
              ) : (
                <Link to={item.to} className="flex items-center gap-4 px-6 py-4 hover:bg-surface-hover transition-colors">
                  <span className="w-10 text-right text-2xl font-[500] font-serif text-text tabular-nums">
                    {item.count}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-text">{item.label}</span>
                    <span className="block text-xs text-text-muted">{item.detail}</span>
                  </span>
                  <ChevronRight size={16} className="text-text-muted shrink-0" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <UcSeQueueCard id="uc-se-queue" onChanged={refreshEcf} />

      <Card className="p-0 overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex items-center gap-2">
          <AlertTriangle size={16} className="text-terracotta" />
          <h2 className="text-base font-semibold text-text uppercase tracking-wide">
            Utilization Outliers — active projects
          </h2>
          <span className="text-[10px] text-text-muted font-normal normal-case ml-1">
            ≤{LOW_UTILIZATION_PCT}% (underspend) or ≥{HIGH_UTILIZATION_PCT}% (overrun risk)
          </span>
        </div>
        {utilizationOutliers.length === 0 ? (
          <p className="text-xs text-text-muted italic py-8 text-center">No projects outside the healthy utilization band.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-surface-hover">
                  <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-text-muted">Project</th>
                  <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-text-muted">Division</th>
                  <th className="px-6 py-3 text-right text-[11px] font-semibold uppercase tracking-widest text-text-muted">Sanctioned</th>
                  <th className="px-6 py-3 text-right text-[11px] font-semibold uppercase tracking-widest text-text-muted">Utilized</th>
                  <th className="px-6 py-3 text-right text-[11px] font-semibold uppercase tracking-widest text-text-muted">%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {utilizationOutliers.map(({ project: p, pct }) => (
                  <tr key={p.ProjectID} className="hover:bg-surface-hover transition-colors">
                    <td className="px-6 py-3 text-text font-medium max-w-[220px] truncate">{p.ProjectName}</td>
                    <td className="px-6 py-3 text-text-muted font-mono text-xs">{p.DivisionCode}</td>
                    <td className="px-6 py-3 text-right text-text font-mono text-xs">₹{parseCost(p.SanctionedCost).toLocaleString('en-IN')}</td>
                    <td className="px-6 py-3 text-right text-text-muted font-mono text-xs">₹{parseCost(p.UtilizedAmount).toLocaleString('en-IN')}</td>
                    <td className="px-6 py-3 text-right">
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        pct <= LOW_UTILIZATION_PCT ? 'bg-badge-warning-bg text-badge-warning-fg' : 'bg-badge-danger-bg text-badge-danger-fg'
                      }`}>
                        {pct.toFixed(0)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="px-6 py-4 border-b border-border">
          <h2 className="text-base font-semibold text-text uppercase tracking-wide">All Projects</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-surface-hover">
                <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-text-muted">Project Name</th>
                <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-text-muted">Fund Type</th>
                <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-text-muted">Sponsorer</th>
                <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-text-muted">Status</th>
                <th className="px-6 py-3 text-right text-[11px] font-semibold uppercase tracking-widest text-text-muted">Sanctioned Cost</th>
                <th className="px-6 py-3 text-right text-[11px] font-semibold uppercase tracking-widest text-text-muted">Utilized</th>
                <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-text-muted">Start Date</th>
                <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-text-muted">Completion Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {projects.map((p) => {
                const sanctioned = parseCost(p.SanctionedCost);
                const utilized = parseCost(p.UtilizedAmount);
                return (
                  <tr key={p.ProjectID} className="hover:bg-surface-hover transition-colors">
                    <td className="px-6 py-3 text-text font-medium max-w-[200px] truncate">{p.ProjectName}</td>
                    <td className="px-6 py-3 text-text-muted">{p.FundType}</td>
                    <td className="px-6 py-3 text-text-muted">{p.SponsorerName}</td>
                    <td className="px-6 py-3">
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                        isActiveProject(p)
                          ? 'bg-badge-success-bg text-badge-success-fg'
                          : 'bg-surface-hover text-text-muted'
                      }`}>
                        {projectStatusLabel(p)}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-right text-text font-mono text-xs">
                      {sanctioned > 0 ? `₹${sanctioned.toLocaleString('en-IN')}` : '—'}
                    </td>
                    <td className="px-6 py-3 text-right text-text-muted font-mono text-xs">
                      {utilized > 0 ? `₹${utilized.toLocaleString('en-IN')}` : '—'}
                    </td>
                    <td className="px-6 py-3 text-text-muted text-xs">{p.StartDate}</td>
                    <td className="px-6 py-3 text-text-muted text-xs">{p.CompletioDate}</td>
                  </tr>
                );
              })}
              {projects.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-6 py-8 text-center text-text-muted text-xs italic">
                    No project records found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
