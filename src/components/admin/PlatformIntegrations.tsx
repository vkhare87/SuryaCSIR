import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ban, Play, RefreshCw, RotateCcw } from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Card, Badge } from '../ui/Cards';
import { Button } from '../ui/Button';
import { DataTable, type Column } from '../ui/DataTable';
import { EmptyState } from '../ui/EmptyState';
import { fetchServerPage } from '../../lib/data/serverPage';
import { friendlyError } from '../../lib/errors';

interface IntegrationRow {
  id: string;
  source_system: string;
  entity_type: string;
  external_id: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'APPLIED' | 'FAILED' | 'IGNORED';
  error_message: string | null;
  retry_count: number;
  lab_code: string;
  received_at: string;
  last_attempted_at: string | null;
  processed_at: string | null;
}

const SOURCES = ['PRAVESH', 'AHEAD_PLUS', 'EHRMS', 'PFMS', 'CPS', 'AMS', 'IRINS'] as const;
const STATUSES = ['PENDING', 'FAILED', 'APPLIED', 'IGNORED'] as const;
const PAGE_SIZE = 20;

const STATUS_VARIANT: Record<IntegrationRow['status'], 'warning' | 'danger' | 'success' | 'neutral'> = {
  PENDING: 'warning',
  FAILED: 'danger',
  APPLIED: 'success',
  IGNORED: 'neutral',
};

export function PlatformIntegrations() {
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const canReconcile = hasPermission(['MasterAdmin', 'SystemAdmin']);
  const canRetry = hasPermission(['MasterAdmin', 'SystemAdmin', 'HRAdmin', 'PME']);

  const [rows, setRows] = useState<IntegrationRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [sourceFilter, setSourceFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [counts, setCounts] = useState<Record<IntegrationRow['status'], number>>({
    PENDING: 0,
    FAILED: 0,
    APPLIED: 0,
    IGNORED: 0,
  });
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const reload = useCallback(() => setReloadTick((t) => t + 1), []);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let cancelled = false;
    let q = client
      .from('integration_inbox')
      .select('*', { count: 'exact' })
      .order('received_at', { ascending: false })
      .order('id', { ascending: true });
    if (sourceFilter) q = q.eq('source_system', sourceFilter);
    if (statusFilter) q = q.eq('status', statusFilter);

    void fetchServerPage<IntegrationRow>(q, { page, pageSize: PAGE_SIZE }).then((res) => {
      if (cancelled) return;
      if (res.error) {
        setError(friendlyError(res.error));
        setRows([]);
        setTotalCount(0);
        return;
      }
      setError('');
      setRows(res.rows);
      setTotalCount(res.totalCount);
    });
    return () => { cancelled = true; };
  }, [page, sourceFilter, statusFilter, reloadTick]);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let cancelled = false;
    void Promise.all(
      STATUSES.map((s) =>
        client
          .from('integration_inbox')
          .select('id', { count: 'exact', head: true })
          .eq('status', s),
      ),
    ).then((results) => {
      if (cancelled) return;
      setCounts({
        PENDING: results[0].count ?? 0,
        FAILED: results[1].count ?? 0,
        APPLIED: results[2].count ?? 0,
        IGNORED: results[3].count ?? 0,
      });
    });
    return () => { cancelled = true; };
  }, [reloadTick]);

  const handleRunReconcile = async () => {
    if (!supabase) return;
    setReconciling(true);
    try {
      const { data, error: err } = await supabase.rpc('integration_reconcile_batch', {
        p_source_system: sourceFilter || null,
        p_limit: 100,
      });
      if (err) throw err;
      const summary = (data ?? {}) as { processed?: number; applied?: number; failed?: number };
      push(
        `Reconciled ${summary.processed ?? 0} record(s): ${summary.applied ?? 0} applied, ${summary.failed ?? 0} failed`,
        (summary.failed ?? 0) > 0 ? 'warning' : 'success',
      );
      reload();
    } catch (e) {
      push(friendlyError(e, 'Could not run reconciliation'), 'error');
    } finally {
      setReconciling(false);
    }
  };

  const handleRetry = useCallback(async (id: string) => {
    if (!supabase) return;
    setBusyId(id);
    try {
      const { error: err } = await supabase.rpc('integration_retry_entry', { p_id: id });
      if (err) throw err;
      push('Record queued for retry', 'success');
      reload();
    } catch (e) {
      push(friendlyError(e, 'Could not retry record'), 'error');
    } finally {
      setBusyId(null);
    }
  }, [push, reload]);

  const handleIgnore = useCallback(async (id: string) => {
    if (!supabase) return;
    setBusyId(id);
    try {
      const { error: err } = await supabase.rpc('integration_mark_result', {
        p_id: id,
        p_status: 'IGNORED',
        p_error_message: 'Ignored via Control Plane',
      });
      if (err) throw err;
      push('Record marked ignored', 'info');
      reload();
    } catch (e) {
      push(friendlyError(e, 'Could not ignore record'), 'error');
    } finally {
      setBusyId(null);
    }
  }, [push, reload]);

  const columns = useMemo<Column<IntegrationRow>[]>(() => [
    {
      header: 'Source & Entity',
      id: 'source',
      sortable: false,
      cell: (r) => (
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <Badge variant="info">{r.source_system}</Badge>
            <span className="text-xs font-medium text-text">{r.entity_type}</span>
            <span className="text-[11px] font-mono text-text-muted">{r.lab_code}</span>
          </div>
          <div className="text-xs font-mono text-text-muted truncate">{r.external_id}</div>
        </div>
      ),
    },
    {
      header: 'Status',
      id: 'status',
      sortable: false,
      cell: (r) => (
        <div className="space-y-1">
          <Badge variant={STATUS_VARIANT[r.status]}>{r.status}</Badge>
          {r.error_message && (
            <p className="text-[11px] text-danger max-w-xs break-words">{r.error_message}</p>
          )}
        </div>
      ),
    },
    {
      header: 'Retries',
      id: 'retry_count',
      sortable: false,
      cell: (r) => <span className="font-mono text-xs text-text-muted">{r.retry_count}</span>,
    },
    {
      header: 'Received',
      id: 'received_at',
      sortable: false,
      cell: (r) => (
        <span className="text-xs text-text-muted whitespace-nowrap">
          {new Date(r.received_at).toLocaleString('en-IN')}
        </span>
      ),
    },
    {
      header: 'Actions',
      id: 'actions',
      sortable: false,
      cell: (r) => (
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          {canRetry && (r.status === 'FAILED' || r.status === 'IGNORED') && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busyId === r.id}
              onClick={() => void handleRetry(r.id)}
            >
              <RotateCcw size={12} className="mr-1" aria-hidden="true" /> Retry
            </Button>
          )}
          {canReconcile && r.status === 'FAILED' && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busyId === r.id}
              onClick={() => void handleIgnore(r.id)}
            >
              <Ban size={12} className="mr-1" aria-hidden="true" /> Ignore
            </Button>
          )}
        </div>
      ),
    },
  ], [busyId, canReconcile, canRetry, handleIgnore, handleRetry]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {STATUSES.map((s) => (
          <Card key={s} className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">{s}</div>
            <div className="mt-1 text-2xl font-mono font-semibold text-text tabular-nums">{counts[s]}</div>
          </Card>
        ))}
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">
              Integration Inbox &amp; Dead-Letter Queue
            </h2>
            <p className="text-xs text-text-muted">
              Staged institutional feed records from Pravesh, AHEAD+, eHRMS, PFMS, CPS, AMS, and IRINS.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by source system"
              value={sourceFilter}
              onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}
              className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
            >
              <option value="">All sources</option>
              {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select
              aria-label="Filter by integration status"
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
            >
              <option value="">All statuses</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <Button size="sm" variant="secondary" onClick={reload}>
              <RefreshCw size={13} className="mr-1" aria-hidden="true" /> Refresh
            </Button>
            {canReconcile && (
              <Button size="sm" isLoading={reconciling} onClick={() => void handleRunReconcile()}>
                <Play size={13} className="mr-1" aria-hidden="true" /> Run Reconciliation
              </Button>
            )}
          </div>
        </div>

        {error ? (
          <EmptyState variant="error" title="Could not load integration inbox" description={error} />
        ) : (
          <DataTable<IntegrationRow>
            data={rows}
            columns={columns}
            keyExtractor={(r) => r.id}
            itemsPerPage={PAGE_SIZE}
            renderExpanded={(r) => (
              <pre className="text-[11px] font-mono text-text-muted bg-surface-hover rounded-lg p-3 overflow-x-auto">
                {JSON.stringify(r.payload, null, 2)}
              </pre>
            )}
            serverPagination={{
              totalCount,
              page,
              pageSize: PAGE_SIZE,
              onPageChange: setPage,
            }}
          />
        )}
      </Card>
    </div>
  );
}
