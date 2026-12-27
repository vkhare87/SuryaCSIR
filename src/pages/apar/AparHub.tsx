import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, ClipboardCheck, Download, FileCheck2, ShieldAlert, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { Skeleton } from '../../components/ui/Skeleton';
import { AparSlaPill, AparStatusBadge } from '../../components/apar/AparStatusBadge';
import {
  createOrGetAparReport,
  fetchAllVisibleAparReports,
  fetchAparBundle,
  fetchAparCycles,
  fetchMyPendingRevoReportIds,
  fetchMyPendingRoReportIds,
  type AparCycleOption,
} from '../../lib/apar/api';
import { CADRE_LABEL, detectCadreFromGroup } from '../../lib/apar/scoring';
import { downloadAparPdf } from '../../lib/apar/downloadPdf';
import { friendlyError } from '../../lib/errors';
import type { AparReport } from '../../types/apar';

export default function AparHub() {
  const { user, hasPermission } = useAuth();
  const { currentStaff } = useData();
  const { push } = useToast();
  const navigate = useNavigate();

  const [cycles, setCycles] = useState<AparCycleOption[]>([]);
  const [reports, setReports] = useState<AparReport[]>([]);
  const [myPendingRoIds, setMyPendingRoIds] = useState<Set<string>>(() => new Set());
  const [myPendingRevoIds, setMyPendingRevoIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const uid = user?.id ?? '';
      const [c, r, roIds, revoIds] = await Promise.all([
        fetchAparCycles(),
        fetchAllVisibleAparReports(),
        fetchMyPendingRoReportIds(uid),
        fetchMyPendingRevoReportIds(uid),
      ]);
      setCycles(c);
      setReports(r);
      setMyPendingRoIds(new Set(roIds));
      setMyPendingRevoIds(new Set(revoIds));
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCycle = useMemo(
    () => cycles.find((c) => c.status === 'OPEN') ?? cycles[0] ?? null,
    [cycles],
  );

  const myCadre = useMemo(() => detectCadreFromGroup(currentStaff?.Group), [currentStaff?.Group]);

  const myReports = useMemo(
    () => reports.filter((r) => (user?.id && r.employee_user_id === user.id) || (currentStaff?.ID && r.staff_id === currentStaff.ID)),
    [reports, user?.id, currentStaff?.ID],
  );

  const myActiveReport = useMemo(
    () => (openCycle ? myReports.find((r) => r.cycle_id === openCycle.id) : myReports[0]) ?? null,
    [myReports, openCycle],
  );

  const pendingRo = useMemo(
    () => reports.filter((r) => r.status === 'SUBMITTED_TO_RO' && myPendingRoIds.has(r.id)),
    [reports, myPendingRoIds],
  );

  const pendingRevo = useMemo(
    () => reports.filter((r) => r.status === 'SUBMITTED_TO_REVO' && myPendingRevoIds.has(r.id)),
    [reports, myPendingRevoIds],
  );

  const pendingHead = useMemo(
    () => reports.filter((r) => r.status === 'HEAD_OF_LAB_REVIEW' || r.status === 'REPRESENTATION_FILED'),
    [reports],
  );

  const isDirectorOrMaster = hasPermission(['Director', 'MasterAdmin']);
  const isHrAdminView = hasPermission(['HRAdmin', 'Director', 'MasterAdmin']);

  const handleStartOrContinue = async () => {
    if (!openCycle) return;
    setBusyId('start');
    try {
      const id = myActiveReport?.id ?? await createOrGetAparReport(openCycle.id, currentStaff?.ID ?? null);
      if (myActiveReport && myActiveReport.status !== 'DRAFT') {
        navigate(`/apar/${id}`);
      } else {
        navigate(`/apar/${id}/edit`);
      }
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadPdf = async (reportId: string) => {
    setBusyId(reportId);
    try {
      const bundle = await fetchAparBundle(reportId);
      await downloadAparPdf(bundle);
      push('Filled APAR PDF generated for download.', 'success');
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-medium text-text flex items-center gap-2">
            <FileCheck2 className="text-terracotta" size={24} />
            Staff APAR (Group I – III)
          </h1>
          <p className="text-sm text-text-muted mt-1">
            2-tier annual appraisal for Group III (Technical Officer), Group II (Technical Support), and Group I (Support Staff) — Reporting Officer (30-day window, manual forward only) → Reviewing Officer.
          </p>
        </div>
        {isHrAdminView && (
          <Link to="/apar/admin">
            <Button variant="secondary" size="sm">
              <Users size={15} className="mr-1.5" />
              HR APAR Register
            </Button>
          </Link>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-badge-danger-fg/30 bg-badge-danger-bg px-4 py-3 text-sm text-badge-danger-fg">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {openCycle ? (
        <Card className="p-4 flex flex-wrap items-center justify-between gap-3 bg-surface-raised">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">Active Appraisal Cycle</p>
            <p className="text-base font-medium text-text">{openCycle.name}</p>
            <p className="text-xs text-text-muted font-mono">
              {openCycle.start_date} – {openCycle.end_date}
            </p>
          </div>
          <Badge variant={openCycle.status === 'OPEN' ? 'success' : 'neutral'}>{openCycle.status}</Badge>
        </Card>
      ) : (
        <Card className="p-4 text-sm text-text-muted">
          No appraisal cycle is currently configured. HR Admin can open a cycle in Performance Management.
        </Card>
      )}

      {/* My APAR */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-serif font-medium text-text">My APAR</h2>
            <p className="text-xs text-text-muted mt-0.5">
              {myActiveReport
                ? `${CADRE_LABEL[myActiveReport.cadre_group]} · Staff ID ${myActiveReport.staff_id}`
                : myCadre
                  ? `Detected cadre: ${CADRE_LABEL[myCadre]}`
                  : 'Group I–III staff can start or download their filled APAR proforma here.'}
            </p>
          </div>
          {myActiveReport && (
            <div className="flex flex-wrap items-center gap-2">
              <AparStatusBadge status={myActiveReport.status} />
              {myActiveReport.status === 'SUBMITTED_TO_RO' && (
                <AparSlaPill dueAt={myActiveReport.ro_due_at} labelPrefix="RO window" />
              )}
              {myActiveReport.status === 'SUBMITTED_TO_REVO' && (
                <AparSlaPill dueAt={myActiveReport.revo_due_at} labelPrefix="RevO window" />
              )}
              {myActiveReport.status === 'COMMUNICATED' && (
                <AparSlaPill dueAt={myActiveReport.representation_due_at} labelPrefix="Rep. window" />
              )}
            </div>
          )}
        </div>

        {(myCadre || myActiveReport) ? (
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-border">
            <Button
              disabled={!openCycle || busyId === 'start'}
              isLoading={busyId === 'start'}
              onClick={() => void handleStartOrContinue()}
            >
              {myActiveReport
                ? myActiveReport.status === 'DRAFT' ? 'Continue APAR' : 'Open APAR'
                : 'Start APAR'}
              <ArrowRight size={15} className="ml-1.5" />
            </Button>
            {myActiveReport && (
              <Button
                variant="secondary"
                disabled={busyId === myActiveReport.id}
                isLoading={busyId === myActiveReport.id}
                onClick={() => void handleDownloadPdf(myActiveReport.id)}
              >
                <Download size={15} className="mr-1.5" />
                Download Filled PDF
              </Button>
            )}
          </div>
        ) : (
          <p className="text-xs text-text-muted border-t border-border pt-3">
            Your staff record is not mapped to Group I, II, or III (scientists use{' '}
            <Link to="/pms" className="text-terracotta hover:underline">Performance Management</Link>).
          </p>
        )}
      </Card>

      {/* Pending Reporting Officer Markings */}
      {pendingRo.length > 0 && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-serif font-medium text-text flex items-center gap-2">
              <ClipboardCheck size={17} className="text-terracotta" />
              Pending Reporting Officer Markings
            </h2>
            <Badge variant="warning">{pendingRo.length}</Badge>
          </div>
          <p className="text-xs text-text-muted">
            30-day marking window is tracked below. There is no automatic escalation — forward manually via HR only if required.
          </p>
          <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
            {pendingRo.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-surface hover:bg-surface-hover">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">
                    Staff ID {r.staff_id} · {CADRE_LABEL[r.cadre_group]}
                  </p>
                  <p className="text-xs text-text-muted font-mono">
                    {r.period_from ?? '—'} to {r.period_to ?? '—'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AparSlaPill dueAt={r.ro_due_at} labelPrefix="RO window" />
                  <AparStatusBadge status={r.status} />
                  <Link to={`/apar/${r.id}`}>
                    <Button size="sm" variant="secondary">Review & Mark</Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Pending Reviewing Officer Markings */}
      {pendingRevo.length > 0 && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-serif font-medium text-text">Pending Reviewing Officer Markings</h2>
            <Badge variant="info">{pendingRevo.length}</Badge>
          </div>
          <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
            {pendingRevo.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-surface hover:bg-surface-hover">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">
                    Staff ID {r.staff_id} · {CADRE_LABEL[r.cadre_group]}
                  </p>
                  <p className="text-xs text-text-muted font-mono">
                    RO score: {r.ro_total_100 ?? '—'}/100 ({r.ro_grade_code ?? '—'})
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AparSlaPill dueAt={r.revo_due_at} labelPrefix="RevO window" />
                  <Link to={`/apar/${r.id}`}>
                    <Button size="sm" variant="secondary">Open Review</Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Head of Institute Queue */}
      {isDirectorOrMaster && pendingHead.length > 0 && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-serif font-medium text-text flex items-center gap-2">
              <ShieldAlert size={17} className="text-danger" />
              Head of Institute Decisions
            </h2>
            <Badge variant="danger">{pendingHead.length}</Badge>
          </div>
          <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
            {pendingHead.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-surface hover:bg-surface-hover">
                <div>
                  <p className="text-sm font-medium text-text">
                    Staff ID {r.staff_id} · {CADRE_LABEL[r.cadre_group]}
                  </p>
                  <p className="text-xs text-text-muted">
                    {r.status === 'REPRESENTATION_FILED'
                      ? 'Employee representation filed (4-week window)'
                      : 'Difference of opinion between RO and RevO'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <AparStatusBadge status={r.status} />
                  <Link to={`/apar/${r.id}`}>
                    <Button size="sm">Record Decision</Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Past / other visible APARs */}
      {myReports.length > 1 && (
        <Card className="p-5 space-y-3">
          <h2 className="text-base font-serif font-medium text-text">My APAR History</h2>
          <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
            {myReports.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-surface">
                <div>
                  <p className="text-sm font-medium text-text">{CADRE_LABEL[r.cadre_group]}</p>
                  <p className="text-xs text-text-muted font-mono">
                    {r.period_from ?? '—'} – {r.period_to ?? '—'}
                    {r.final_total_100 !== null ? ` · Final ${r.final_total_100}/100` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <AparStatusBadge status={r.status} />
                  <Link to={`/apar/${r.id}`}>
                    <Button size="sm" variant="ghost">View</Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
