import { useMemo, useState } from 'react';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { allowedStages, drivesByStage, setDriveStage, type DriveStage } from '../lib/recruitment/drives';
import { GroupChips, Pager, usePager } from '../components/ui/Pager';
import { ChartCard } from '../components/viz/ChartCard';
import { CategoryDonut } from '../components/viz/CategoryDonut';
import { CategoryBar } from '../components/viz/CategoryBar';
import { Funnel } from '../components/viz/Funnel';
import { useUrlTab } from '../utils/useUrlTab';
import { useChartFilter } from '../utils/useChartFilter';
import type { VacancyApplication } from '../types';

const FUNNEL_ORDER: VacancyApplication['status'][] = ['Received', 'Shortlisted', 'Interviewed', 'Selected', 'Rejected'];

const CATEGORIES = ['Project', 'Permanent'] as const;
const VIEWS = ['progress', 'applicants'] as const;
const ADMIN_VIEWS = [...VIEWS, 'manage'] as const;

export default function RecruitmentAnalytics() {
  const { vacancyAdvertisements, vacancyApplications, refreshSlice } = useData();
  const { hasPermission } = useAuth();
  const canManageDrives = hasPermission(['HRAdmin', 'SystemAdmin', 'MasterAdmin']);
  const [stageError, setStageError] = useState('');
  const [view, setView] = useUrlTab<typeof ADMIN_VIEWS[number]>(canManageDrives ? ADMIN_VIEWS : VIEWS, 'view');

  const driveFunnels = useMemo(
    () => CATEGORIES.map(category => ({ category, stages: drivesByStage(vacancyAdvertisements, category) })),
    [vacancyAdvertisements],
  );
  const openDrives = useMemo(
    () => vacancyAdvertisements.filter(a => a.driveStage !== 'Closed'),
    [vacancyAdvertisements],
  );
  // Days open since the advertisement was issued. Not per-stage timing — the
  // schema only tracks issue date + current stage, no stage-transition log —
  // but still surfaces which open drives have gone stale.
  const agingDrives = useMemo(() => {
    const now = new Date().getTime();
    return openDrives
      .map(a => ({ ...a, daysOpen: a.createdAt ? Math.floor((now - Date.parse(a.createdAt)) / 86400000) : null }))
      .filter(a => a.daysOpen !== null)
      .sort((a, b) => (b.daysOpen ?? 0) - (a.daysOpen ?? 0));
  }, [openDrives]);
  const aging = usePager(agingDrives, 8);
  // Sorted by kind of staff, so a page never mixes the two headings back and forth.
  const byCategory = useMemo(() => CATEGORIES.flatMap(c => openDrives.filter(a => a.staffCategory === c)), [openDrives]);
  const manage = usePager(byCategory, 8);

  async function onStageChange(id: string, stage: DriveStage) {
    setStageError('');
    const res = await setDriveStage(id, stage);
    if (!res.ok) { setStageError(res.error); return; }
    await refreshSlice('recruitment');
  }
  const { filter, toggleFilter } = useChartFilter();

  const hiringFunnel = useMemo(() => {
    return FUNNEL_ORDER.map((s) => ({
      name: s,
      value: vacancyApplications.filter((p) => p.status === s).length,
    }));
  }, [vacancyApplications]);

  const vacancyStatus = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of vacancyAdvertisements) {
      counts.set(v.status, (counts.get(v.status) ?? 0) + 1);
    }
    return Array.from(counts, ([label, value]) => ({ label, value }));
  }, [vacancyAdvertisements]);

  const applicantsPerVacancy = useMemo(() => {
    return vacancyAdvertisements
      .map((v) => ({
        label: v.advtNo,
        value: vacancyApplications.filter((p) => p.vacancyId === v.id).length,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [vacancyAdvertisements, vacancyApplications]);

  const applicantStatusMix = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of vacancyApplications) {
      counts.set(p.status, (counts.get(p.status) ?? 0) + 1);
    }
    return Array.from(counts, ([label, value]) => ({ label, value }));
  }, [vacancyApplications]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <GroupChips label="View" className="lg:col-span-2" value={view} onChange={setView} chips={[
        { id: 'progress', label: 'Progress' },
        { id: 'applicants', label: 'Applicants' },
        ...(canManageDrives ? [{ id: 'manage', label: 'Change stages', count: byCategory.length }] : []),
      ]} />

      {view === 'progress' && (<>
      <ChartCard title="Drive progress" subtitle="drives per stage" className="lg:col-span-2">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {driveFunnels.map(({ category, stages }) => (
            <table key={category} className="w-full text-sm self-start">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-text-muted">
                  <th className="py-1 pr-2">{category} staff</th>
                  <th className="py-1 text-right">Drives</th>
                </tr>
              </thead>
              <tbody>
                {stages.map(r => (
                  <tr key={r.stage} className="border-t border-border text-text">
                    <td className="py-1.5 pr-2">{r.stage}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
      </ChartCard>

      <ChartCard title="Vacancy pipeline aging" subtitle="open drives, oldest first" className="lg:col-span-2">
        {agingDrives.length === 0 ? (
          <p className="text-sm text-text-muted">No open drives with a recorded issue date.</p>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-text-muted">
                <th className="py-1 pr-2">Vacancy</th>
                <th className="py-1 pr-2">Stage</th>
                <th className="py-1 text-right">Days Open</th>
              </tr>
            </thead>
            <tbody>
              {aging.rows.map(a => (
                <tr key={a.id} className="border-t border-border text-text">
                  <td className="py-1.5 pr-2 truncate max-w-[240px]">{a.title}</td>
                  <td className="py-1.5 pr-2 text-text-muted">{a.driveStage}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                      (a.daysOpen ?? 0) > 60 ? 'bg-badge-danger-bg text-badge-danger-fg' : 'bg-surface-hover text-text-muted'
                    }`}>
                      {a.daysOpen}d
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager pager={aging.pager} label="vacancy pipeline aging" className="pt-2" />
          </div>
        )}
      </ChartCard>
      </>)}

      {view === 'applicants' && (<>
      <ChartCard title="Hiring funnel" subtitle="applicant counts by stage">
        <Funnel data={hiringFunnel} />
      </ChartCard>

      <ChartCard title="Vacancy status">
        <CategoryDonut
          data={vacancyStatus}
          onSelect={(d) => toggleFilter({ dim: 'status', value: d.label })}
          selected={filter?.dim === 'status' ? filter.value : null}
        />
      </ChartCard>

      <ChartCard title="Applicants per vacancy" subtitle="top 10">
        <CategoryBar
          data={applicantsPerVacancy}
          horizontal
          onSelect={(d) => toggleFilter({ dim: 'vacancy', value: d.label })}
          selected={filter?.dim === 'vacancy' ? filter.value : null}
        />
      </ChartCard>

      <ChartCard title="Applicant status mix">
        <CategoryDonut data={applicantStatusMix} />
      </ChartCard>
      </>)}

      {view === 'manage' && (
        <ChartCard title="Manage drive stages" subtitle="admin — advance open drives" className="lg:col-span-2">
          {stageError && <p className="text-sm text-danger mb-2">{stageError}</p>}
          {openDrives.length === 0 ? (
            <p className="text-sm text-text-muted">No open drives.</p>
          ) : (
            CATEGORIES.map(category => {
              const drives = manage.rows.filter(a => a.staffCategory === category);
              return drives.length > 0 && (
                <section key={category} className="mb-4 last:mb-0">
                  <h4 className="text-xs uppercase tracking-wide text-text-muted">{category} staff</h4>
                  <ul className="divide-y divide-border">
                    {drives.map(a => (
                      <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                        <span className="flex-1 min-w-40 text-sm text-text">{a.title}</span>
                        <select
                          aria-label={`Stage of ${a.title}`}
                          value={a.driveStage}
                          onChange={e => void onStageChange(a.id, e.target.value as DriveStage)}
                          className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-text"
                        >
                          {allowedStages(a).map(s => <option key={s}>{s}</option>)}
                        </select>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          )}
          <Pager pager={manage.pager} label="drive stages" className="pt-2" />
        </ChartCard>
      )}
    </div>
  );
}
