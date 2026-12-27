import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useData } from '../contexts/DataContext';
import { Card, Badge, StatCard } from '../components/ui/Cards';
import { InsightsStrip } from '../components/viz/InsightsStrip';
import { Button } from '../components/ui/Button';
import {
  Building2, Calendar, FileText, IndianRupee,
  CopyCheck, UserPlus, Users, GraduationCap, ChevronRight,
  Clock, AlertTriangle, Edit,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Dossier, type DossierTab } from '../components/layout/Dossier';
import { LensCard } from '../components/projects/LensCard';
import { MiniNeighborhoodGraph, type NeighborhoodNeighbor } from '../components/viz/MiniNeighborhoodGraph';
import { teamForProject } from '../lib/relations';
import { Skeleton } from '../components/ui/Skeleton';
import { LegacyPanel } from '../components/projects/LegacyPanel';
import { needsLegacyCompletion } from '../lib/projects/legacy';
import { loadProjectFile } from '../lib/projects/projectFileApi';
import { StageGatePanel } from '../components/projects/StageGatePanel';
import { WatchButton } from '../components/home/leaders/WatchButton';
import { friendlyError } from '../lib/errors';
import type { ProjectFile } from '../types/projectFile';
import { parseDate, diffInDays, isWithinMonths } from '../utils/dateUtils';
import { useCanEdit } from '../lib/permissions/canEdit';
import { RequestUpdateButton } from '../components/RequestUpdateButton';
import { useBack } from '../utils/useBack';
import { isActiveProject, isCompletedProject, projectStatusLabel } from '../lib/projects/stage';

const FundsPanel = lazy(() => import('../components/projects/FundsPanel').then((m) => ({ default: m.FundsPanel })));
const MilestonesPanel = lazy(() => import('../components/projects/MilestonesPanel').then((m) => ({ default: m.MilestonesPanel })));
const OutputsPanel = lazy(() => import('../components/projects/OutputsPanel').then((m) => ({ default: m.OutputsPanel })));
const TimelinePanel = lazy(() => import('../components/projects/TimelinePanel').then((m) => ({ default: m.TimelinePanel })));
const MonitoringPanel = lazy(() => import('../components/projects/MonitoringPanel').then((m) => ({ default: m.MonitoringPanel })));
const ChangesPanel = lazy(() => import('../components/projects/ChangesPanel').then((m) => ({ default: m.ChangesPanel })));
const ClosurePanel = lazy(() => import('../components/projects/ClosurePanel').then((m) => ({ default: m.ClosurePanel })));
const PacksPanel = lazy(() => import('../components/projects/PacksPanel').then((m) => ({ default: m.PacksPanel })));
const WorkReportsPanel = lazy(() => import('../components/projects/WorkReportsPanel').then((m) => ({ default: m.WorkReportsPanel })));
const TeamPositionsPanel = lazy(() => import('../components/projects/TeamPositionsPanel').then((m) => ({ default: m.TeamPositionsPanel })));
const ExecutionWorkbenchPanel = lazy(() => import('../components/projects/ExecutionWorkbenchPanel').then((m) => ({ default: m.ExecutionWorkbenchPanel })));
const CommitmentsUcPanel = lazy(() => import('../components/projects/CommitmentsUcPanel').then((m) => ({ default: m.CommitmentsUcPanel })));
const RisksPanel = lazy(() => import('../components/projects/RisksPanel').then((m) => ({ default: m.RisksPanel })));
const ProjectFormModal = lazy(() => import('../components/ProjectFormModal').then((m) => ({ default: m.ProjectFormModal })));

const normalizePersonName = (name?: string | null) =>
  (name ?? '').toLowerCase().replace(/^(dr\.|sh\.|smt\.)\s+/i, '').trim();

export default function ProjectDetail() {
  // A splat, not :id — project ids hold slashes, and links built in SQL do not encode them.
  const id = useParams()['*'];
  const navigate = useNavigate();
  const goBack = useBack('/projects');
  const { projects, projectStaff, phDStudents, staff, divisions, refreshSlice } = useData();
  const { user, hasPermission } = useAuth();
  const canEdit = useCanEdit('projects');
  const [editOpen, setEditOpen] = useState(false);
  const [file, setFile] = useState<ProjectFile | null>(null);
  const [fileError, setFileError] = useState('');
  const [searchParams] = useSearchParams();
  const subParam = searchParams.get('sub');
  const [monitorSub, setMonitorSub] = useState<'reviews' | 'gates' | 'risks' | 'reports'>(() =>
    subParam === 'gates' || subParam === 'risks' || subParam === 'reports' ? subParam : 'reviews',
  );
  const [fundsSub, setFundsSub] = useState<'ledger' | 'commitments' | 'packs'>(() =>
    subParam === 'commitments' || subParam === 'packs' ? subParam : 'ledger',
  );
  const [planSub, setPlanSub] = useState<'milestones' | 'wbs'>(() =>
    subParam === 'wbs' ? subParam : 'milestones',
  );
  const fileReqRef = useRef(0);
  const activeIdRef = useRef(id);

  useEffect(() => {
    setMonitorSub(subParam === 'gates' || subParam === 'risks' || subParam === 'reports' ? subParam : 'reviews');
    setFundsSub(subParam === 'commitments' || subParam === 'packs' ? subParam : 'ledger');
    setPlanSub(subParam === 'wbs' ? subParam : 'milestones');
  }, [id, subParam]);

  const project = projects.find(p => p.ProjectID === id);
  const userId = user?.id ?? null;

  const reloadFile = useCallback(async () => {
    if (id !== activeIdRef.current) return;
    const reqId = ++fileReqRef.current;
    if (!id) {
      setFile(null);
      setFileError('');
      return;
    }
    try {
      const next = await loadProjectFile(id);
      if (reqId !== fileReqRef.current || id !== activeIdRef.current) return;
      setFile(next);
      setFileError('');
    } catch (e) {
      if (reqId !== fileReqRef.current || id !== activeIdRef.current) return;
      setFileError(friendlyError(e));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch when the signed-in user changes (RLS scopes the file)
  }, [id, userId]);
  useEffect(() => {
    activeIdRef.current = id;
    setFile(null);
    setFileError('');
    void reloadFile();
    return () => { fileReqRef.current += 1; };
  }, [reloadFile, id]);

  // --- All hooks must be called unconditionally before any early return ---

  const piRecord = useMemo(() => {
    if (!project) return undefined;
    if (project.piStaffId) {
      const byId = staff.find(s => s.ID === project.piStaffId);
      if (byId) return byId;
    }
    const piName = normalizePersonName(project.PrincipalInvestigator);
    return staff.find(s => normalizePersonName(s.Name) === piName);
  }, [staff, project]);

  // A display hint for which controls to show. The database decides
  // (project_caller_is_pi / project_caller_is_party / project_caller_is_office).
  const myStaffId = useMemo(
    () => staff.find(s =>
      s.user_id === user?.id || (!!user?.email && s.Email?.toLowerCase() === user.email.toLowerCase())
    )?.ID ?? null,
    [staff, user]
  );
  const localIsPi = !!project && !!myStaffId && (project.piStaffId === myStaffId || piRecord?.ID === myStaffId);
  const isPi = file?.callerIsPi ?? localIsPi;
  const isParty = file?.callerIsParty ?? isPi;
  const partyStatusKnown = typeof file?.callerIsParty === 'boolean';
  const isOffice = partyStatusKnown && !isParty && hasPermission(['PME', 'MasterAdmin']);
  const onFileChanged = useCallback(async () => { await Promise.all([reloadFile(), refreshSlice('projects')]); }, [reloadFile, refreshSlice]);

  const projectNo = project?.ProjectNo;
  const hasSiblingWorkPackages = useMemo(
    () => !!projectNo && projects.filter(p => p.ProjectNo === projectNo).length > 1,
    [projects, projectNo]
  );

  const teamStaff = useMemo(() => {
    if (!project) return [];
    const projPi = normalizePersonName(project.PrincipalInvestigator);
    return projectStaff.filter(s => {
      if (s.projectId) return s.projectId === project.ProjectID;
      if (s.ProjectNo !== project.ProjectNo) return false;
      if (hasSiblingWorkPackages && projPi && s.PIName) {
        return normalizePersonName(s.PIName) === projPi;
      }
      return true;
    });
  }, [projectStaff, project, hasSiblingWorkPackages]);

  const scholars = useMemo(() => {
    if (!project) return [];
    const projPi = normalizePersonName(project.PrincipalInvestigator);
    return phDStudents.filter(s => {
      if (s.projectId) return s.projectId === project.ProjectID;
      if (s.ProjectNo !== project.ProjectNo) return false;
      if (hasSiblingWorkPackages && projPi && s.SupervisorName) {
        return normalizePersonName(s.SupervisorName) === projPi;
      }
      return true;
    });
  }, [phDStudents, project, hasSiblingWorkPackages]);

  const teureAlerts = useMemo(() =>
    teamStaff.filter(s => {
      const end = parseDate(s.DateOfProjectDuration);
      return end && isWithinMonths(end, 3);
    }),
    [teamStaff]
  );

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-center">
        <p className="text-text-muted mb-4">Project record not found.</p>
        <Button onClick={() => navigate('/projects')} variant="secondary">Go Back</Button>
      </div>
    );
  }

  let statusVariant: 'success' | 'warning' | 'danger' | 'neutral' | 'info' = 'neutral';
  if (isActiveProject(project)) statusVariant = 'success';
  if (isCompletedProject(project)) statusVariant = 'info';

  const sCost = parseFloat(project.SanctionedCost?.replace(/[^0-9.-]+/g, '') ?? '') || 0;
  const currCost = parseFloat(project.UtilizedAmount?.replace(/[^0-9.-]+/g, '') ?? '') || 0;
  let percentUtilized = sCost > 0 ? Math.round((currCost / sCost) * 100) : 0;
  if (percentUtilized > 100) percentUtilized = 100;

  const division = divisions.find(d => d.divCode === project.DivisionCode);

  const endDate = parseDate(project.CompletioDate);
  const daysLeft = endDate ? diffInDays(endDate, new Date()) : null;

  const phdVariant = (status: string): 'success' | 'info' | 'warning' | 'neutral' => {
    if (status === 'Thesis Submitted') return 'success';
    if (status === 'Ongoing') return 'info';
    if (status === 'Coursework') return 'warning';
    return 'neutral';
  };

  const overview = (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* ── LEFT COLUMN ── */}
        <div className="lg:col-span-1 space-y-6">
          <LensCard project={project} canEdit={isParty || isOffice} onSaved={() => refreshSlice('projects')} />
          {/* Financials */}
          <Card className="border-t-4 border-archive-green flex flex-col pt-6 relative overflow-hidden">
            <div className="z-10">
              <h3 className="text-lg font-[500] text-text flex items-center gap-2 mb-4 font-serif">
                <IndianRupee size={18} className="text-archive-green" />
                Financial Overview
              </h3>
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-text-muted mb-1">Sanctioned Cost</p>
                  <p className="text-2xl font-bold text-text">{project.SanctionedCost || 'TBD'}</p>
                </div>
                <div>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-text-muted">Utilized Amount</span>
                    <span className="font-medium text-text">{percentUtilized}%</span>
                  </div>
                  <div className="w-full bg-border rounded-full h-2">
                    <div
                      className={`h-2 rounded-full transition-all ${percentUtilized > 85 ? 'bg-danger' : 'bg-terracotta'}`}
                      style={{ width: `${percentUtilized}%` }}
                    />
                  </div>
                  <p className="text-sm font-medium text-text mt-1">{project.UtilizedAmount || '₹0.00'}</p>
                </div>
              </div>
              <div className="mt-6 pt-4 border-t border-border space-y-3 text-sm">
                <div className="flex items-start gap-3 text-text-muted">
                  <Building2 size={16} className="mt-0.5 shrink-0" />
                  <div>
                    <span className="block font-medium text-text">Sponsoring Agency</span>
                    <span>{project.SponsorerName}</span>
                  </div>
                </div>
                <div className="flex items-start gap-3 text-text-muted">
                  <CopyCheck size={16} className="mt-0.5 shrink-0" />
                  <div>
                    <span className="block font-medium text-text">Fund Type</span>
                    <span>{project.FundType} ({project.ProjectCategory})</span>
                  </div>
                </div>
                {(project.overheadPct != null || project.gstApplicable || project.mouId) && (
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {project.overheadPct != null && <Badge variant="info">Overhead {project.overheadPct}%</Badge>}
                    {project.gstApplicable && <Badge variant="warning">GST Applicable</Badge>}
                    {project.mouId && <Badge variant="success">MoU Linked</Badge>}
                  </div>
                )}
              </div>
            </div>
          </Card>

          {/* Timeline */}
          <Card>
            <h3 className="text-lg font-[500] text-text flex items-center gap-2 mb-4 font-serif">
              <Calendar size={18} className="text-terracotta" />
              Timeline
            </h3>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between border-b border-border pb-2">
                <span className="text-text-muted">Start Date</span>
                <span className="font-medium text-text font-mono">{project.StartDate || 'N/A'}</span>
              </div>
              <div className="flex justify-between border-b border-border pb-2">
                <span className="text-text-muted">Expected Completion</span>
                <span className={`font-medium font-mono ${daysLeft !== null && daysLeft <= 30 && daysLeft > 0 ? 'text-danger' : 'text-text'}`}>
                  {project.CompletioDate || 'N/A'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-muted">Extension</span>
                <span className="font-medium text-text">{project.Extension || 'None'}</span>
              </div>
            </div>
          </Card>

          {/* Division */}
          {division && (
            <Card>
              <h3 className="text-base font-[500] text-text flex items-center gap-2 mb-3 font-serif">
                <Building2 size={16} className="text-text-muted" />
                Division
              </h3>
              <Link
                to="/divisions"
                className="flex items-center gap-3 p-3 rounded-xl border border-border hover:border-terracotta/40 hover:bg-surface-hover transition-all group"
              >
                <div className="w-10 h-10 rounded-xl bg-terracotta/10 flex items-center justify-center font-semibold text-terracotta text-xs">
                  {division.divCode}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-text group-hover:text-terracotta transition-colors truncate">{division.divName}</div>
                  <div className="text-xs text-text-muted">{division.divCurrentStrength}/{division.divSanctionedstrength} staff</div>
                </div>
                <ChevronRight size={14} className="text-text-muted group-hover:translate-x-1 transition-all" />
              </Link>
            </Card>
          )}
        </div>

        {/* ── RIGHT COLUMN ── */}
        <div className="lg:col-span-2 space-y-6">

          {/* Project Title & PI */}
          <Card>
            <h2 className="text-xl font-[500] text-text mb-3 leading-snug font-serif">{project.ProjectName}</h2>
            <div className="flex items-center gap-4 py-3 border-y border-border">
              <div className="flex items-center gap-2 text-sm text-text">
                <FileText size={16} className="text-terracotta" />
                <span className="text-text-muted">Approval Authority:</span> {project.ApprovalAuthority}
              </div>
            </div>
            <div className="mt-5">
              <h3 className="font-[500] text-text mb-3 flex items-center gap-2 font-serif">
                <UserPlus size={18} className="text-terracotta" />
                Principal Investigator
              </h3>
              {piRecord ? (
                <Link
                  to={`/staff/${piRecord.ID}`}
                  className="flex items-center gap-4 p-4 bg-surface-hover rounded-xl border border-border hover:border-terracotta/40 transition-all group"
                >
                  <div className="w-12 h-12 rounded-full bg-terracotta/10 flex items-center justify-center text-lg font-bold text-terracotta ring-2 ring-border">
                    {piRecord.Name.charAt(0)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-text group-hover:text-terracotta transition-colors">{piRecord.Name}</p>
                    <p className="text-sm text-terracotta mt-0.5">{piRecord.Designation}</p>
                    <p className="text-xs text-text-muted mt-0.5">{piRecord.Email}</p>
                  </div>
                  <ChevronRight size={16} className="text-text-muted group-hover:translate-x-1 transition-all" />
                </Link>
              ) : (
                <div className="flex items-start gap-4 p-4 bg-surface-hover rounded-xl border border-border">
                  <div className="w-12 h-12 rounded-full bg-terracotta/10 flex items-center justify-center text-lg font-bold text-terracotta ring-2 ring-border">
                    {project.PrincipalInvestigator.charAt(0)}
                  </div>
                  <div>
                    <p className="font-bold text-text">{project.PrincipalInvestigator}</p>
                    <p className="text-sm text-terracotta mt-0.5">Principal Investigator (PI)</p>
                    <p className="text-xs text-text-muted mt-1">Division: {project.DivisionCode}</p>
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* Stats */}
          <InsightsStrip cols={3}>
            <StatCard title="Project Staff" value={teamStaff.length} className="bg-surface-hover border-transparent" />
            <StatCard title="PhD Scholars" value={scholars.length} className="bg-surface-hover border-transparent shadow-none" />
            {teureAlerts.length > 0 && (
              <StatCard
                title="Tenure Alerts"
                value={teureAlerts.length}
                valueColor="text-danger"
                className="bg-badge-danger-bg border-danger/30 dark:bg-danger/10 shadow-none"
              />
            )}
          </InsightsStrip>

          {/* Project Staff Roster */}
          <Card className="p-0 overflow-hidden">
            <div className="p-5 border-b border-border bg-surface flex items-center gap-2">
              <Users size={18} className="text-terracotta" />
              <h3 className="text-base font-[500] text-text font-serif">Project Staff Roster ({teamStaff.length})</h3>
            </div>
            {teamStaff.length > 0 ? (
              <div className="divide-y divide-border">
                {teamStaff.map(s => {
                  const endDate = parseDate(s.DateOfProjectDuration);
                  const days = endDate ? diffInDays(endDate, new Date()) : null;
                  const expiringSoon = days !== null && days > 0 && days <= 90;
                  return (
                    <div key={s.id} className={`p-4 hover:bg-surface-hover transition-colors flex items-center justify-between gap-4 ${expiringSoon ? 'bg-badge-danger-bg/50 dark:bg-danger/10' : ''}`}>
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-terracotta/10 flex items-center justify-center font-bold text-sm text-terracotta shrink-0">
                          {s.StaffName.charAt(0)}
                        </div>
                        <div>
                          <div className="font-bold text-sm text-text">{s.StaffName}</div>
                          <div className="text-xs text-text-muted">{s.Designation}</div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[10px] text-text-muted uppercase tracking-wider">Contract ends</div>
                        <div className={`text-xs font-bold font-mono mt-0.5 ${expiringSoon ? 'text-danger' : 'text-text'}`}>
                          {s.DateOfProjectDuration}
                        </div>
                        {expiringSoon && (
                          <div className="flex items-center justify-end gap-1 mt-0.5 text-[10px] text-danger font-bold">
                            <Clock size={10} /> {days}d left
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-8 text-center text-text-muted text-sm">No project staff records found for this grant.</div>
            )}
          </Card>

          <MiniNeighborhoodGraph
            centerLabel={project.ProjectNo || project.ProjectName}
            centerKind="project"
            neighbors={[
              ...(project.DivisionCode ? [{ id: project.DivisionCode, label: project.DivisionCode, kind: 'division' as const, relation: 'Division' }] : []),
              ...teamForProject(project, staff, projectStaff).map<NeighborhoodNeighbor>(m => ({
                id: m.ID,
                label: m.Name,
                kind: 'staff',
                relation: m.Designation || 'Team member',
              })),
            ]}
          />

          {/* PhD Scholars */}
          {scholars.length > 0 && (
            <Card className="p-0 overflow-hidden">
              <div className="p-5 border-b border-border bg-surface flex items-center gap-2">
                <GraduationCap size={18} className="text-archive-green" />
                <h3 className="text-base font-semibold text-text">PhD Scholars ({scholars.length})</h3>
              </div>
              <div className="divide-y divide-border">
                {scholars.map(student => (
                  <div key={student.EnrollmentNo} className="p-4 hover:bg-surface-hover transition-colors">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-text">{student.StudentName}</span>
                          <Badge variant={phdVariant(student.CurrentStatus)}>{student.CurrentStatus}</Badge>
                        </div>
                        <p className="text-xs text-text-muted italic mt-1 truncate max-w-lg">"{student.ThesisTitle}"</p>
                        <div className="flex flex-wrap gap-3 mt-1.5 text-[10px] text-text-muted">
                          <span>Supervisor: {student.SupervisorName}</span>
                          <span>• {student.FellowshipDetails}</span>
                          <span className="font-mono">• {student.EnrollmentNo}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

        </div>
      </div>
  );

  const today = new Date().toISOString().slice(0, 10);
  const fileAlert = fileError ? (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/30 bg-badge-danger-bg px-3 py-2 text-sm text-badge-danger-fg"
    >
      <span>{fileError}</span>
      <Button variant="secondary" size="sm" onClick={() => void reloadFile()}>
        Retry
      </Button>
    </div>
  ) : null;
  const subPillCls = (active: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
      active
        ? 'border-terracotta bg-terracotta/10 text-terracotta'
        : 'border-border bg-surface text-text-muted hover:text-text hover:bg-surface-hover'
    }`;
  const effectiveMonitorSub = monitorSub === 'gates' && project.track !== 'HQ' ? 'reviews' : monitorSub;
  const effectiveFundsSub = fundsSub === 'packs' && !(project.track === 'HQ' && (isOffice || isParty)) ? 'ledger' : fundsSub;
  const tabFallback = <Skeleton className="h-32 w-full" />;
  const tabs: DossierTab[] = [
    { key: 'overview', label: 'Overview', content: overview },
    {
      key: 'team',
      label: 'Team & Positions',
      content: <Suspense fallback={tabFallback}>
        <TeamPositionsPanel
          projectId={project.ProjectID}
          teamStaff={teamStaff}
          canManageTeam={isPi || isOffice || hasPermission(['BD', 'MasterAdmin'])}
          canManagePositions={isOffice || hasPermission(['PME', 'HRAdmin', 'MasterAdmin'])}
        />
      </Suspense>,
    },
    {
      key: 'monitoring',
      label: `Monitoring${file && file.slots.some(s => s.status === 'PENDING' && s.dueDate < today) ? ' •' : ''}`,
      content: (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Monitoring sections">
            <button type="button" role="tab" aria-selected={effectiveMonitorSub === 'reviews'} onClick={() => setMonitorSub('reviews')} className={subPillCls(effectiveMonitorSub === 'reviews')}>
              Reviews &amp; Slots
            </button>
            {project.track === 'HQ' && (
              <button type="button" role="tab" aria-selected={effectiveMonitorSub === 'gates'} onClick={() => setMonitorSub('gates')} className={subPillCls(effectiveMonitorSub === 'gates')}>
                Stage Gates
              </button>
            )}
            <button type="button" role="tab" aria-selected={effectiveMonitorSub === 'risks'} onClick={() => setMonitorSub('risks')} className={subPillCls(effectiveMonitorSub === 'risks')}>
              Risks &amp; Issues
            </button>
            <button type="button" role="tab" aria-selected={effectiveMonitorSub === 'reports'} onClick={() => setMonitorSub('reports')} className={subPillCls(effectiveMonitorSub === 'reports')}>
              Work Reports
            </button>
          </div>
          <Suspense fallback={tabFallback}>
            {fileAlert}
            {effectiveMonitorSub === 'reviews' && file && (
              <MonitoringPanel project={project} file={file} isOffice={isOffice} isParty={isParty}
                canCall={!isParty && partyStatusKnown && hasPermission(['Director', 'PME', 'MasterAdmin'])}
                onChanged={onFileChanged} />
            )}
            {effectiveMonitorSub === 'gates' && project.track === 'HQ' && (
              <StageGatePanel project={project} canRecord={isOffice || isParty} onChanged={onFileChanged} />
            )}
            {effectiveMonitorSub === 'risks' && (
              <RisksPanel projectId={project.ProjectID} canEdit={isParty || isOffice || hasPermission(['BD', 'Director', 'MasterAdmin'])} />
            )}
            {effectiveMonitorSub === 'reports' && (
              <WorkReportsPanel
                projectId={project.ProjectID}
                canReview={isPi || isOffice || hasPermission(['Director', 'HOD', 'DivisionHead'])}
              />
            )}
          </Suspense>
        </div>
      ),
    },
    {
      key: 'funds', label: 'Funds',
      content: (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Funds sections">
            <button type="button" role="tab" aria-selected={effectiveFundsSub === 'ledger'} onClick={() => setFundsSub('ledger')} className={subPillCls(effectiveFundsSub === 'ledger')}>
              Ledger &amp; Receipts
            </button>
            <button type="button" role="tab" aria-selected={effectiveFundsSub === 'commitments'} onClick={() => setFundsSub('commitments')} className={subPillCls(effectiveFundsSub === 'commitments')}>
              Commitments &amp; UC/SE
            </button>
            {project.track === 'HQ' && (isOffice || isParty) && (
              <button type="button" role="tab" aria-selected={effectiveFundsSub === 'packs'} onClick={() => setFundsSub('packs')} className={subPillCls(effectiveFundsSub === 'packs')}>
                HQ Paper Packs
              </button>
            )}
          </div>
          <Suspense fallback={tabFallback}>
            {fileAlert}
            {effectiveFundsSub === 'ledger' && isOffice && needsLegacyCompletion(project) && <LegacyPanel project={project} onChanged={onFileChanged} />}
            {effectiveFundsSub === 'ledger' && file && <FundsPanel project={project} file={file} isOffice={isOffice} onChanged={onFileChanged} />}
            {effectiveFundsSub === 'commitments' && file && (
              <CommitmentsUcPanel
                project={project}
                file={file}
                canCreateCommitment={isPi || isOffice || hasPermission(['FinanceAdmin', 'MasterAdmin'])}
              />
            )}
            {effectiveFundsSub === 'packs' && file && project.track === 'HQ' && (isOffice || isParty) && <PacksPanel project={project} file={file} />}
          </Suspense>
        </div>
      ),
    },
    {
      key: 'milestones',
      label: `Plan & Tasks${file && file.milestones.length > 0 ? ` (${file.milestones.length})` : ''}`,
      content: (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Plan sections">
            <button type="button" role="tab" aria-selected={planSub === 'milestones'} onClick={() => setPlanSub('milestones')} className={subPillCls(planSub === 'milestones')}>
              Milestones
            </button>
            <button type="button" role="tab" aria-selected={planSub === 'wbs'} onClick={() => setPlanSub('wbs')} className={subPillCls(planSub === 'wbs')}>
              WBS, Tasks &amp; Deliverables
            </button>
          </div>
          <Suspense fallback={tabFallback}>
            {fileAlert}
            {planSub === 'milestones' && file && (
              <MilestonesPanel project={project} startDate={/^\d{4}-\d{2}-\d{2}$/.test(project.StartDate) ? project.StartDate : null}
                milestones={file.milestones} isOffice={isOffice} isParty={isParty} onChanged={onFileChanged} />
            )}
            {planSub === 'wbs' && (
              <ExecutionWorkbenchPanel
                projectId={project.ProjectID}
                projectStart={/^\d{4}-\d{2}-\d{2}$/.test(project.StartDate) ? project.StartDate : null}
                projectEnd={/^\d{4}-\d{2}-\d{2}$/.test(project.CompletioDate) ? project.CompletioDate : null}
                milestones={file?.milestones ?? []}
                canEdit={isParty || isOffice || hasPermission(['BD', 'MasterAdmin'])}
                canAcceptDeliverables={isOffice || hasPermission(['BD', 'Director', 'MasterAdmin'])}
              />
            )}
          </Suspense>
        </div>
      ),
    },
    {
      key: 'changes',
      label: `Changes${file && file.changes.some(c => c.status === 'SUBMITTED' || c.status === 'UNDER_REVIEW' || c.status === 'RETURNED') ? ' •' : ''}`,
      content: <Suspense fallback={tabFallback}>
        {fileAlert}
        {file && project.track === 'HQ' && (isOffice || isParty) && <PacksPanel project={project} file={file} changesOnly />}
        {file && (
          <ChangesPanel project={project} file={file} isPi={isPi} isOffice={isOffice}
            userId={user?.id ?? null} roles={user?.activeRole ? [user.activeRole] : []} onChanged={onFileChanged} />
        )}
      </Suspense>,
    },
    {
      key: 'closure', label: 'Closure',
      content: <Suspense fallback={tabFallback}>
        {fileAlert}
        {file && <ClosurePanel project={project} file={file} isPi={isPi} isOffice={isOffice} roles={user?.activeRole ? [user.activeRole] : []} onChanged={onFileChanged} />}
      </Suspense>,
    },
    {
      key: 'outputs', label: 'Outputs',
      content: <Suspense fallback={tabFallback}>
        {fileAlert}
        <OutputsPanel project={project} canLink={isOffice || isParty || hasPermission(['PME'])} />
      </Suspense>,
    },
    {
      key: 'timeline', label: 'Timeline',
      content: <Suspense fallback={tabFallback}>
        {fileAlert}
        {file && <TimelinePanel events={file.events} documents={file.documents} />}
      </Suspense>,
    },
  ];

  return (
    <>
      <Dossier
        kicker="Project"
        title={project.ProjectNo}
        subtitle={
          <span className="flex items-center gap-2 flex-wrap">
            <Badge variant={statusVariant}>{projectStatusLabel(project)}</Badge>
            {daysLeft !== null && daysLeft > 0 && daysLeft <= 30 && (
              <Badge variant="danger" className="flex items-center gap-1">
                <AlertTriangle size={10} /> {daysLeft}d left
              </Badge>
            )}
            <span className="truncate">{project.ProjectName}</span>
          </span>
        }
        onBack={goBack}
        askAbout={{ type: 'project', id: project.ProjectID }}
        actions={<>
          <WatchButton tag="PROJECT" subjectType="project" subjectId={project.ProjectID} title={`${project.ProjectNo} ${project.ProjectName}`} />
          <RequestUpdateButton
            domain="projects"
            recordRef={project.ProjectID}
            divisionCode={project.DivisionCode || null}
            record={project}
            defaultTitle={`Update project ${project.ProjectNo}`}
          />
          {canEdit && (
            <button
              onClick={() => setEditOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-surface border border-border rounded-lg text-sm font-medium text-text hover:bg-surface-hover transition-colors"
            >
              <Edit size={14} /> Edit Project
            </button>
          )}
        </>}
        tabs={tabs}
        timeline={{ entityType: 'project', entityId: project.ProjectID }}
      />
      {canEdit && editOpen && (
        <Suspense fallback={null}>
          <ProjectFormModal isOpen={editOpen} onClose={() => setEditOpen(false)} project={project} />
        </Suspense>
      )}
    </>
  );
}
