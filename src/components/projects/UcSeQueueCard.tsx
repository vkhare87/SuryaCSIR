import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileCheck2, FileDown } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { rupees } from '../../lib/projects/heads';
import { friendlyError } from '../../lib/errors';
import { advanceProjectUcSe, fetchAllUcSe, type ProjectUcSe } from '../../lib/projects/workbenchApi';

interface UcSeQueueCardProps {
  id?: string;
  compact?: boolean;
  defaultFilter?: 'actionable' | 'all';
  onChanged?: () => void;
}

const STATUS_VARIANT: Record<ProjectUcSe['status'], 'neutral' | 'warning' | 'success' | 'info'> = {
  DRAFT: 'neutral',
  PME_VERIFIED: 'warning',
  FINANCE_VERIFIED: 'info',
  DIRECTOR_SIGNED: 'success',
  SENT_TO_SPONSOR: 'success',
};

export function UcSeQueueCard({ id, compact = false, defaultFilter = 'actionable', onChanged }: UcSeQueueCardProps) {
  const { hasPermission } = useAuth();
  const { projects } = useData();
  const { push } = useToast();

  const canPme = hasPermission(['PME', 'MasterAdmin']);
  const canFinance = hasPermission(['FinanceAdmin', 'MasterAdmin']);
  const canDirector = hasPermission(['Director', 'MasterAdmin']);
  const canSend = hasPermission(['PME', 'BD', 'MasterAdmin']);

  const [rows, setRows] = useState<ProjectUcSe[]>([]);
  const [filter, setFilter] = useState<'actionable' | 'all'>(defaultFilter);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await fetchAllUcSe());
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.ProjectID, p])), [projects]);

  const isActionable = useCallback((u: ProjectUcSe) => (
    (u.status === 'DRAFT' && canPme)
    || (u.status === 'PME_VERIFIED' && canFinance)
    || (u.status === 'FINANCE_VERIFIED' && canDirector)
    || (u.status === 'DIRECTOR_SIGNED' && canSend)
  ), [canPme, canFinance, canDirector, canSend]);

  const actionableRows = useMemo(() => rows.filter(isActionable), [rows, isActionable]);
  const visible = filter === 'actionable' ? actionableRows : rows;

  const act = async (recId: string, action: 'PME_VERIFY' | 'FINANCE_VERIFY' | 'DIRECTOR_SIGN' | 'MARK_SENT' | 'RETURN') => {
    setBusyId(recId);
    try {
      await advanceProjectUcSe(recId, action, action === 'RETURN' ? 'Returned for revision' : '');
      push(`UC/SE updated (${action.replace(/_/g, ' ').toLowerCase()})`, 'success');
      await load();
      onChanged?.();
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const downloadPdf = async (rec: ProjectUcSe) => {
    const project = projectById.get(rec.project_id);
    if (!project) return;
    setBusyId(rec.id);
    try {
      const [{ pdf }, { UcSePdf }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('./UcSePdf'),
      ]);
      const blob = await pdf(<UcSePdf project={project} record={rec} />).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.ProjectNo}_${rec.kind}_${rec.fiscal_year}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  if (compact && !loading && actionableRows.length === 0) return null;

  return (
    <Card id={id} className="p-0 overflow-hidden">
      <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileCheck2 size={16} className="text-terracotta" />
          <h2 className="text-base font-semibold text-text uppercase tracking-wide">
            UC / SE Verification Queue
          </h2>
          <Badge variant={actionableRows.length > 0 ? 'warning' : 'neutral'}>
            {actionableRows.length} actionable
          </Badge>
        </div>
        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setFilter('actionable')}
            className={`px-2.5 py-1 rounded-md font-medium ${filter === 'actionable' ? 'bg-surface-hover text-text' : 'text-text-muted hover:text-text'}`}
          >
            Actionable ({actionableRows.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-2.5 py-1 rounded-md font-medium ${filter === 'all' ? 'bg-surface-hover text-text' : 'text-text-muted hover:text-text'}`}
          >
            All ({rows.length})
          </button>
        </div>
      </div>

      {loading ? (
        <p className="px-6 py-6 text-xs text-text-muted">Loading UC/SE queue…</p>
      ) : visible.length === 0 ? (
        <p className="px-6 py-6 text-xs text-text-muted italic">
          {filter === 'actionable' ? 'No UC/SE documents awaiting your action right now.' : 'No UC/SE documents generated yet.'}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {visible.map((u) => {
            const proj = projectById.get(u.project_id);
            const busy = busyId === u.id;
            return (
              <li key={u.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="min-w-0 flex-1">
                  <Link
                    to={`/projects/${encodeURIComponent(u.project_id)}?tab=funds&sub=commitments`}
                    className="font-medium text-text hover:underline block truncate"
                  >
                    {proj ? `${proj.ProjectNo} — ${proj.ProjectName}` : u.project_id}
                  </Link>
                  <p className="text-xs text-text-muted font-mono">
                    {u.kind.replace(/_/g, ' ')} · FY {u.fiscal_year} · Open {rupees(u.opening_balance)} · Exp {rupees(u.expenditure)} · Close {rupees(u.closing_balance)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <Badge variant={STATUS_VARIANT[u.status]}>{u.status}</Badge>
                  {proj && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void downloadPdf(u)}>
                      <FileDown size={13} className="mr-1" /> PDF
                    </Button>
                  )}
                  {u.status === 'DRAFT' && canPme && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(u.id, 'PME_VERIFY')}>
                      PME Verify
                    </Button>
                  )}
                  {u.status === 'PME_VERIFIED' && canFinance && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(u.id, 'FINANCE_VERIFY')}>
                      Finance Verify
                    </Button>
                  )}
                  {u.status === 'PME_VERIFIED' && (canFinance || canPme) && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(u.id, 'RETURN')}>
                      Return
                    </Button>
                  )}
                  {u.status === 'FINANCE_VERIFIED' && canDirector && (
                    <Button size="sm" disabled={busy} onClick={() => void act(u.id, 'DIRECTOR_SIGN')}>
                      Director Sign
                    </Button>
                  )}
                  {u.status === 'FINANCE_VERIFIED' && (canDirector || canFinance) && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(u.id, 'RETURN')}>
                      Return
                    </Button>
                  )}
                  {u.status === 'DIRECTOR_SIGNED' && canSend && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(u.id, 'MARK_SENT')}>
                      Mark Sent
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
