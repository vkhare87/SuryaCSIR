import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from '../contexts/DataContext';
import { Card, Badge } from '../components/ui/Cards';
import { Button } from '../components/ui/Button';
import { DataTable, type Column } from '../components/ui/DataTable';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/Tabs';
import { InsightsStrip } from '../components/viz/InsightsStrip';
import { KpiTile } from '../components/viz/KpiTile';
import { ProgressRing } from '../components/viz/ProgressRing';
import { MiniBar } from '../components/viz/MiniBar';
import {
  Crown, Users, Lightbulb, Briefcase, Settings2, BookOpen, AlertTriangle,
  ExternalLink, Building2, HardHat, GraduationCap, UserCog, Plus, Edit, BarChart3, LayoutGrid, FileDown,
} from 'lucide-react';

const DivisionsAnalytics = lazy(() => import('./DivisionsAnalytics'));
import clsx from 'clsx';
import { EmptyState } from '../components/ui/EmptyState';
import { useCanEdit } from '../lib/permissions/canEdit';
const DivisionFormModal = lazy(() => import('../components/DivisionFormModal').then((m) => ({ default: m.DivisionFormModal })));
import { splitAreas } from '../lib/divisions/areas';
import { buildDossier } from '../lib/divisions/dossier';
import { hasLeft, sortByUnit } from '../lib/people/contractStaff';
import { manpowerByDivision, scholarLeft } from '../lib/divisions/manpower';
import { formatDate, parseDate } from '../utils/dateUtils';
import { useAuth } from '../contexts/AuthContext';
import { useFeatureControls } from '../contexts/FeatureControlContext';
import { equipmentStatusClass } from '../utils/equipmentStatus';
import { ENTITY_META } from '../lib/entities';
import type { ContractStaff, DivisionInfo, Equipment, PhDStudent, ProjectInfo, ProjectStaff, StaffMember } from '../types';
import { useUrlTab } from '../utils/useUrlTab';
import { isActiveProject, projectStatusLabel } from '../lib/projects/stage';
import { useDivisionStrength } from '../lib/people/useDivisionStrength';

const DIVISION_TABS = ['detail', 'analytics'] as const;
const SECTIONS = ['people', 'project', 'phd', 'contract', 'projects', 'equipment', 'publications', 'ip'] as const;
type Section = (typeof SECTIONS)[number];
/** Lists that have their own page: a person who may not open the page does not see the list here. */
interface Tile { id: Section; label: string; count: number; note: string; icon: typeof Users }
const LIST_PAGE: Partial<Record<Section, string>> = { project: '/staff/project', phd: '/phd', contract: '/staff/contract' };

export default function Divisions() {
  const {
    divisions, staff, projects, equipment, scientificOutputs, ipIntelligence,
    mous, techTransfers, phDStudents, projectStaff, contractStaff, isLoading, error,
  } = useData();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedDivCode = searchParams.get('div');
  const { canAccess } = useFeatureControls();
  const { hasPermission } = useAuth();
  const sees = (x: Section) => !LIST_PAGE[x] || canAccess(LIST_PAGE[x]);
  const section = SECTIONS.find(x => x === searchParams.get('show') && sees(x)) ?? 'people';
  const setParam = useCallback((key: 'div' | 'show', value: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set(key, value);
      return next;
    });
  }, [setSearchParams]);
  const canEdit = useCanEdit('hr');
  const [editTarget, setEditTarget] = useState<DivisionInfo | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [view, setView] = useUrlTab(DIVISION_TABS);

  const selectedDiv = divisions.find(d => d.divCode === selectedDivCode) || divisions[0];

  function exportDossier() {
    if (!selectedDiv) return;
    const md = buildDossier(selectedDiv, {
      staff, projects, scientificOutputs, ipIntelligence, mous, techTransfers, phDStudents,
    });
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `dossier_${selectedDiv.divCode}_${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const divStaff = useMemo(() => {
    if (!selectedDiv) return [];
    // The head comes first.
    return staff.filter(s => s.Division === selectedDiv.divCode)
      .sort((a, b) => Number(b.ID === selectedDiv.divHoDID) - Number(a.ID === selectedDiv.divHoDID));
  }, [selectedDiv, staff]);

  const divContract = useMemo(() => sortByUnit(contractStaff.filter(c => c.Division === selectedDiv?.divCode && !hasLeft(c))),
    [selectedDiv, contractStaff]);
  const divProjectStaff = useMemo(() => projectStaff.filter(p => p.DivisionCode === selectedDiv?.divCode)
    .sort((a, b) => a.StaffName.localeCompare(b.StaffName)), [selectedDiv, projectStaff]);
  const divScholars = useMemo(() => phDStudents.filter(p => p.DivisionCode === selectedDiv?.divCode && !scholarLeft(p))
    .sort((a, b) => a.StudentName.localeCompare(b.StudentName)), [selectedDiv, phDStudents]);

  const hod = useMemo(() => {
    if (!selectedDiv) return null;
    return staff.find(s => s.ID === selectedDiv.divHoDID);
  }, [selectedDiv, staff]);

  const researchAreas = useMemo(() => splitAreas(selectedDiv?.divResearchAreas), [selectedDiv]);

  // ── New relationship data ──
  const divProjects = useMemo(() => {
    if (!selectedDiv) return [];
    return projects.filter(p => p.DivisionCode === selectedDiv.divCode)
      .sort((a, b) => Number(isActiveProject(b)) - Number(isActiveProject(a)));
  }, [projects, selectedDiv]);

  const divEquipment = useMemo(() => {
    if (!selectedDiv) return [];
    return equipment.filter(e => e.Division === selectedDiv.divCode);
  }, [equipment, selectedDiv]);

  const divPublications = useMemo(() => {
    if (!selectedDiv) return [];
    return scientificOutputs.filter(p => p.divisionCode === selectedDiv.divCode);
  }, [scientificOutputs, selectedDiv]);

  const divIP = useMemo(() => {
    if (!selectedDiv) return [];
    return ipIntelligence.filter(ip => ip.divisionCode === selectedDiv.divCode);
  }, [ipIntelligence, selectedDiv]);

  // Strength from the post register (20261113000001), not the divisions integers.
  const { byDivision: strength, totals: strengthTotals } = useDivisionStrength();
  const posts = selectedDiv ? strength.get(selectedDiv.divCode) : undefined;
  const manpower = useMemo(() => manpowerByDivision({ staff, projectStaff, phDStudents, contractStaff }),
    [staff, projectStaff, phDStudents, contractStaff]);
  const headcount = (code: string) => manpower.get(code)?.total ?? 0;

  // Institute-wide aggregates for the InsightsStrip
  const instituteTotals = useMemo(() => {
    const totalProjects = projects.length;
    const activeProjects = projects.filter(isActiveProject).length;
    return { sanctioned: strengthTotals.sanctioned, current: strengthTotals.filled, gap: strengthTotals.vacant, totalProjects, activeProjects };
  }, [strengthTotals, projects]);

  const divisionStrengthBars = useMemo(
    () =>
      divisions
        .map(d => ({ label: d.divCode, value: strength.get(d.divCode)?.filled ?? 0 }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 8),
    [divisions, strength],
  );

  // Derived counts
  const scientistsCount = divStaff.filter(
    s => s.Group?.toLowerCase().includes('iv') || s.Designation?.toLowerCase().includes('scientist')
  ).length;
  const technicalCount = divStaff.filter(
    s => s.Group?.toLowerCase().includes('iii') || s.Group?.toLowerCase().includes('ii') ||
      s.Designation?.toLowerCase().includes('technical')
  ).length;

  const staffColumns: Column<StaffMember>[] = [
    {
      header: 'Name',
      value: s => s.Name,
      cell: s => (
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-terracotta/10 text-terracotta flex items-center justify-center font-bold text-sm shrink-0">
            {s.ID === selectedDiv?.divHoDID ? <Crown size={16} className="text-turmeric" /> : s.Name?.charAt(0)}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-text whitespace-normal">{s.Name}</span>
              {s.ID === selectedDiv?.divHoDID && <Badge variant="warning">Head</Badge>}
            </div>
            <div className="text-xs text-text-muted mt-0.5">{s.Designation}</div>
          </div>
        </div>
      ),
    },
    {
      header: 'Area of work',
      value: s => `${s.CoreArea} ${s.Expertise}`,
      cell: s => (
        <div>
          <div className="text-sm text-text whitespace-normal">{s.CoreArea || '—'}</div>
          {s.Expertise && <div className="text-xs text-text-muted mt-0.5 min-w-40 whitespace-normal line-clamp-2" title={s.Expertise}>{s.Expertise}</div>}
        </div>
      ),
    },
    { header: 'Group', value: s => s.Group, cell: s => <Badge>{s.Group}</Badge> },
    { header: 'Joined', accessorKey: 'DOJ', className: 'font-mono text-xs text-text-muted' },
  ];

  const contractColumns: Column<ContractStaff>[] = [
    { header: 'Name', accessorKey: 'Name', className: 'font-medium whitespace-normal!' },
    { header: 'Unit', accessorKey: 'unit', className: 'text-sm whitespace-normal!' },
    { header: 'Service', accessorKey: 'service', className: 'text-sm whitespace-normal!' },
    { header: 'Contractor', accessorKey: 'contractor', className: 'text-sm text-text-muted whitespace-normal!' },
  ];

  const projectStaffColumns: Column<ProjectStaff>[] = [
    {
      header: 'Name',
      value: p => `${p.StaffName} ${p.Designation}`,
      cell: p => (
        <div className="min-w-36 whitespace-normal">
          <div className="font-medium text-text">{p.StaffName}</div>
          <div className="text-xs text-text-muted mt-0.5">{p.Designation}</div>
        </div>
      ),
    },
    { header: 'Project', accessorKey: 'ProjectNo', className: 'font-mono text-xs' },
    { header: 'Leader', accessorKey: 'PIName', className: 'text-sm whitespace-normal!' },
    { header: 'Joined', value: p => p.DateOfJoining, cell: p => <span className="font-mono text-xs text-text-muted">{p.DateOfJoining ? formatDate(parseDate(p.DateOfJoining)) : '—'}</span> },
    { header: 'Until', value: p => p.DateOfProjectDuration, cell: p => <span className="font-mono text-xs text-text-muted">{p.DateOfProjectDuration ? formatDate(parseDate(p.DateOfProjectDuration)) : '—'}</span> },
  ];

  const scholarColumns: Column<PhDStudent>[] = [
    { header: 'Name', accessorKey: 'StudentName', className: 'font-medium whitespace-normal!' },
    { header: 'Supervisor', accessorKey: 'SupervisorName', className: 'text-sm whitespace-normal!' },
    { header: 'Stage', accessorKey: 'CurrentStatus', className: 'text-sm whitespace-normal!' },
    { header: 'Fellowship', accessorKey: 'FellowshipDetails', className: 'text-sm text-text-muted whitespace-normal!' },
  ];

  const projectColumns: Column<ProjectInfo>[] = [
    {
      header: 'Project',
      value: p => `${p.ProjectNo} ${p.ProjectName}`,
      cell: p => (
        <div>
          <div className="font-mono text-xs text-terracotta">{p.ProjectNo}</div>
          <div className="text-sm font-medium text-text mt-0.5 min-w-56 whitespace-normal">{p.ProjectName}</div>
        </div>
      ),
    },
    { header: 'Leader', accessorKey: 'PrincipalInvestigator', className: 'text-sm whitespace-normal!' },
    { header: 'Sponsor', accessorKey: 'SponsorerName', className: 'text-sm text-text-muted whitespace-normal!' },
    {
      header: 'Status',
      value: p => projectStatusLabel(p),
      cell: p => <Badge variant={isActiveProject(p) ? 'success' : 'neutral'} className="whitespace-nowrap">{projectStatusLabel(p)}</Badge>,
    },
  ];

  const equipmentColumns: Column<Equipment>[] = [
    {
      header: 'Instrument',
      value: e => `${e.UInsID} ${e.Name}`,
      cell: e => (
        <div>
          <div className="font-mono text-xs text-text-muted">{e.UInsID}</div>
          <div className="text-sm font-medium text-text mt-0.5 min-w-48 whitespace-normal">{e.Name}</div>
        </div>
      ),
    },
    { header: 'Place', accessorKey: 'Location', className: 'text-sm whitespace-normal!' },
    {
      header: 'In charge',
      value: e => `${e.IndenterName} ${e.OperatorName}`,
      className: 'text-sm whitespace-normal!',
      cell: e => (
        <div>
          <div>{e.IndenterName || '—'}</div>
          {e.OperatorName && <div className="text-xs text-text-muted mt-0.5">Operator: {e.OperatorName}</div>}
        </div>
      ),
    },
    {
      header: 'Status',
      value: e => e.WorkingStatus,
      cell: e => {
        const cls = equipmentStatusClass(e.WorkingStatus);
        return <Badge variant={cls === 'Working' ? 'success' : cls === 'Under Maintenance' ? 'warning' : 'danger'}>{e.WorkingStatus || 'Not recorded'}</Badge>;
      },
    },
  ];

  const renderStaffCard = (s: StaffMember) => {
    const isHoD = s.ID === selectedDiv?.divHoDID;
    return (
      <div
        onClick={() => navigate(`/staff/${s.ID}`)}
        className="cursor-pointer rounded-2xl border border-border bg-surface hover:bg-surface-hover hover:border-terracotta/50 transition-colors p-5 flex flex-col h-full"
      >
        <div className="flex items-start gap-4 mb-4">
          <div className="w-12 h-12 rounded-full bg-terracotta/10 text-terracotta flex items-center justify-center font-bold text-lg shrink-0">
            {isHoD ? <Crown size={24} className="text-turmeric" /> : s.Name?.charAt(0)}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-text truncate" title={s.Name}>{s.Name}</h3>
              {isHoD && <Badge variant="warning" className="text-[9px] py-0 h-4">HOD</Badge>}
            </div>
            <div className="text-sm text-terracotta font-medium mt-0.5 truncate" title={s.Designation}>{s.Designation}</div>
          </div>
        </div>
        <div className="space-y-3 mt-auto mb-4">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-text-muted mb-1">Expertise</div>
            <div className="text-xs font-medium text-text">{s.CoreArea || 'Institutional Support'}</div>
          </div>
          <Badge variant={s.Group === 'Scientific' ? 'success' : 'neutral'}>{s.Group}</Badge>
        </div>
        <div className="pt-4 border-t border-border/50 text-xs text-text-muted flex justify-between items-center mt-auto">
          <span>Joined: {s.DOJ || 'N/A'}</span>
          <span className="font-mono text-[10px] bg-background px-2 py-0.5 rounded border border-border">{s.ID}</span>
        </div>
      </div>
    );
  };

  if (!isLoading && error && divisions.length === 0) {
    return (
      <EmptyState
        variant="error"
        title="Couldn't load divisions"
        description={error}
      />
    );
  }

  if (!isLoading && divisions.length === 0) {
    return (
      <EmptyState
        icon={Building2}
        title="No divisions configured"
        description="Contact your administrator to configure institute divisions."
      />
    );
  }

  if (!selectedDiv) {
    return <div className="p-8 text-center text-text-muted">No divisions found.</div>;
  }

  const working = divEquipment.filter(e => equipmentStatusClass(e.WorkingStatus) === 'Working').length;
  const mine = manpower.get(selectedDiv.divCode);
  // The database gives a head only the people of the own division: an empty list is not a real zero.
  const peopleHidden = !mine && hasPermission(['DivisionHead', 'HOD']);
  const peopleTiles: Tile[] = [
    { id: 'people', label: 'Regular staff', count: divStaff.length, note: `${scientistsCount} scientists · ${technicalCount} technical`, icon: Users },
    { id: 'project', label: 'Project staff', count: divProjectStaff.length, note: `on ${new Set(divProjectStaff.map(p => p.ProjectNo)).size} projects`, icon: UserCog },
    { id: 'phd', label: 'PhD scholars', count: divScholars.length, note: 'studying now', icon: GraduationCap },
    { id: 'contract', label: 'Contract staff', count: divContract.length, note: 'through contractors', icon: HardHat },
  ];
  const workTiles: Tile[] = [
    { id: 'projects', label: 'Projects', count: divProjects.length, note: `${divProjects.filter(isActiveProject).length} active`, icon: Briefcase },
    { id: 'equipment', label: 'Equipment', count: divEquipment.length, note: `${working} working`, icon: Settings2 },
    { id: 'publications', label: 'Publications', count: divPublications.length, note: 'papers', icon: BookOpen },
    { id: 'ip', label: 'Patents and IP', count: divIP.length, note: `${divIP.filter(ip => ip.status === 'Granted').length} granted`, icon: Lightbulb },
  ];
  const groups = [
    { title: 'Manpower', tiles: peopleTiles.filter(t => sees(t.id)) },
    { title: 'Work', tiles: workTiles },
  ];
  const isPeople = peopleTiles.some(t => t.id === section);
  const shown = [...peopleTiles, ...workTiles].find(t => t.id === section)!;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={view} onValueChange={setView}>
          <TabsList>
            <TabsTrigger value="detail"><LayoutGrid size={14} /> Division</TabsTrigger>
            <TabsTrigger value="analytics"><BarChart3 size={14} /> Analytics</TabsTrigger>
          </TabsList>
        </Tabs>
        {canEdit && <Button size="sm" className="gap-1.5" onClick={() => setShowCreate(true)}><Plus size={14} /> New division</Button>}
      </div>

      {view === 'analytics' ? (
        <>
          <InsightsStrip>
            <KpiTile
              label="Divisions"
              value={divisions.length}
              sublabel="active divisions"
              icon={<Building2 size={16} />}
              accent="brand"
            />
            <KpiTile
              label="Current Strength"
              value={instituteTotals.current}
              sublabel={`of ${instituteTotals.sanctioned} sanctioned`}
              icon={<Users size={16} />}
              accent="positive"
            >
              <MiniBar data={divisionStrengthBars} height={28} />
            </KpiTile>
            <KpiTile
              label="Vacancies"
              value={instituteTotals.gap}
              sublabel="open positions"
              icon={<AlertTriangle size={16} />}
              accent={instituteTotals.gap > 0 ? 'warning' : 'positive'}
            />
            <KpiTile
              label="Active Projects"
              value={instituteTotals.activeProjects}
              sublabel={`of ${instituteTotals.totalProjects} total`}
              icon={<Briefcase size={16} />}
              accent="neutral"
            />
            <div className="bg-surface border border-border rounded-[12px] p-4 flex flex-col gap-1.5 shadow-[0px_0px_0px_1px_var(--color-border)] items-center justify-center">
              <ProgressRing
                value={instituteTotals.current}
                max={Math.max(instituteTotals.sanctioned, 1)}
                size={72}
                label="filled"
              />
              <span className="text-[10px] font-semibold uppercase tracking-widest text-text-muted">Institute Strength</span>
            </div>
          </InsightsStrip>

          <Suspense fallback={<div className="text-sm text-text-muted py-12 text-center">Loading analytics…</div>}>
            <DivisionsAnalytics />
          </Suspense>
        </>
      ) : (
        <>
          {/* Division picker: full names in a list on a phone, short codes in a row elsewhere */}
          <select
            aria-label="Choose a division"
            value={selectedDiv.divCode}
            onChange={e => setParam('div', e.target.value)}
            className="sm:hidden w-full px-3 py-2.5 bg-surface border border-border rounded-lg text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue"
          >
            {divisions.map(d => <option key={d.divCode} value={d.divCode}>{d.divName} ({headcount(d.divCode)})</option>)}
          </select>
          <nav aria-label="Divisions" className="hidden sm:flex flex-wrap gap-2">
            {divisions.map(d => {
              const active = d.divCode === selectedDiv.divCode;
              return (
                <button
                  key={d.divCode}
                  type="button"
                  title={d.divName}
                  aria-label={`${d.divName}, ${headcount(d.divCode)} people`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => setParam('div', d.divCode)}
                  className={clsx(
                    'inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm font-medium transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-blue',
                    active ? 'bg-terracotta border-terracotta text-ivory' : 'bg-surface border-border text-text hover:bg-surface-hover',
                  )}
                >
                  {d.divCode}
                  <span className={clsx('font-mono text-xs tabular-nums', !active && 'text-text-muted')}>{headcount(d.divCode)}</span>
                </button>
              );
            })}
          </nav>

          {/* The division itself */}
          <Card className="@container p-5 md:p-6">
            <div className="grid gap-6 @3xl:grid-cols-[1fr_17rem]">
              <div className="min-w-0 space-y-4">
                <div>
                  <div className="font-mono text-xs text-text-muted">{selectedDiv.divCode}</div>
                  <h1 className="text-2xl md:text-3xl font-[500] text-text font-serif break-words">{selectedDiv.divName}</h1>
                </div>
                {selectedDiv.divDescription && <p className="text-sm text-text-muted leading-relaxed max-w-3xl">{selectedDiv.divDescription}</p>}
                {researchAreas.length > 0 && (
                  <ul aria-label="Areas of work" className="flex flex-wrap gap-2">
                    {researchAreas.map(area => (
                      <li key={area} className="px-2.5 py-1 rounded-lg border border-border bg-background text-xs text-text">{area}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="space-y-4 @3xl:border-l @3xl:border-border @3xl:pl-6">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-text-muted"><Crown size={14} className="text-turmeric" /> Head</div>
                  {hod ? (
                    <div className="mt-1.5 text-sm">
                      <Link to={`/staff/${hod.ID}`} className="font-medium text-text hover:text-terracotta hover:underline">{hod.Name}</Link>
                      <div className="text-text-muted">{hod.Designation}</div>
                      {hod.Email && <a href={`mailto:${hod.Email}`} className="block text-text-muted hover:text-terracotta break-all">{hod.Email}</a>}
                      {hod.Ext && <div className="text-text-muted">Ext. <span className="font-mono">{hod.Ext}</span></div>}
                    </div>
                  ) : <p className="mt-1.5 text-sm text-text-muted">No head is set.</p>}
                </div>
                {posts && posts.sanctioned > 0 && (
                  <div className="text-sm text-text-muted">
                    <span className="font-mono text-text">{posts.filled}</span> of <span className="font-mono text-text">{posts.sanctioned}</span> posts filled
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {canEdit && <Button size="sm" variant="secondary" className="gap-1.5" onClick={() => setEditTarget(selectedDiv)}><Edit size={14} /> Edit</Button>}
                  <Button size="sm" variant="secondary" className="gap-1.5" onClick={exportDossier}><FileDown size={14} /> Handover dossier</Button>
                </div>
              </div>
            </div>
          </Card>

          {/* Numbers of the division; each one opens its list below */}
          <div className="@container space-y-5">{groups.map(g => <div key={g.title} role="group" aria-label={g.title}>
            <h2 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-text">
              {g.title}
              {g.title === 'Manpower' && mine && (
                <span className="font-normal text-text-muted">
                  <span className="font-mono tabular-nums text-text">{mine.total}</span> people in all
                  {mine.both > 0 && `. ${mine.both} of the PhD scholars also ${mine.both === 1 ? 'works' : 'work'} here as staff, counted one time.`}
                </span>
              )}
            </h2>
            <div className="grid grid-cols-2 @2xl:auto-cols-fr @2xl:grid-flow-col @2xl:grid-cols-none gap-3">
            {g.tiles.map(t => (
              <button
                key={t.id}
                type="button"
                aria-pressed={t.id === section}
                onClick={() => setParam('show', t.id)}
                className={clsx(
                  'text-left flex flex-col bg-surface border rounded-xl p-3 md:p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-blue',
                  t.id === section ? 'border-terracotta ring-1 ring-terracotta' : 'border-border hover:bg-surface-hover',
                )}
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold text-text-muted"><t.icon size={14} className="shrink-0" /> {t.label}</span>
                <span className="block mt-1 text-2xl font-semibold font-mono tabular-nums text-text">{peopleHidden && g.title === 'Manpower' ? '—' : t.count}</span>
                <span className="block text-xs text-text-muted">{peopleHidden && g.title === 'Manpower' ? 'not shown to you' : t.note}</span>
              </button>
            ))}
            </div></div>)}
          </div>

          <section aria-label={`${shown.label} of ${selectedDiv.divName}`}>
            {shown.count === 0 ? (
              <Card className="p-8 text-center text-sm text-text-muted">{isLoading ? 'Loading…' : peopleHidden && isPeople ? 'You can see the people of your own division only.' : `${shown.label}: nothing is recorded for ${selectedDiv.divCode}.`}</Card>
            ) : section === 'people' ? (
              <DataTable data={divStaff} columns={staffColumns} keyExtractor={s => s.ID} itemsPerPage={10} searchable searchPlaceholder="Search people…"
                renderGridItem={renderStaffCard} onRowClick={s => navigate(`/staff/${s.ID}`)} />
            ) : section === 'project' ? (
              <DataTable key="project" data={divProjectStaff} columns={projectStaffColumns} keyExtractor={p => p.id} itemsPerPage={10} searchable searchPlaceholder="Search project staff…"
                onRowClick={() => navigate(`/staff/project?division=${encodeURIComponent(selectedDiv.divCode)}`)} />
            ) : section === 'phd' ? (
              <DataTable key="phd" data={divScholars} columns={scholarColumns} keyExtractor={p => p.EnrollmentNo} itemsPerPage={10} searchable searchPlaceholder="Search PhD scholars…"
                onRowClick={() => navigate('/phd')} />
            ) : section === 'contract' ? (
              <DataTable key="contract" data={divContract} columns={contractColumns} keyExtractor={c => c.id} itemsPerPage={10} searchable searchPlaceholder="Search contract staff…"
                onRowClick={() => navigate(`/staff/contract?div=${encodeURIComponent(selectedDiv.divCode)}`)} />
            ) : section === 'projects' ? (
              <DataTable key="projects" data={divProjects} columns={projectColumns} keyExtractor={p => p.ProjectID} itemsPerPage={10} searchable searchPlaceholder="Search projects…"
                onRowClick={p => navigate(ENTITY_META.project.route(p.ProjectID))} />
            ) : section === 'equipment' ? (
              <DataTable key="equipment" data={divEquipment} columns={equipmentColumns} keyExtractor={e => e.UInsID} itemsPerPage={10} searchable searchPlaceholder="Search equipment…"
                onRowClick={e => navigate(`/facilities/${encodeURIComponent(e.UInsID)}`)} />
            ) : section === 'publications' ? (
              <div className="space-y-3">
                {divPublications.map(pub => (
                  <div key={pub.id} className="p-4 rounded-2xl border border-border bg-surface hover:bg-surface-hover transition-colors">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-text leading-snug">{pub.title}</p>
                        <p className="text-xs text-text-muted italic mt-1">{pub.journal} ({pub.year})</p>
                        <p className="text-xs text-text-muted mt-0.5">{pub.authors.join(', ')}</p>
                      </div>
                      <div className="flex flex-col gap-1.5 items-end shrink-0">
                        <Badge variant="info">IF: {pub.impactFactor}</Badge>
                        <Badge variant="neutral">Cit: {pub.citationCount}</Badge>
                      </div>
                    </div>
                    {pub.doi && (
                      <a
                        href={`https://doi.org/${pub.doi}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 text-[10px] text-terracotta hover:underline mt-2"
                      >
                        <ExternalLink size={10} /> {pub.doi}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {divIP.map(ip => {
                  const sv: 'success' | 'info' | 'warning' =
                    ip.status === 'Granted' ? 'success' : ip.status === 'Published' ? 'info' : 'warning';
                  return (
                    <div key={ip.id} className="p-4 rounded-2xl border border-border bg-surface hover:bg-surface-hover transition-colors">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-text leading-snug">{ip.title}</p>
                          <p className="text-xs text-text-muted mt-1">{ip.inventors.join(', ')}</p>
                          <p className="text-[10px] text-text-muted font-mono mt-1">Filed: {ip.filingDate}</p>
                        </div>
                        <div className="flex flex-col gap-1.5 items-end shrink-0">
                          <Badge variant="neutral">{ip.type}</Badge>
                          <Badge variant={sv}>{ip.status}</Badge>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {canEdit && (showCreate || editTarget !== null) && (
        <Suspense fallback={null}>
          {showCreate && (
            <DivisionFormModal
              isOpen={showCreate}
              onClose={() => setShowCreate(false)}
            />
          )}
          {editTarget !== null && (
            <DivisionFormModal
              isOpen={!!editTarget}
              onClose={() => setEditTarget(null)}
              division={editTarget}
            />
          )}
        </Suspense>
      )}
    </div>
  );
}
