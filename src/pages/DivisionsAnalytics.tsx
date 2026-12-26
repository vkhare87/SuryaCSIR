import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { useData } from '../contexts/DataContext';
import { splitAreas } from '../lib/divisions/areas';
import { instituteFreshness, type Staleness } from '../lib/divisions/freshness';
import { GroupChips } from '../components/ui/Pager';
import { ChartCard } from '../components/viz/ChartCard';
import { ChartDataTableToggle } from '../components/ui/ChartDataTableToggle';
import { fetchDivisionMetricsSnapshot, type DivisionMetricsRow } from '../lib/analytics/snapshotsApi';
import { CategoryBar } from '../components/viz/CategoryBar';
import { Treemap } from '../components/viz/Treemap';
import { Heatmap } from '../components/viz/Heatmap';
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SEMANTIC } from '../components/viz/palette';
import { isActiveProject } from '../lib/projects/stage';
import { DivisionScorecard } from '../components/DivisionScorecard';
import { ExpertiseHeatmap } from '../components/ExpertiseHeatmap';
import { ManpowerTable } from '../components/ManpowerTable';

const STALENESS_STYLE: Record<Staleness, string> = {
  fresh: 'bg-archive-green/10 text-archive-green dark:bg-archive-green/30',
  aging: 'bg-badge-warning-bg text-badge-warning-fg dark:bg-turmeric/30 dark:text-turmeric',
  stale: 'bg-badge-danger-bg text-badge-danger-fg dark:bg-danger/30 dark:text-danger',
  empty: 'bg-surface-hover text-text-muted',
};

const VIEWS = [{ id: 'people', label: 'Manpower' }, { id: 'research', label: 'Research' }, { id: 'data', label: 'Scores and data' }];

export default function DivisionsAnalytics() {
  const [view, setView] = useState('people');
  const { divisions, staff, projects, scientificOutputs, ipIntelligence, mous, techTransfers, phDStudents } = useData();
  const [divisionMetrics, setDivisionMetrics] = useState<DivisionMetricsRow[]>([]);

  useEffect(() => {
    let active = true;
    fetchDivisionMetricsSnapshot()
      .then((rows) => { if (active) setDivisionMetrics(rows); })
      .catch(() => { /* fallback to client DataContext arrays */ });
    return () => { active = false; };
  }, []);

  const freshness = useMemo(
    () => instituteFreshness(divisions, {
      staff, projects, scientificOutputs, ipIntelligence, mous, techTransfers, phDStudents,
    }),
    [divisions, staff, projects, scientificOutputs, ipIntelligence, mous, techTransfers, phDStudents],
  );

  const strengthGrouped = useMemo(
    () =>
      divisions.map((d) => ({
        label: d.divCode,
        sanctioned: d.divSanctionedstrength || 0,
        current: d.divCurrentStrength || 0,
      })),
    [divisions],
  );

  const treemapData = useMemo(
    () =>
      divisions
        .map((d) => ({ name: d.divCode, size: d.divCurrentStrength || 0 }))
        .filter((d) => d.size > 0),
    [divisions],
  );

  const projectsByDivision = useMemo(
    () => {
      if (divisionMetrics.length > 0) {
        return [...divisionMetrics]
          .map((m) => ({ label: m.div_code, value: m.active_projects }))
          .sort((a, b) => b.value - a.value);
      }
      return divisions
        .map((d) => ({
          label: d.divCode,
          value: projects.filter((p) => p.DivisionCode === d.divCode && isActiveProject(p)).length,
        }))
        .sort((a, b) => b.value - a.value);
    },
    [divisionMetrics, divisions, projects],
  );

  const outputDensity = useMemo(
    () =>
      divisions
        .map((d) => {
          const scientistsInDiv = staff.filter((s) => s.Division === d.divCode).length || 1;
          const pubs = scientificOutputs.filter((o) => o.divisionCode === d.divCode).length;
          return { label: d.divCode, value: Math.round((pubs / scientistsInDiv) * 100) / 100 };
        })
        .sort((a, b) => b.value - a.value),
    [divisions, staff, scientificOutputs],
  );

  const researchAreaHeatmap = useMemo(() => {
    const areaSet = new Set<string>();
    for (const d of divisions) {
      splitAreas(d.divResearchAreas).forEach((a) => areaSet.add(a));
    }
    const areas = Array.from(areaSet).sort().slice(0, 12);
    const divs = divisions.map((d) => d.divCode);
    const cells = [];
    for (const d of divisions) {
      const myAreas = new Set(splitAreas(d.divResearchAreas));
      for (const a of areas) {
        cells.push({ row: d.divCode, col: a, value: myAreas.has(a) ? 1 : 0 });
      }
    }
    return { cells, rows: divs, cols: areas };
  }, [divisions]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <GroupChips label="View" className="lg:col-span-2" chips={VIEWS} value={view} onChange={setView} />
      {view === 'people' && <ManpowerTable />}
      {view === 'research' && <div className="lg:col-span-2"><ExpertiseHeatmap /></div>}
      {view === 'data' && (<>
      <DivisionScorecard />
      <ChartCard
        title="Data freshness"
        subtitle="record completeness per division — worst first"
        className="lg:col-span-2"
        bodyClassName="min-h-0"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] font-semibold uppercase tracking-widest text-text-muted">
                <th className="px-3 py-2">Division</th>
                <th className="px-3 py-2 w-48">Completeness</th>
                <th className="px-3 py-2">Latest record</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Gaps</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {freshness.map((f) => (
                <tr key={f.divCode}>
                  <td className="px-3 py-2.5 font-mono text-xs font-semibold text-text" title={f.divName}>
                    {f.divCode}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-surface-hover overflow-hidden">
                        <div
                          className={clsx(
                            'h-full rounded-full',
                            f.completeness >= 80 ? 'bg-archive-green' : f.completeness >= 50 ? 'bg-turmeric' : 'bg-danger',
                          )}
                          style={{ width: `${f.completeness}%` }}
                        />
                      </div>
                      <span className="text-xs font-semibold tabular-nums text-text-muted w-9 text-right">
                        {f.completeness}%
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-xs tabular-nums text-text-muted">
                    {f.latestRecordYear ?? '—'}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={clsx('inline-flex text-xs font-semibold px-2 py-0.5 rounded-full', STALENESS_STYLE[f.staleness])}>
                      {f.staleness}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-text-muted">
                    {f.gaps.slice(0, 3).join('; ') || '—'}
                    {f.gaps.length > 3 && ` (+${f.gaps.length - 3} more)`}
                  </td>
                </tr>
              ))}
              {freshness.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-xs text-text-muted italic">
                    No division data available.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </ChartCard>

      </>)}
      {view === 'people' && (<>
      <ChartCard title="Sanctioned vs Current" subtitle="strength per division" className="lg:col-span-2">
        <ChartDataTableToggle
          title="Division Strength Breakdown"
          columns={[
            { key: 'label', label: 'Division' },
            { key: 'sanctioned', label: 'Sanctioned', align: 'right' },
            { key: 'current', label: 'Current', align: 'right' },
          ]}
          rows={strengthGrouped}
        >
          <div style={{ width: '100%', height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={strengthGrouped} margin={{ top: 8, right: 12, bottom: 24, left: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="label" tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--color-text-muted)', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--color-surface)',
                    border: '1px solid var(--color-border)',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11, color: 'var(--color-text-muted)' }} />
                <Bar dataKey="sanctioned" name="Sanctioned" fill={SEMANTIC.neutral} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {strengthGrouped.map((_, i) => (
                    <Cell key={`s-${i}`} fill={SEMANTIC.neutral} />
                  ))}
                </Bar>
                <Bar dataKey="current" name="Current" fill={SEMANTIC.brand} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {strengthGrouped.map((_, i) => (
                    <Cell key={`c-${i}`} fill={SEMANTIC.brand} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartDataTableToggle>
      </ChartCard>

      <ChartCard title="Treemap" subtitle="sized by current strength" className="lg:col-span-2">
        <Treemap data={treemapData} />
      </ChartCard>

      </>)}
      {view === 'research' && (<>
      <ChartCard title="Active projects per division" className="lg:col-span-2">
        <ChartDataTableToggle
          title="Active Projects Table"
          columns={[
            { key: 'label', label: 'Division' },
            { key: 'value', label: 'Active Projects', align: 'right' },
          ]}
          rows={projectsByDivision}
        >
          <CategoryBar data={projectsByDivision} />
        </ChartDataTableToggle>
      </ChartCard>

      <ChartCard title="Publications per scientist" subtitle="output density" className="lg:col-span-2">
        <CategoryBar data={outputDensity} />
      </ChartCard>

      <ChartCard title="Research-area coverage" subtitle="division × area" className="lg:col-span-2" bodyClassName="min-h-0">
        <Heatmap
          data={researchAreaHeatmap.cells}
          rows={researchAreaHeatmap.rows}
          cols={researchAreaHeatmap.cols}
          formatValue={(v) => (v > 0 ? '●' : '')}
        />
      </ChartCard>
      </>)}
    </div>
  );
}
