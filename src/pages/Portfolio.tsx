import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { Card, Badge } from '../components/ui/Cards';
import { Button } from '../components/ui/Button';
import { Pager, usePager } from '../components/ui/Pager';
import { EmptyState } from '../components/ui/EmptyState';
import { Gauge } from 'lucide-react';
import { loadPortfolio } from '../lib/projects/projectFileApi';
import { fetchProjectSchemes } from '../lib/bd/schemesApi';
import { SCHEMES } from '../lib/projects/schemes';
import { fetchPortfolioHealthSnapshot, type PortfolioHealthRow } from '../lib/analytics/snapshotsApi';
import { DECISION_LABELS, portfolioHealth, type Health } from '../lib/projects/monitoring';
import { STAGE_LABELS } from '../lib/projects/stage';
import { rupees } from '../lib/projects/heads';
import { friendlyError } from '../lib/errors';
import { riskScatterPoints } from '../lib/analytics/riskScatter';
import { RiskScatter } from '../components/viz/RiskScatter';
import { BusinessCaseChainCard } from '../components/projects/BusinessCaseChainCard';
import type { PortfolioRow } from '../types/projectFile';
import type { ProjectStage } from '../types';

const HEALTH: Record<Health, { label: string; variant: 'danger' | 'warning' | 'success' }> = {
  behind: { label: 'Behind', variant: 'danger' },
  watch: { label: 'Watch', variant: 'warning' },
  'on-track': { label: 'On track', variant: 'success' },
};
const RANK: Record<Health, number> = { behind: 0, watch: 1, 'on-track': 2 };

function Bar({ value, label }: { value: number | null; label: string }) {
  if (value === null) return <span className="text-xs text-text-muted">—</span>;
  const v = Math.max(0, Math.min(100, value));
  return (
    <span className="flex items-center gap-2" title={`${label}: ${Math.round(value)}%`}>
      <span className="w-20 h-1.5 rounded-full bg-surface-hover overflow-hidden" aria-hidden>
        <span className="block h-full bg-text-muted" style={{ width: `${v}%` }} />
      </span>
      <span className="font-mono text-xs tabular-nums text-text w-9 text-right">{Math.round(value)}%</span>
    </span>
  );
}

export default function Portfolio() {
  const [rows, setRows] = useState<PortfolioRow[] | null>(null);
  const [snapshot, setSnapshot] = useState<PortfolioHealthRow[]>([]);
  const [schemeOptions, setSchemeOptions] = useState<{ code: string; label: string }[]>([...SCHEMES]);
  const [error, setError] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const track = searchParams.get('track') || 'ALL';
  const onlyAttention = searchParams.get('attention') === '1';

  useEffect(() => {
    let cancelled = false;
    fetchProjectSchemes().then((list) => {
      if (!cancelled && list.length > 0) {
        setSchemeOptions(list.map((s) => ({ code: s.code, label: s.name })));
      }
    }, () => {});
    return () => { cancelled = true; };
  }, []);

  const setTrack = useCallback((nextTrack: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextTrack === 'ALL') next.delete('track');
      else next.set('track', nextTrack);
      return next;
    });
  }, [setSearchParams]);

  const setOnlyAttention = useCallback((checked: boolean) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (!checked) next.delete('attention');
      else next.set('attention', '1');
      return next;
    });
  }, [setSearchParams]);

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const [portfolioRows, healthRows] = await Promise.all([
        loadPortfolio(),
        fetchPortfolioHealthSnapshot().catch(() => [] as PortfolioHealthRow[]),
      ]);
      setRows(portfolioRows);
      setSnapshot(healthRows);
    } catch (e) {
      setError(friendlyError(e));
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const snapshotTotals = useMemo(() => {
    if (snapshot.length === 0) return null;
    return snapshot.reduce(
      (acc, r) => ({
        sanctioned: acc.sanctioned + r.sanctioned_cost,
        received: acc.received + r.total_received,
        spent: acc.spent + r.total_spent,
        engagements: acc.engagements + r.active_engagements,
      }),
      { sanctioned: 0, received: 0, spent: 0, engagements: 0 },
    );
  }, [snapshot]);

  const view = useMemo(() => (rows ?? [])
    .map(r => ({ r, health: portfolioHealth(r) }))
    .filter(({ r }) => track === 'ALL' || (track === 'NONE' ? !r.track : r.track === track))
    .filter(({ health }) => !onlyAttention || health !== 'on-track')
    .sort((a, b) => RANK[a.health] - RANK[b.health] || b.r.overdue - a.r.overdue || a.r.projectNo.localeCompare(b.r.projectNo)),
  [rows, track, onlyAttention]);

  const { rows: page, pager } = usePager(view, 10, `${track}|${onlyAttention}`);
  const scatter = useMemo(() => riskScatterPoints(view.map(({ r }) => r)), [view]);

  const counts = useMemo(() => {
    const all = (rows ?? []).map(portfolioHealth);
    return { behind: all.filter(h => h === 'behind').length, watch: all.filter(h => h === 'watch').length, total: all.length };
  }, [rows]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-[500] font-serif text-text">Project portfolio</h1>
        <p className="text-sm text-text-muted">
          Every running project: time elapsed against money spent and milestones met, and what is overdue.
        </p>
      </div>

      {rows && (
        <p className="text-sm text-text">
          <span className="font-mono">{counts.total}</span> running ·{' '}
          <span className="font-mono text-danger">{counts.behind}</span> behind ·{' '}
          <span className="font-mono">{counts.watch}</span> to watch
        </p>
      )}

      {snapshotTotals && (
        <div
          className="grid grid-cols-1 min-[420px]:grid-cols-2 xl:grid-cols-4 gap-3"
          aria-label="Portfolio Financial & Engagement Snapshot"
        >
          <Card className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">Sanctioned Cost</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-text">{rupees(snapshotTotals.sanctioned)}</div>
          </Card>
          <Card className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">Funds Received</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-text">{rupees(snapshotTotals.received)}</div>
          </Card>
          <Card className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">Total Spent</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-text">{rupees(snapshotTotals.spent)}</div>
          </Card>
          <Card className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">Active Engagements</div>
            <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-text">{snapshotTotals.engagements}</div>
          </Card>
        </div>
      )}

      <div className="flex flex-wrap gap-3 items-center">
        <select aria-label="Track" value={track} onChange={(e) => setTrack(e.target.value)}
          className="px-3 py-2 bg-surface border border-border rounded-lg text-sm text-text">
          <option value="ALL">All tracks</option>
          {schemeOptions.map((s) => <option key={s.code} value={s.code}>{s.code} — {s.label}</option>)}
          <option value="NONE">Not classified</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-text">
          <input type="checkbox" checked={onlyAttention} onChange={(e) => setOnlyAttention(e.target.checked)} />
          Only those needing attention
        </label>
      </div>

      {rows && rows.length > 0 && (
        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Time against money</h2>
          <p className="text-xs text-text-muted">
            Each dot is a project. Bigger dots have bigger budgets. Dots above the dashed line spend faster than time passes.
          </p>
          <RiskScatter points={scatter} />
        </Card>
      )}

      {error && (
        <div className="space-y-3">
          <EmptyState variant="error" title="The portfolio could not be loaded" description={error} />
          <div className="flex justify-center">
            <Button variant="secondary" size="sm" onClick={() => void loadAll()}>
              Retry
            </Button>
          </div>
        </div>
      )}
      {!error && rows && view.length === 0 && (
        <EmptyState icon={Gauge} title="No running projects to show" description="Projects appear here once sanctioned." />
      )}
      {view.length > 0 && (
        <Card className="p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[56rem]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-text-muted border-b border-border">
                  <th className="px-4 py-2 font-semibold">Project</th>
                  <th className="px-4 py-2 font-semibold">Stage</th>
                  <th className="px-4 py-2 font-semibold">Time</th>
                  <th className="px-4 py-2 font-semibold">Money</th>
                  <th className="px-4 py-2 font-semibold">Milestones</th>
                  <th className="px-4 py-2 font-semibold">Overdue</th>
                  <th className="px-4 py-2 font-semibold">Next due</th>
                  <th className="px-4 py-2 font-semibold">Last review</th>
                  <th className="px-4 py-2 font-semibold" />
                </tr>
              </thead>
              <tbody>
                {page.map(({ r, health }) => (
                  <tr key={r.projectId} className="border-t border-border align-top">
                    <td className="px-4 py-2.5">
                      <Link to={`/projects/${encodeURIComponent(r.projectId)}?tab=monitoring`} className="font-mono text-xs text-brand-blue underline">{r.projectNo}</Link>
                      <span className="block text-text max-w-[18rem] truncate" title={r.projectName}>{r.projectName}</span>
                      <span className="block text-xs text-text-muted">{r.piName} · {r.divisionCode}</span>
                    </td>
                    <td className="px-4 py-2.5 text-text">{STAGE_LABELS[r.stage as ProjectStage] ?? r.stage}</td>
                    <td className="px-4 py-2.5"><Bar value={r.elapsedPct} label="Time elapsed" /></td>
                    <td className="px-4 py-2.5">
                      <Bar value={r.sanctionedCost ? (100 * r.spent) / r.sanctionedCost : null} label="Money spent" />
                      <span className="block text-[11px] text-text-muted font-mono">{rupees(r.spent)}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <Bar value={r.milestonesTotal ? (100 * r.milestonesAchieved) / r.milestonesTotal : null} label="Milestones met" />
                      <span className="block text-[11px] text-text-muted">{r.milestonesAchieved} of {r.milestonesTotal}</span>
                    </td>
                    <td className={clsx('px-4 py-2.5 font-mono tabular-nums', r.overdue + r.minutesOverdue > 0 ? 'text-danger' : 'text-text-muted')}>
                      {r.overdue + r.minutesOverdue}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-text">{r.nextDue ?? '—'}</td>
                    <td className="px-4 py-2.5 text-xs text-text">{r.lastDecision ? DECISION_LABELS[r.lastDecision] : '—'}</td>
                    <td className="px-4 py-2.5"><Badge variant={HEALTH[health].variant}>{HEALTH[health].label}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager pager={pager} label="projects" className="px-4 py-2 border-t border-border" />
        </Card>
      )}
      <BusinessCaseChainCard />
    </div>
  );
}
