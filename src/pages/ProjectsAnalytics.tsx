import { useMemo } from 'react';
import { useData } from '../contexts/DataContext';
import { GroupChips, Pager, usePager } from '../components/ui/Pager';
import { ChartCard } from '../components/viz/ChartCard';
import { CategoryDonut } from '../components/viz/CategoryDonut';
import { CategoryBar } from '../components/viz/CategoryBar';
import { Treemap } from '../components/viz/Treemap';
import { Heatmap } from '../components/viz/Heatmap';
import { Histogram } from '../components/viz/Histogram';
import { HeatmapCalendar } from '../components/viz/HeatmapCalendar';
import { useUrlTab } from '../utils/useUrlTab';
import { useChartFilter } from '../utils/useChartFilter';
import { parseCost } from '../utils/parseCost';
import { budgetWatch, type BudgetFlag } from '../lib/projects/budgetWatch';
import { Badge } from '../components/ui/Cards';
import { matchesProjectFilter } from '../lib/projects/projectFilter';
import { isActiveProject, projectStatusLabel } from '../lib/projects/stage';
import { themeLabel } from '../lib/expertise/api';
import type { ProjectInfo } from '../types';

const FLAG_LABEL: Record<BudgetFlag, string> = {
  overrun: 'Overrun', exhaustion: 'Near exhaustion', ahead: 'Ahead of burn', behind: 'Behind burn',
};

const FLAG_VARIANT: Record<BudgetFlag, 'danger' | 'warning' | 'info'> = {
  overrun: 'danger', exhaustion: 'danger', ahead: 'warning', behind: 'info',
};

const VIEW_IDS = ['mix', 'budget', 'theme'] as const;

export default function ProjectsAnalytics() {
  const [view, setView] = useUrlTab(VIEW_IDS, 'view');
  const { projects } = useData();
  const { filter, toggleFilter } = useChartFilter();

  // Cross-filter: the active selection narrows every *other* widget; a widget
  // on the filtered dimension keeps its full categories so it stays selectable.
  const filteredProjects = useMemo(
    () => (filter ? projects.filter((p) => matchesProjectFilter(p, filter)) : projects),
    [projects, filter],
  );

  const fundMix = useMemo(() => {
    const src = filter && filter.dim === 'fundType' ? projects : filteredProjects;
    const counts = new Map<string, number>();
    for (const p of src) {
      const k = p.FundType || 'Unspecified';
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return Array.from(counts, ([label, value]) => ({ label, value }));
  }, [projects, filteredProjects, filter]);

  const statusMix = useMemo(() => {
    const src = filter && filter.dim === 'status' ? projects : filteredProjects;
    const counts = new Map<string, number>();
    for (const p of src) {
      const label = projectStatusLabel(p) || 'Unspecified';
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return Array.from(counts, ([label, value]) => ({ label, value }));
  }, [projects, filteredProjects, filter]);

  const sponsorerTreemap = useMemo(() => {
    const totals = new Map<string, number>();
    for (const p of (filter && filter.dim === 'sponsorer' ? projects : filteredProjects)) {
      const k = p.SponsorerName || 'Unspecified';
      totals.set(k, (totals.get(k) ?? 0) + parseCost(p.SanctionedCost));
    }
    return Array.from(totals, ([name, size]) => ({ name, size }))
      .filter((d) => d.size > 0)
      .sort((a, b) => b.size - a.size)
      .slice(0, 15);
  }, [projects, filteredProjects, filter]);

  const piWorkload = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of (filter && filter.dim === 'pi' ? projects : filteredProjects)) {
      const k = p.PrincipalInvestigator || 'Unassigned';
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return Array.from(counts, ([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [projects, filteredProjects, filter]);

  const divFundHeatmap = useMemo(() => {
    const src = filter && filter.dim === 'division' ? projects : filteredProjects;
    const divSet = new Set<string>();
    const fundSet = new Set<string>();
    const counts = new Map<string, number>();
    for (const p of src) {
      const f = p.FundType || 'Unspecified';
      fundSet.add(f);
      if (!p.DivisionCode) continue;
      divSet.add(p.DivisionCode);
      const key = `${p.DivisionCode}\0${f}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const divs = Array.from(divSet).sort();
    const funds = Array.from(fundSet).sort();
    const cells = [];
    for (const d of divs) {
      for (const f of funds) {
        cells.push({
          row: d,
          col: f,
          value: counts.get(`${d}\0${f}`) ?? 0,
        });
      }
    }
    return { cells, divs, funds };
  }, [projects, filteredProjects, filter]);

  const themeTrl = useMemo(() => {
    const src = filteredProjects.filter(p => p.themeCode && isActiveProject(p));
    const themes = Array.from(new Set(src.map(p => themeLabel(p.themeCode ?? null)))).sort();
    const trls = ['Not set', ...Array.from({ length: 9 }, (_, i) => `TRL ${i + 1}`)];
    const trlOf = (p: ProjectInfo) => (p.trlReached ? `TRL ${p.trlReached}` : 'Not set');
    const cells = themes.flatMap(t => trls.map(c => ({
      row: t, col: c, value: src.filter(p => themeLabel(p.themeCode ?? null) === t && trlOf(p) === c).length,
    })));
    return { cells: themes.length ? cells : [], themes, trls };
  }, [filteredProjects]);

  const costs = useMemo(() => filteredProjects.map((p) => parseCost(p.SanctionedCost)).filter((v) => v > 0), [filteredProjects]);

  const calendarData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of filteredProjects) {
      const day = (p.StartDate || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    return Array.from(counts, ([day, value]) => ({ day, value }));
  }, [filteredProjects]);

  const calendarRange = useMemo(() => {
    if (calendarData.length === 0) {
      const now = new Date();
      return { from: `${now.getFullYear()}-01-01`, to: `${now.getFullYear()}-12-31` };
    }
    const sorted = [...calendarData].sort((a, b) => a.day.localeCompare(b.day));
    return { from: sorted[0].day.slice(0, 4) + '-01-01', to: sorted[sorted.length - 1].day.slice(0, 4) + '-12-31' };
  }, [calendarData]);

  const watch = useMemo(() => budgetWatch(filteredProjects), [filteredProjects]);
  const { rows: watchRows, pager } = usePager(watch, 8, JSON.stringify(filter));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <GroupChips label="View" className="lg:col-span-2" value={view} onChange={setView} chips={[
        { id: 'mix', label: 'Overview' },
        { id: 'budget', label: 'Budget', count: watch.length },
        { id: 'theme', label: 'Themes and divisions' },
      ]} />

      {view === 'budget' && watch.length > 0 && (
        <ChartCard
          title="Budget watch"
          subtitle="review triggers — spend vs linear burn; R&D spend is stepwise, verify before acting"
          className="lg:col-span-2"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-text-muted">
                <tr>
                  <th className="p-2 font-medium">Project</th>
                  <th className="p-2 font-medium">PI</th>
                  <th className="p-2 font-medium">Flag</th>
                  <th className="p-2 font-medium">Spent</th>
                  <th className="p-2 font-medium">Time elapsed</th>
                  <th className="p-2 font-medium">Variance</th>
                </tr>
              </thead>
              <tbody>
                {watchRows.map((w) => (
                  <tr key={w.project.ProjectID} className="border-t border-border">
                    <td className="p-2 text-text">{w.project.ProjectNo || w.project.ProjectName}</td>
                    <td className="p-2 text-text-muted">{w.project.PrincipalInvestigator || '—'}</td>
                    <td className="p-2"><Badge variant={FLAG_VARIANT[w.flag]}>{FLAG_LABEL[w.flag]}</Badge></td>
                    <td className="p-2 text-text-muted">{w.utilizationPct.toFixed(0)}%</td>
                    <td className="p-2 text-text-muted">{w.elapsedPct != null ? `${w.elapsedPct.toFixed(0)}%` : '—'}</td>
                    <td className="p-2 text-text-muted">
                      {w.variancePp != null ? `${w.variancePp > 0 ? '+' : ''}${w.variancePp.toFixed(0)}pp` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager pager={pager} label="budget watch" className="pt-2" />
        </ChartCard>
      )}

      {view === 'mix' && (<>
      <ChartCard title="Fund type">
        <CategoryDonut
          data={fundMix}
          onSelect={(d) => toggleFilter({ dim: 'fundType', value: d.label })}
          selected={filter?.dim === 'fundType' ? filter.value : null}
        />
      </ChartCard>

      <ChartCard title="Project status">
        <CategoryDonut
          data={statusMix}
          onSelect={(d) => toggleFilter({ dim: 'status', value: d.label })}
          selected={filter?.dim === 'status' ? filter.value : null}
        />
      </ChartCard>

      <ChartCard title="PI workload" subtitle="top 10 by project count">
        <CategoryBar
          data={piWorkload}
          horizontal
          onSelect={(d) => toggleFilter({ dim: 'pi', value: d.label })}
          selected={filter?.dim === 'pi' ? filter.value : null}
        />
      </ChartCard>

      <ChartCard title="Sanctioned cost distribution">
        <Histogram values={costs} xLabel="₹L" yLabel="projects" />
      </ChartCard>
      </>)}

      {view === 'budget' && (
      <ChartCard title="Top sponsorers" subtitle="treemap sized by sanctioned cost (₹L)" className="lg:col-span-2">
        <Treemap
          data={sponsorerTreemap}
          onClick={(d) => toggleFilter({ dim: 'sponsorer', value: d.name })}
        />
      </ChartCard>
      )}

      {view === 'theme' && (<>
      <ChartCard title="Theme × TRL reached" subtitle="active projects; set on each project by PME or the PI" className="lg:col-span-2" bodyClassName="min-h-0">
        {themeTrl.cells.length
          ? <Heatmap data={themeTrl.cells} rows={themeTrl.themes} cols={themeTrl.trls} />
          : <p className="text-sm text-text-muted py-6 text-center">No project has a theme yet.</p>}
      </ChartCard>

      <ChartCard title="Division × Fund Type" className="lg:col-span-2" bodyClassName="min-h-0">
        <Heatmap
          data={divFundHeatmap.cells}
          rows={divFundHeatmap.divs}
          cols={divFundHeatmap.funds}
          onCellClick={(c) => toggleFilter({ dim: 'division', value: c.row })}
        />
      </ChartCard>

      <ChartCard title="Project starts" subtitle="calendar heatmap of StartDate" className="lg:col-span-2">
        <HeatmapCalendar data={calendarData} from={calendarRange.from} to={calendarRange.to} height={220} />
      </ChartCard>
      </>)}
    </div>
  );
}
