import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from '../contexts/DataContext';
import { Card, Badge } from '../components/ui/Cards';
import { DataTable } from '../components/ui/DataTable';
import { InsightsStrip } from '../components/viz/InsightsStrip';
import { KpiTile } from '../components/viz/KpiTile';
import { ProgressRing } from '../components/viz/ProgressRing';
import { MiniBar } from '../components/viz/MiniBar';
import {
  Search, Crown, Target, Phone, Users, Lightbulb, Info,
  Briefcase, Settings2, BookOpen, ChevronRight, AlertTriangle,
  CheckCircle2, Clock, ExternalLink, Building2, Plus, Edit,
  BarChart3, LayoutGrid, FileDown,
} from 'lucide-react';

const DivisionsAnalytics = lazy(() => import('./DivisionsAnalytics'));
import clsx from 'clsx';
import { EmptyState } from '../components/ui/EmptyState';
import { useCanEdit } from '../lib/permissions/canEdit';
const DivisionFormModal = lazy(() => import('../components/DivisionFormModal').then((m) => ({ default: m.DivisionFormModal })));
import { buildDossier } from '../lib/divisions/dossier';
import { equipmentStatusClass } from '../utils/equipmentStatus';
import { ENTITY_META } from '../lib/entities';
import type { DivisionInfo, StaffMember } from '../types';
import { useUrlTab } from '../utils/useUrlTab';
import { isActiveProject, projectStatusLabel } from '../lib/projects/stage';
import { useDivisionStrength } from '../lib/people/useDivisionStrength';

const DIVISION_TABS = ['detail', 'analytics'] as const;

export default function Divisions() {
  const {
    divisions, staff, projects, equipment, scientificOutputs, ipIntelligence,
    mous, techTransfers, phDStudents, isLoading, error,
  } = useData();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedDivCode = searchParams.get('div');
  const setSelectedDivCode = useCallback((divCode: string | null) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (!divCode) next.delete('div');
      else next.set('div', divCode);
      return next;
    });
  }, [setSearchParams]);
  const canEdit = useCanEdit('hr');
  const [editTarget, setEditTarget] = useState<DivisionInfo | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [view, setView] = useUrlTab(DIVISION_TABS);

  const filteredDivisions = divisions.filter(div => {
    const s = searchQuery.toLowerCase();
    return (div.divCode?.toLowerCase() || '').includes(s) ||
      (div.divName?.toLowerCase() || '').includes(s);
  });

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
    return staff.filter(s => s.Division === selectedDiv.divCode);
  }, [selectedDiv, staff]);

  const hod = useMemo(() => {
    if (!selectedDiv) return null;
    return staff.find(s => s.ID === selectedDiv.divHoDID);
  }, [selectedDiv, staff]);

  const researchAreas = useMemo(() => {
    if (!selectedDiv?.divResearchAreas) return [];
    return selectedDiv.divResearchAreas.split(',').map(s => s.trim()).filter(Boolean);
  }, [selectedDiv]);

  // ── New relationship data ──
  const divProjects = useMemo(() => {
    if (!selectedDiv) return [];
    return projects.filter(p => p.DivisionCode === selectedDiv.divCode);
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
  const vacancyGap = selectedDiv ? strength.get(selectedDiv.divCode)?.vacant ?? 0 : 0;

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

  const staffColumns = [
    {
      header: 'Officer Identity',
      cell: (s: StaffMember) => {
        const isHoD = s.ID === selectedDiv?.divHoDID;
        return (
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-terracotta/10 text-terracotta flex items-center justify-center font-bold text-sm shrink-0">
              {isHoD ? <Crown size={16} className="text-turmeric" /> : s.Name?.charAt(0)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-text">{s.Name}</span>
                {isHoD && <Badge variant="warning" className="text-[9px] py-0 px-1.5 h-4">HOD</Badge>}
              </div>
              <div className="text-xs text-text-muted mt-0.5">{s.Designation}</div>
            </div>
          </div>
        );
      }
    },
    {
      header: 'Scientific Competence',
      cell: (s: StaffMember) => (
        <div>
          <div className="text-xs font-bold text-text uppercase tracking-wide">{s.CoreArea || 'General Ops'}</div>
          <div className="text-[11px] text-text-muted mt-1 italic leading-tight line-clamp-1">
            "{s.Expertise || 'Administrative Support'}"
          </div>
        </div>
      )
    },
    {
      header: 'Group',
      cell: (s: StaffMember) => (
        <Badge variant={s.Group === 'Scientific' ? 'success' : 'neutral'}>{s.Group}</Badge>
      )
    },
    {
      header: 'Service Commenced',
      accessorKey: 'DOJ' as const,
      className: 'font-mono text-xs text-text-muted'
    }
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

  return (
    <div className="flex flex-col md:flex-row md:h-[calc(100vh-theme(spacing.16)-theme(spacing.16))] -m-4 md:-m-8 md:overflow-hidden">

      {/* Sidebar */}
      <div className="w-full md:w-80 max-h-80 md:max-h-none border-b md:border-b-0 md:border-r border-border bg-surface flex flex-col md:h-full shrink-0">
        <div className="p-4 border-b border-border space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
            <input aria-label="Filter Divisions"
              type="text"
              placeholder="Filter Divisions..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-focus-blue/50 text-text transition-all"
            />
          </div>
          {canEdit && (
            <button
              onClick={() => setShowCreate(true)}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-terracotta text-ivory rounded-lg text-sm font-medium hover:bg-terracotta-hover transition-colors"
            >
              <Plus size={14} /> New Division
            </button>
          )}
        </div>
        <div className="flex-1 overflow-y-auto stylish-scrollbar">
          {filteredDivisions.map(div => {
            const isSelected = div.divCode === selectedDiv?.divCode;
            const gap = strength.get(div.divCode)?.vacant ?? 0;
            return (
              <button
                key={div.divCode}
                onClick={() => setSelectedDivCode(div.divCode)}
                className={clsx(
                  'w-full text-left p-5 border-b border-border/50 transition-all relative group',
                  isSelected ? 'bg-terracotta/5' : 'hover:bg-surface-hover'
                )}
              >
                {isSelected && <div className="absolute left-0 top-0 bottom-0 w-1 bg-terracotta" />}
                <div className="flex justify-between items-start mb-2">
                  <span className={clsx('text-sm font-bold tracking-tight', isSelected ? 'text-terracotta' : 'text-text')}>
                    {div.divCode}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className={clsx(
                      'text-[10px] font-bold px-2 py-0.5 rounded-full',
                      isSelected ? 'bg-terracotta text-ivory' : 'bg-surface-hover text-text-muted group-hover:bg-border transition-colors'
                    )}>
                      {strength.get(div.divCode)?.filled ?? 0}
                    </span>
                    {gap > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-badge-warning-bg text-badge-warning-fg dark:bg-turmeric/30 dark:text-turmeric">
                        -{gap}
                      </span>
                    )}
                  </div>
                </div>
                <h4 className={clsx(
                  'text-[11px] font-medium leading-relaxed tracking-wide transition-colors',
                  isSelected ? 'text-terracotta' : 'text-text-muted group-hover:text-text'
                )}>
                  {div.divName}
                </h4>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-w-0 md:overflow-y-auto bg-background/50 p-4 md:p-8 space-y-8 stylish-scrollbar">

        {/* View toggle */}
        <div className="flex items-center gap-1 rounded-[10px] bg-surface border border-border p-1 w-fit">
          <button
            type="button"
            onClick={() => setView('detail')}
            className={clsx(
              'px-3 py-1.5 text-sm font-medium rounded-[8px] inline-flex items-center gap-1.5 transition-colors',
              view === 'detail'
                ? 'bg-background text-text shadow-[0px_0px_0px_1px_var(--color-border)]'
                : 'text-text-muted hover:text-text',
            )}
          >
            <LayoutGrid size={14} />
            Division Detail
          </button>
          <button
            type="button"
            onClick={() => setView('analytics')}
            className={clsx(
              'px-3 py-1.5 text-sm font-medium rounded-[8px] inline-flex items-center gap-1.5 transition-colors',
              view === 'analytics'
                ? 'bg-background text-text shadow-[0px_0px_0px_1px_var(--color-border)]'
                : 'text-text-muted hover:text-text',
            )}
          >
            <BarChart3 size={14} />
            Analytics
          </button>
        </div>

        {/* Institute-wide insight strip */}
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

        {view === 'analytics' ? (
          <Suspense fallback={<div className="text-sm text-text-muted py-12 text-center">Loading analytics…</div>}>
            <DivisionsAnalytics />
          </Suspense>
        ) : (
        <>
        {/* Header */}
        <div className="relative p-12 rounded-[32px] overflow-hidden border border-border glass">
          <div className="absolute inset-0 bg-gradient-to-br from-terracotta/10 via-transparent to-coral/5" />
          <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
            <Info size={120} className="rotate-12 text-terracotta" />
          </div>
          <div className="relative z-10 max-w-4xl space-y-6">
            <div className="flex items-center gap-3">
              <Badge variant="info" className="uppercase tracking-widest text-[10px] font-black px-3 py-1">Institutional Division</Badge>
              {vacancyGap > 0 && (
                <Badge variant="warning" className="uppercase tracking-widest text-[10px] font-black px-3 py-1 flex items-center gap-1">
                  <AlertTriangle size={10} /> {vacancyGap} open position{vacancyGap > 1 ? 's' : ''}
                </Badge>
              )}
              <div className="h-px flex-1 bg-border" />
            </div>
            <div className="flex items-start justify-between gap-4">
              <h1 className="text-5xl font-[500] tracking-tight text-text uppercase font-serif">{selectedDiv.divName}</h1>
              <div className="flex shrink-0 gap-2">
                <button
                  onClick={exportDossier}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-border rounded-lg text-xs font-medium text-text hover:bg-surface-hover transition-colors"
                >
                  <FileDown size={12} /> Handover dossier
                </button>
                {canEdit && (
                  <button
                    onClick={() => setEditTarget(selectedDiv)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-border rounded-lg text-xs font-medium text-text hover:bg-surface-hover transition-colors"
                  >
                    <Edit size={12} /> Edit
                  </button>
                )}
              </div>
            </div>
            <p className="text-lg text-text-muted italic font-medium leading-relaxed max-w-3xl border-l-4 border-terracotta pl-6">
              "{selectedDiv.divDescription || 'No description available for this division.'}"
            </p>
            {/* Strength bar */}
            <div className="flex items-center gap-4">
              <div className="text-[10px] font-black text-text-muted uppercase tracking-widest whitespace-nowrap">
                Strength {selectedDiv.divCurrentStrength}/{selectedDiv.divSanctionedstrength}
              </div>
              <div className="flex-1 h-2 bg-border/60 rounded-full overflow-hidden max-w-xs">
                <div
                  className={clsx(
                    'h-full rounded-full transition-all',
                    vacancyGap > 3 ? 'bg-turmeric' : 'bg-archive-green'
                  )}
                  style={{ width: `${Math.min(100, Math.round(((selectedDiv.divCurrentStrength || 0) / (selectedDiv.divSanctionedstrength || 1)) * 100))}%` }}
                />
              </div>
              <div className="text-[10px] font-black text-text-muted uppercase tracking-widest">
                {Math.round(((selectedDiv.divCurrentStrength || 0) / (selectedDiv.divSanctionedstrength || 1)) * 100)}% filled
              </div>
            </div>
          </div>
        </div>

        {/* HoD + Research Areas */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* HoD */}
          <Card className="p-8 border-none ring-1 ring-border bg-surface relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-32 h-32 -mr-16 -mt-16 bg-turmeric/5 rounded-full blur-3xl group-hover:bg-turmeric/10 transition-all" />
            <div className="flex items-center gap-2 mb-8 uppercase text-[10px] font-black text-turmeric tracking-[0.2em]">
              <Crown size={18} />
              <span>Head of Division</span>
            </div>
            {hod ? (
              <div>
                <div className="flex gap-8 items-start mb-8">
                  <div className="w-24 h-24 rounded-2xl bg-terracotta/5 border border-terracotta/10 text-terracotta flex items-center justify-center text-4xl font-semibold shrink-0">
                    {hod.Name.charAt(0)}
                  </div>
                  <div className="space-y-3 py-1">
                    <h3 className="text-2xl font-[500] text-text tracking-tight font-serif">{hod.Name}</h3>
                    <p className="text-terracotta font-bold text-sm uppercase tracking-widest bg-terracotta/5 inline-block px-3 py-1 rounded-lg">
                      {hod.Designation}
                    </p>
                    <div className="flex flex-wrap gap-2 mt-4">
                      <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-background text-[11px] font-bold text-text-muted border border-border shadow-sm">
                        ID: {hod.ID}
                      </span>
                      <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-background text-[11px] font-bold text-terracotta border border-terracotta/10">
                        {hod.Email || 'No Email'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-auto pt-6 border-t border-border/50 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-surface-hover flex items-center justify-center text-text-muted">
                      <Phone size={18} />
                    </div>
                    <div>
                      <div className="text-[10px] font-black text-text-muted uppercase tracking-widest mb-0.5">Communication</div>
                      <p className="text-sm font-bold text-text">Ext: {hod.Ext || 'N/A'}</p>
                    </div>
                  </div>
                  <Link
                    to={`/staff/${hod.ID}`}
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-terracotta hover:underline"
                  >
                    Full Profile <ChevronRight size={12} />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-sm text-text-muted italic">
                No Head of Division assigned.
              </div>
            )}
          </Card>

          {/* Research Framework */}
          <Card className="p-8 border-none ring-1 ring-border bg-surface relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-32 h-32 -mr-16 -mt-16 bg-terracotta/5 rounded-full blur-3xl group-hover:bg-terracotta/10 transition-all" />
            <div className="flex items-center gap-2 mb-8 uppercase text-[10px] font-semibold text-text-muted tracking-[0.2em]">
              <Target size={18} />
              <span>Research Framework</span>
            </div>
            {researchAreas.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {researchAreas.map((area, idx) => (
                  <div key={idx} className="group/item relative">
                    <div className="absolute -inset-1 bg-gradient-to-r from-terracotta to-coral rounded-full opacity-0 group-hover/item:opacity-20 blur transition-opacity" />
                    <div className="relative flex items-center gap-3 text-xs font-semibold text-text uppercase tracking-widest border border-border px-5 py-3 rounded-2xl bg-surface hover:border-terracotta/40 transition-all">
                      <div className="w-6 h-6 rounded-full flex items-center justify-center bg-terracotta/10 text-terracotta">
                        <Lightbulb size={14} />
                      </div>
                      {area}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center justify-center h-full text-sm text-text-muted italic">
                No research frameworks documented.
              </div>
            )}
          </Card>
        </div>

        {/* Personnel Registry */}
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-border">
            <div className="flex items-center gap-4 text-text">
              <div className="w-12 h-12 rounded-2xl bg-terracotta text-ivory flex items-center justify-center">
                <Users size={24} />
              </div>
              <div>
                <h2 className="text-2xl font-[500] uppercase tracking-tight font-serif">Personnel Registry</h2>
                <p className="text-xs text-text-muted font-bold tracking-[0.1em] mt-1 uppercase">Active Division Members</p>
              </div>
            </div>
            <div className="flex gap-4">
              <div className="px-6 py-2.5 rounded-2xl bg-surface border border-border shadow-sm flex items-center gap-3">
                <div className="w-2 h-2 rounded-full bg-terracotta animate-pulse" />
                <span className="text-xs font-black text-text uppercase whitespace-nowrap">{scientistsCount} Scientists</span>
              </div>
              <div className="px-6 py-2.5 rounded-2xl bg-surface border border-border shadow-sm flex items-center gap-3">
                <div className="w-2 h-2 rounded-full bg-archive-green animate-pulse" />
                <span className="text-xs font-black text-text uppercase whitespace-nowrap">{technicalCount} Technical</span>
              </div>
              {vacancyGap > 0 && (
                <div className="px-6 py-2.5 rounded-2xl bg-badge-warning-bg border border-turmeric/30 dark:bg-turmeric/20 dark:border-turmeric shadow-sm flex items-center gap-3">
                  <AlertTriangle size={14} className="text-turmeric" />
                  <span className="text-xs font-black text-badge-warning-fg dark:text-turmeric uppercase whitespace-nowrap">{vacancyGap} Vacant</span>
                </div>
              )}
            </div>
          </div>
          <DataTable
            data={divStaff}
            columns={staffColumns}
            keyExtractor={item => item.ID}
            itemsPerPage={10}
            renderGridItem={renderStaffCard}
            onRowClick={item => navigate(`/staff/${item.ID}`)}
          />
        </div>

        {/* Divisional Projects */}
        {divProjects.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 pb-4 border-b border-border">
              <div className="w-10 h-10 rounded-xl bg-terracotta text-ivory flex items-center justify-center">
                <Briefcase size={20} />
              </div>
              <div>
                <h2 className="text-xl font-[500] uppercase tracking-tight text-text font-serif">Divisional Projects</h2>
                <p className="text-xs text-text-muted font-bold tracking-widest uppercase mt-0.5">{divProjects.length} research grants</p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {divProjects.map(proj => (
                <Link
                  key={proj.ProjectID}
                  to={ENTITY_META.project.route(proj.ProjectID)}
                  className="flex items-start gap-4 p-4 rounded-2xl border border-border bg-surface hover:border-terracotta/40 hover:bg-surface-hover transition-all group"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-mono text-xs font-bold text-terracotta">{proj.ProjectNo}</span>
                      <Badge variant={isActiveProject(proj) ? 'success' : 'neutral'} className="text-[9px]">
                        {projectStatusLabel(proj)}
                      </Badge>
                    </div>
                    <p className="text-sm font-bold text-text truncate group-hover:text-terracotta transition-colors" title={proj.ProjectName}>{proj.ProjectName}</p>
                    <p className="text-xs text-text-muted mt-1">{proj.PrincipalInvestigator} • {proj.SponsorerName}</p>
                  </div>
                  <ChevronRight size={16} className="text-text-muted group-hover:text-terracotta group-hover:translate-x-1 transition-all shrink-0 mt-1" />
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Lab Equipment */}
        {divEquipment.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 pb-4 border-b border-border">
              <div className="w-10 h-10 rounded-xl bg-olive-gray text-ivory flex items-center justify-center">
                <Settings2 size={20} />
              </div>
              <div>
                <h2 className="text-xl font-[500] uppercase tracking-tight text-text font-serif">Lab Equipment</h2>
                <p className="text-xs text-text-muted font-bold tracking-widest uppercase mt-0.5">{divEquipment.length} instruments</p>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {divEquipment.map(eq => {
                const cls = equipmentStatusClass(eq.WorkingStatus);
                const statusVariant: 'success' | 'warning' | 'neutral' =
                  cls === 'Working' ? 'success' :
                    cls === 'Under Maintenance' ? 'warning' : 'neutral';
                const StatusIcon = cls === 'Working' ? CheckCircle2 :
                  cls === 'Under Maintenance' ? Clock : AlertTriangle;
                return (
                  <div key={eq.UInsID} className="p-4 rounded-2xl border border-border bg-surface hover:bg-surface-hover transition-colors">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-sm text-text truncate" title={eq.Name}>{eq.Name}</p>
                        <p className="text-xs text-text-muted font-mono mt-0.5">{eq.UInsID}</p>
                        <p className="text-xs text-text-muted mt-1">{eq.Location}</p>
                      </div>
                      <Badge variant={statusVariant} className="flex items-center gap-1 shrink-0">
                        <StatusIcon size={10} />
                        {eq.WorkingStatus}
                      </Badge>
                    </div>
                    <div className="flex gap-3 mt-3 text-[10px] text-text-muted">
                      <span>Manager: {eq.IndenterName}</span>
                      <span>• Op: {eq.OperatorName}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Publications */}
        {divPublications.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 pb-4 border-b border-border">
              <div className="w-10 h-10 rounded-xl bg-olive-gray text-ivory flex items-center justify-center">
                <BookOpen size={20} />
              </div>
              <div>
                <h2 className="text-xl font-[500] uppercase tracking-tight text-text font-serif">Research Publications</h2>
                <p className="text-xs text-text-muted font-bold tracking-widest uppercase mt-0.5">{divPublications.length} journals</p>
              </div>
            </div>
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
          </div>
        )}

        {/* IP Portfolio */}
        {divIP.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 pb-4 border-b border-border">
              <div className="w-10 h-10 rounded-xl bg-turmeric text-near-black flex items-center justify-center">
                <Lightbulb size={20} />
              </div>
              <div>
                <h2 className="text-xl font-[500] uppercase tracking-tight text-text font-serif">IP Portfolio</h2>
                <p className="text-xs text-text-muted font-bold tracking-widest uppercase mt-0.5">{divIP.length} intellectual property assets</p>
              </div>
            </div>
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
          </div>
        )}
        </>
        )}

      </div>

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
