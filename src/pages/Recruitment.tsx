import { lazy, Suspense, useMemo, useState } from 'react';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { Card, Badge } from '../components/ui/Cards';
import { EmptyState } from '../components/ui/EmptyState';
import { InsightsStrip } from '../components/viz/InsightsStrip';
import { KpiTile } from '../components/viz/KpiTile';
import { MiniBar } from '../components/viz/MiniBar';
import { FilterChip } from '../components/viz/FilterChip';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/Tabs';
import { useChartFilter } from '../utils/useChartFilter';
import { applyChartFilter } from '../utils/applyChartFilter';
import { useUrlTab } from '../utils/useUrlTab';
import { VACANCY_DIMS } from '../lib/analytics/chartDims';
import { NewVacancyModal } from '../components/NewVacancyModal';
import { RecruitmentCaseFile } from '../components/RecruitmentCaseFile';

const RecruitmentAnalytics = lazy(() => import('./RecruitmentAnalytics'));

const TABS = ['table', 'analytics'] as const;

const RECRUITMENT_DIM_LABELS: Record<string, string> = {
  status: 'Status',
  vacancy: 'Vacancy',
  division: 'Division',
};
import {
  UserPlus,
  Search,
  ChevronRight,
  ClipboardList,
  Users2,
  FileText,
  CheckCircle2,
  Megaphone,
  BarChart3,
} from 'lucide-react';
import { Pager, usePager } from '../components/ui/Pager';
import type { VacancyApplication } from '../types';

const STATUS_TO_VARIANT: Record<VacancyApplication['status'], 'info' | 'warning' | 'success' | 'danger' | 'neutral'> = {
  Received:    'info',
  Shortlisted: 'warning',
  Interviewed: 'warning',
  Selected:    'success',
  Rejected:    'danger',
};

export default function Recruitment() {
  const { vacancyAdvertisements, vacancyApplications, isLoading, error } = useData();
  const { hasPermission } = useAuth();
  // Same roles as the vacancy_advertisements insert policy.
  const canManage = hasPermission(['HRAdmin', 'MasterAdmin']);
  const [newOpen, setNewOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [caseFileId, setCaseFileId] = useState<string | null>(null);
  const { filter, clearFilter } = useChartFilter();
  const [tab, setTab] = useUrlTab(TABS);

  // Per-vacancy applicant count and shortlisted/interviewed split.
  const stats = useMemo(() => {
    const byVacancy = new Map<string, VacancyApplication[]>();
    for (const p of vacancyApplications) {
      const list = byVacancy.get(p.vacancyId) ?? [];
      list.push(p);
      byVacancy.set(p.vacancyId, list);
    }
    return byVacancy;
  }, [vacancyApplications]);

  // Published adverts are live too: the schema's statuses are Draft|Open|Published|Closed|Cancelled.
  const openVacancies = useMemo(
    () => vacancyAdvertisements.filter(v => v.status === 'Open' || v.status === 'Published'),
    [vacancyAdvertisements],
  );
  const activeApplicants = useMemo(() => {
    const open = new Set(openVacancies.map(v => v.id));
    return vacancyApplications.filter(p => p.status !== 'Rejected' && open.has(p.vacancyId));
  }, [vacancyApplications, openVacancies]);

  const chartFiltered = useMemo(
    () => applyChartFilter(vacancyAdvertisements, filter, VACANCY_DIMS),
    [vacancyAdvertisements, filter],
  );
  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase();
    return chartFiltered.filter(v =>
      !q ||
      v.title.toLowerCase().includes(q) ||
      v.advtNo.toLowerCase().includes(q) ||
      v.designation.toLowerCase().includes(q) ||
      v.division.toLowerCase().includes(q));
  }, [chartFiltered, searchTerm]);

  const { rows: vacancies, pager } = usePager(filtered, 6, `${searchTerm}|${JSON.stringify(filter)}`);

  // Onboarding pipeline = recently Selected applicants.
  const selected = useMemo(() => vacancyApplications.filter(p => p.status === 'Selected'), [vacancyApplications]);
  const [showAll, setShowAll] = useState(false);
  const pipeline = showAll ? selected : selected.slice(0, 5);
  const selectedCount = selected.length;
  const funnelPreview = useMemo(() => {
    const order: VacancyApplication['status'][] = ['Received', 'Shortlisted', 'Interviewed', 'Selected', 'Rejected'];
    return order.map(s => ({
      label: s,
      value: vacancyApplications.filter(p => p.status === s).length,
    }));
  }, [vacancyApplications]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-[500] text-text font-serif">Recruitment Portal</h1>
          <p className="text-text-muted mt-1">Manage institutional vacancies and talent acquisition</p>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setNewOpen(true)} className="bg-terracotta text-ivory px-4 py-2 rounded-lg text-sm font-medium hover:bg-terracotta-hover transition-colors flex items-center gap-2">
              <UserPlus size={16} />
              New Vacancy
            </button>
          </div>
        )}
      </div>

      {newOpen && <NewVacancyModal onClose={() => setNewOpen(false)} onCreated={(id) => { setNewOpen(false); setCaseFileId(id); }} />}

      {!isLoading && error && vacancyAdvertisements.length === 0 ? (
        <EmptyState
          variant="error"
          title="Couldn't load vacancy advertisements"
          description={error}
        />
      ) : !isLoading && vacancyAdvertisements.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No active vacancies"
          description={canManage ? 'Press New Vacancy to start recruiting.' : 'There are no open positions at this time.'}
        />
      ) : (
      <>
      <InsightsStrip cols={4}>
        <KpiTile
          label="Open Positions"
          value={openVacancies.length}
          sublabel="actively recruiting"
          icon={<Users2 size={16} />}
          accent="brand"
        />
        <KpiTile
          label="Total Applicants"
          value={vacancyApplications.length}
          sublabel="across all vacancies"
          icon={<ClipboardList size={16} />}
          accent="neutral"
        >
          <MiniBar data={funnelPreview} height={28} />
        </KpiTile>
        <KpiTile
          label="Active Applicants"
          value={activeApplicants.length}
          sublabel="not rejected"
          icon={<FileText size={16} />}
          accent="warning"
        />
        <KpiTile
          label="Selected"
          value={selectedCount}
          sublabel="ready to onboard"
          icon={<CheckCircle2 size={16} />}
          accent="positive"
        />
      </InsightsStrip>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="table">Vacancies</TabsTrigger>
          <TabsTrigger value="analytics">
            <BarChart3 size={12} className="inline mr-1" />
            Analytics
          </TabsTrigger>
        </TabsList>

        <TabsContent value="table" className="mt-4 space-y-3">
          <FilterChip filter={filter} onClear={clearFilter} labelMap={RECRUITMENT_DIM_LABELS} />
          {caseFileId && <RecruitmentCaseFile advtId={caseFileId} onClose={() => setCaseFileId(null)} />}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-0 overflow-hidden">
          <div className="p-4 border-b border-border flex justify-between items-center bg-surface-hover">
            <h3 className="font-bold text-text">Vacancies</h3>
            <div className="flex gap-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-3.5 h-3.5" />
                <input aria-label="Search vacancies"
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search..."
                  className="pl-8 pr-3 py-1.5 bg-surface border border-border rounded-md text-xs outline-none focus:ring-1 focus:ring-focus-blue"
                />
              </div>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-text-muted">No vacancies match the current filter.</div>
          ) : (
            <div className="divide-y divide-border">
              {vacancies.map(v => {
                const applicants = stats.get(v.id) ?? [];
                return (
                  <button
                    type="button"
                    key={v.id}
                    onClick={() => setCaseFileId(v.id)}
                    aria-label={`Open case file for ${v.title}`}
                    className="w-full text-left p-4 hover:bg-surface-hover transition-colors flex items-center justify-between group cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-text truncate" title={v.title}>{v.title}</div>
                      <div className="text-xs text-text-muted mt-0.5 flex items-center gap-2 flex-wrap">
                        <span className="text-terracotta font-mono">{v.advtNo}</span>
                        <span>•</span>
                        <span>{v.designation}</span>
                        <span>•</span>
                        <span>{v.division}</span>
                        <span>•</span>
                        <span>{v.numberOfPositions} position{v.numberOfPositions === 1 ? '' : 's'}</span>
                      </div>
                      <div className="text-[10px] text-text-muted mt-1">
                        Deadline: {v.applicationDeadline}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <Badge
                        variant={v.status === 'Open' ? 'success' : v.status === 'Closed' ? 'neutral' : 'warning'}
                      >
                        {v.status}
                      </Badge>
                      <div className="text-right hidden sm:block">
                        <div className="text-sm font-bold text-text">{applicants.length}</div>
                        <div className="text-[10px] text-text-muted uppercase">Applicants</div>
                      </div>
                      <ChevronRight
                        size={16}
                        className="text-text-muted group-hover:text-terracotta transition-colors translate-x-0 group-hover:translate-x-1"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          <Pager pager={pager} label="vacancies" className="px-4 py-2 border-t border-border" />
        </Card>

        <Card>
          <h3 className="font-bold text-text mb-4">Onboarding Pipeline</h3>
          {pipeline.length === 0 ? (
            <p className="text-xs text-text-muted">No candidates selected yet.</p>
          ) : (
            <div className="space-y-4">
              {pipeline.map(p => {
                const vacancy = vacancyAdvertisements.find(v => v.id === p.vacancyId);
                return (
                  <div key={p.id} className="flex items-center gap-3 p-3 rounded-xl border border-border bg-surface-hover">
                    <div className="w-10 h-10 rounded-full bg-terracotta/10 flex items-center justify-center font-bold text-terracotta text-xs">
                      {p.candidateName.split(' ').map(n => n[0]).join('').slice(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-text truncate" title={p.candidateName}>{p.candidateName}</p>
                      <p className="text-[10px] text-text-muted uppercase truncate">
                        {vacancy?.designation ?? 'Position'}
                      </p>
                    </div>
                    <div className="ml-auto">
                      <Badge variant={STATUS_TO_VARIANT[p.status]} className="text-[10px]">{p.status}</Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {selectedCount > 5 && (
            <button type="button" onClick={() => setShowAll(!showAll)} className="w-full mt-6 py-2 border border-dashed border-border rounded-lg text-xs font-medium text-text-muted hover:text-terracotta hover:border-terracotta transition-all">
              {showAll ? 'Show first 5' : `Show all ${selectedCount}`}
            </button>
          )}
        </Card>
          </div>
        </TabsContent>

        <TabsContent value="analytics" className="mt-4 space-y-3">
          <FilterChip filter={filter} onClear={clearFilter} labelMap={RECRUITMENT_DIM_LABELS}
            showMatches={{ label: `Show ${chartFiltered.length} matching vacanc${chartFiltered.length === 1 ? 'y' : 'ies'}`, onClick: () => setTab('table') }} />
          <Suspense fallback={<div className="text-sm text-text-muted py-12 text-center">Loading analytics…</div>}>
            <RecruitmentAnalytics />
          </Suspense>
        </TabsContent>
      </Tabs>
      </>
      )}
    </div>
  );
}
