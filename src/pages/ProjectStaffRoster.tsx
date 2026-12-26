import { useState, useMemo, useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useData } from '../contexts/DataContext';
import { DataTable } from '../components/ui/DataTable';
import { Card, Badge } from '../components/ui/Cards';
import { EmptyState } from '../components/ui/EmptyState';
import { Button } from '../components/ui/Button';
import { Search, Filter, X } from 'lucide-react';
import type { ProjectStaff } from '../types';
import { ProjectStaffAnalytics, type Facet } from './ProjectStaffAnalytics';
import { useUrlTab } from '../utils/useUrlTab';
import { useAuth } from '../contexts/AuthContext';
import { ProjectEngagementsPanel } from '../components/ProjectEngagementsPanel';
import { historyLine, loadProjectHistory, type EarlierPerson } from '../lib/people/api';
import { EarlierStaffPanel, ExitModal } from '../components/EarlierStaffPanel';
import { supabase } from '../utils/supabaseClient';
import { mapProjectStaffRow } from '../utils/dataMapper';
import { fetchServerPage, toPrefixTsQuery } from '../lib/data/serverPage';
import { friendlyError } from '../lib/errors';

const ROSTER_TABS = ['list', 'analytics', 'engagements', 'earlier'] as const;
const ROSTER_PAGE_SIZE = 12;

const FACET_FIELD: Record<Facet['dim'], keyof ProjectStaff> = {
  project: 'ProjectNo',
  pi: 'PIName',
  designation: 'Designation',
  cycle: 'RecruitmentCycle',
};
const FACET_LABEL: Record<Facet['dim'], string> = {
  project: 'Project',
  pi: 'PI',
  designation: 'Designation',
  cycle: 'Cycle',
};

export default function ProjectStaffRoster() {
  const { divisions, refreshSlice } = useData();
  const { hasPermission } = useAuth();
  const keeps = hasPermission(['PME', 'HRAdmin', 'MasterAdmin']);
  const [activeTab, setActiveTab] = useUrlTab(ROSTER_TABS);
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<ProjectStaff[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [history, setHistory] = useState<Map<string, EarlierPerson[]>>(new Map());
  const [leaving, setLeaving] = useState<ProjectStaff | null>(null);
  const selectedDivision = searchParams.get('division') || 'ALL';
  const rawPreset = searchParams.get('preset');
  const preset: 'all' | 'assigned' | 'missing_doj' =
    rawPreset === 'assigned' || rawPreset === 'missing_doj' ? rawPreset : 'all';

  const setSelectedDivision = useCallback((division: string) => {
    setPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (!division || division === 'ALL') next.delete('division');
      else next.set('division', division);
      return next;
    });
  }, [setSearchParams]);

  const setPreset = useCallback((nextPreset: 'all' | 'assigned' | 'missing_doj') => {
    setPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextPreset === 'all') next.delete('preset');
      else next.set('preset', nextPreset);
      return next;
    });
  }, [setSearchParams]);

  const [facet, setFacet] = useState<Facet | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    if (activeTab !== 'list' || !supabase) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    let query = supabase
      .from('project_staff')
      .select('*', { count: 'exact' })
      .is('archived_on', null)
      .order('ProjectNo', { ascending: true })
      .order('StaffName', { ascending: true })
      .order('id', { ascending: true });
    if (selectedDivision !== 'ALL') {
      query = query.eq('DivisionCode', selectedDivision);
    }
    if (preset === 'assigned') {
      query = query.not('ProjectNo', 'is', null).neq('ProjectNo', '');
    } else if (preset === 'missing_doj') {
      query = query.or('DateOfJoining.is.null,DateOfJoining.eq.');
    }
    if (facet) {
      query = query.eq(FACET_FIELD[facet.dim], facet.value);
    }
    const tsQuery = toPrefixTsQuery(debouncedSearch);
    if (tsQuery) {
      query = query.textSearch('search_tsv', tsQuery, { config: 'simple' });
    }
    void fetchServerPage<Record<string, unknown>>(query, { page, pageSize: ROSTER_PAGE_SIZE }).then((res) => {
      if (cancelled) return;
      if (res.error) {
        setLoadError(friendlyError(res.error));
        setRows([]);
        setTotalCount(0);
      } else {
        setRows(res.rows.map(mapProjectStaffRow));
        setTotalCount(res.totalCount);
      }
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [activeTab, page, selectedDivision, preset, facet, debouncedSearch, reloadTick]);

  const filtered = useMemo(() => rows, [rows]);

  // Earlier projects of the people on this page.
  useEffect(() => {
    let live = true;
    loadProjectHistory(rows.flatMap((r) => (r.personId ? [r.personId] : [])))
      .then((h) => { if (live) setHistory(h); }, (e) => { if (live) setLoadError(friendlyError(e)); });
    return () => { live = false; };
  }, [rows]);

  const columns = [
    {
      header: 'Name & Designation',
      cell: (m: ProjectStaff) => (
        <div>
          <div className="font-semibold text-text">{m.StaffName}</div>
          <div className="text-xs text-text-muted mt-0.5">{m.Designation || '—'}</div>
          {history.get(m.personId ?? '')?.map((e) => (
            <div key={e.id} className="text-xs text-text-muted mt-0.5">Earlier: {historyLine(e, m.DateOfJoining)}</div>
          ))}
        </div>
      ),
    },
    {
      header: 'Project',
      accessorKey: 'ProjectNo' as const,
      cell: (m: ProjectStaff) => <span className="font-mono text-xs text-text-muted">{m.ProjectNo || '—'}</span>,
    },
    {
      header: 'Principal Investigator',
      accessorKey: 'PIName' as const,
      cell: (m: ProjectStaff) => <span className="text-sm text-text">{m.PIName || '—'}</span>,
    },
    {
      header: 'Division',
      accessorKey: 'DivisionCode' as const,
      cell: (m: ProjectStaff) => {
        const div = divisions.find((d) => d.divCode === m.DivisionCode);
        return <Badge variant="info">{div ? div.divCode : m.DivisionCode || '—'}</Badge>;
      },
    },
    {
      header: 'Joining',
      accessorKey: 'DateOfJoining' as const,
      cell: (m: ProjectStaff) => <span className="text-sm text-text-muted">{m.DateOfJoining || '—'}</span>,
    },
    ...(keeps ? [{
      header: 'Action',
      cell: (m: ProjectStaff) => (
        <Button variant="ghost" size="sm" aria-label={`Mark ${m.StaffName} as left`} onClick={() => setLeaving(m)}>Mark as left</Button>
      ),
    }] : []),
  ];

  const tabBtn = (tab: typeof ROSTER_TABS[number], label: string) => (
    <button
      onClick={() => setActiveTab(tab)}
      className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
        activeTab === tab ? 'bg-terracotta text-ivory' : 'text-text-muted hover:text-text'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-[500] text-text font-serif">Project Staff</h1>
          <p className="text-text-muted mt-1">Project-funded personnel, separate from permanent staff</p>
        </div>
        <div className="flex flex-wrap gap-1 bg-surface border border-border rounded-lg p-1">
          {tabBtn('list', 'List')}
          {tabBtn('analytics', 'Analytics')}
          {keeps && tabBtn('engagements', 'Engagements')}
          {keeps && tabBtn('earlier', 'Earlier staff')}
        </div>
      </div>

      {activeTab === 'engagements' && keeps ? (
        <ProjectEngagementsPanel />
      ) : activeTab === 'earlier' && keeps ? (
        <EarlierStaffPanel table="project_staff" />
      ) : activeTab === 'analytics' ? (
        <ProjectStaffAnalytics
          onFacet={(f) => {
            setFacet(f);
            setActiveTab('list');
          }}
          onDivision={(code) => {
            setSelectedDivision(code);
            setActiveTab('list');
          }}
        />
      ) : (
        <>
          <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
              <input aria-label="Search name, project, PI"
                type="text"
                placeholder="Search name, project, PI..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 pr-4 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm w-full sm:w-64"
              />
            </div>
            <div className="relative">
              <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
              <select aria-label="Filter by division"
                value={selectedDivision}
                onChange={(e) => setSelectedDivision(e.target.value)}
                className="w-full sm:w-auto sm:max-w-xs max-w-full pl-9 pr-8 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm appearance-none cursor-pointer"
              >
                <option value="ALL">All Divisions</option>
                {divisions.map((d) => (
                  <option key={d.divCode} value={d.divCode}>
                    {d.divCode} - {d.divName}
                  </option>
                ))}
              </select>
            </div>
            {facet && (
              <button
                onClick={() => setFacet(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-terracotta/10 text-terracotta rounded-lg text-xs font-medium"
              >
                {FACET_LABEL[facet.dim]}: {facet.value}
                <X size={12} />
              </button>
            )}
          </div>

          <Card className="p-0 overflow-hidden">
            {!loading && loadError && rows.length === 0 ? (
              <div className="space-y-3 p-6">
                <EmptyState
                  variant="error"
                  title="Couldn't load project staff records"
                  description={loadError}
                />
                <div className="flex justify-center">
                  <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
                    Retry
                  </Button>
                </div>
              </div>
            ) : (
              <DataTable
                data={filtered}
                columns={columns}
                keyExtractor={(item) => item.id}
                itemsPerPage={ROSTER_PAGE_SIZE}
                serverPagination={supabase ? {
                  totalCount,
                  page,
                  pageSize: ROSTER_PAGE_SIZE,
                  onPageChange: setPage,
                } : undefined}
                filterPresets={[
                  { id: 'all', label: 'All Staff', active: preset === 'all', onClick: () => setPreset('all') },
                  { id: 'assigned', label: 'Active Project', active: preset === 'assigned', onClick: () => setPreset('assigned') },
                  { id: 'missing_doj', label: 'Missing Joining Date', active: preset === 'missing_doj', onClick: () => setPreset('missing_doj') },
                ]}
                className="border-0 shadow-none bg-transparent"
              />
            )}
          </Card>
        </>
      )}
      {leaving && (
        <ExitModal table="project_staff" person={{ id: leaving.id, name: leaving.StaffName }}
          onClose={() => setLeaving(null)}
          onSaved={() => { setLeaving(null); setReloadTick((t) => t + 1); void refreshSlice('projects'); }} />
      )}
    </div>
  );
}
