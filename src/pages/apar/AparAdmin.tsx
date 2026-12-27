import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck, Download, FilePlus2, RefreshCw, Search, Send, Settings2, Users } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card, StatCard } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { Skeleton } from '../../components/ui/Skeleton';
import { StaffMultiPicker, StaffSinglePicker } from '../../components/ui/StaffPicker';
import { AparSlaPill, AparStatusBadge } from '../../components/apar/AparStatusBadge';
import {
  bulkCommunicateAparReports,
  bulkFinalizeExpiredAparReports,
  bulkInitAparMappings,
  bulkInitiateAparReports,
  createOrGetAparReport,
  fetchAparCycles,
  fetchAparMappings,
  fetchAparReportsForCycle,
  hrForwardAparToRevo,
  saveAparMapping,
  type AparCycleOption,
} from '../../lib/apar/api';
import { CADRE_LABEL, daysRemaining } from '../../lib/apar/scoring';
import { friendlyError } from '../../lib/errors';
import type { AparCadreGroup, AparOfficerMapping, AparReport } from '../../types/apar';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

export default function AparAdmin() {
  const { staff } = useData();
  const { push } = useToast();

  const [cycles, setCycles] = useState<AparCycleOption[]>([]);
  const [cycleId, setCycleId] = useState<string>('');
  const [mappings, setMappings] = useState<AparOfficerMapping[]>([]);
  const [reports, setReports] = useState<AparReport[]>([]);
  const [search, setSearch] = useState('');
  const [cadreFilter, setCadreFilter] = useState<'ALL' | AparCadreGroup>('ALL');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState<AparOfficerMapping | null>(null);
  const [editCadre, setEditCadre] = useState<AparCadreGroup>('GROUP_III');
  const [editRos, setEditRos] = useState<string[]>([]);
  const [editRevo, setEditRevo] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const [forwarding, setForwarding] = useState<AparReport | null>(null);
  const [forwardReason, setForwardReason] = useState('');

  const staffById = useMemo(() => new Map(staff.map((s) => [s.ID, s])), [staff]);

  const loadCycleData = useCallback(async (cid: string) => {
    if (!cid) return;
    setLoading(true);
    try {
      const [m, r] = await Promise.all([fetchAparMappings(cid), fetchAparReportsForCycle(cid)]);
      setMappings(m);
      setReports(r);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => {
    let cancelled = false;
    fetchAparCycles()
      .then((list) => {
        if (cancelled) return;
        setCycles(list);
        const def = list.find((c) => c.status === 'OPEN') ?? list[0];
        if (def) setCycleId(def.id);
        else setLoading(false);
      })
      .catch((e) => {
        if (!cancelled) {
          push(friendlyError(e), 'error');
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, [push]);

  useEffect(() => {
    if (cycleId) void loadCycleData(cycleId);
  }, [cycleId, loadCycleData]);

  const reportByStaff = useMemo(
    () => new Map(reports.map((r) => [r.staff_id, r])),
    [reports],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mappings.filter((m) => {
      if (cadreFilter !== 'ALL' && m.cadre_group !== cadreFilter) return false;
      if (!q) return true;
      const s = staffById.get(m.staff_id);
      return (
        m.staff_id.toLowerCase().includes(q)
        || (s?.Name ?? '').toLowerCase().includes(q)
        || (s?.Division ?? '').toLowerCase().includes(q)
      );
    });
  }, [mappings, cadreFilter, search, staffById]);

  const stats = useMemo(() => ({
    total: mappings.length,
    withRo: reports.filter((r) => r.status === 'SUBMITTED_TO_RO').length,
    overdueRo: reports.filter((r) => r.status === 'SUBMITTED_TO_RO' && (daysRemaining(r.ro_due_at) ?? 0) < 0).length,
    finalized: reports.filter((r) => r.status === 'FINALIZED').length,
  }), [mappings, reports]);

  const bulkCounts = useMemo(() => ({
    toInitiate: mappings.filter((m) => !reportByStaff.has(m.staff_id)).length,
    toCommunicate: reports.filter((r) => r.status === 'REVIEWED_PENDING_DISCLOSURE').length,
    expiredWindow: reports.filter((r) => (
      r.status === 'COMMUNICATED'
      && !!r.representation_due_at
      && Date.parse(r.representation_due_at) <= Date.now()
    )).length,
  }), [mappings, reportByStaff, reports]);

  const handleBulkInit = async () => {
    if (!cycleId) return;
    setBusy(true);
    try {
      const count = await bulkInitAparMappings(cycleId);
      push(`Initialized / refreshed ${count} Group I–III staff mapping(s).`, 'success');
      await loadCycleData(cycleId);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkInitiateDrafts = async () => {
    if (!cycleId || bulkCounts.toInitiate === 0) return;
    if (!window.confirm(`Initiate ${bulkCounts.toInitiate} DRAFT APAR(s) for mapped staff in this cycle?`)) return;
    setBusy(true);
    try {
      const count = await bulkInitiateAparReports(cycleId);
      push(`Initiated ${count} DRAFT APAR(s).`, 'success');
      await loadCycleData(cycleId);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkCommunicate = async () => {
    if (!cycleId || bulkCounts.toCommunicate === 0) return;
    if (!window.confirm(`Communicate ${bulkCounts.toCommunicate} reviewed APAR(s) to employees and start their 4-week window?`)) return;
    setBusy(true);
    try {
      const count = await bulkCommunicateAparReports(cycleId);
      push(`Communicated ${count} APAR(s) to employees.`, 'success');
      await loadCycleData(cycleId);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkFinalizeExpired = async () => {
    if (!cycleId || bulkCounts.expiredWindow === 0) return;
    if (!window.confirm(`Finalize ${bulkCounts.expiredWindow} communicated APAR(s) whose 4-week representation window has expired?`)) return;
    setBusy(true);
    try {
      const count = await bulkFinalizeExpiredAparReports(cycleId);
      push(`Finalized ${count} expired-window APAR(s).`, 'success');
      await loadCycleData(cycleId);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const openEditor = (m: AparOfficerMapping) => {
    setEditing(m);
    setEditCadre(m.cadre_group);
    setEditRos((m.reporting_officers ?? []).map((r) => r.ro_staff_id));
    setEditRevo(m.reviewing_officer_staff_id ?? '');
    setEditNotes(m.notes ?? '');
  };

  const handleSaveMapping = async () => {
    if (!editing || !cycleId) return;
    setBusy(true);
    try {
      await saveAparMapping({
        cycle_id: cycleId,
        staff_id: editing.staff_id,
        cadre_group: editCadre,
        revo_staff_id: editRevo.trim() || null,
        ro_staff_ids: editRos,
        notes: editNotes.trim(),
      });
      push('Officer mapping saved.', 'success');
      setEditing(null);
      await loadCycleData(cycleId);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleInitiate = async (staffId: string) => {
    if (!cycleId) return;
    setBusy(true);
    try {
      await createOrGetAparReport(cycleId, staffId);
      push(`APAR initiated for ${staffId}.`, 'success');
      await loadCycleData(cycleId);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleManualForward = async () => {
    if (!forwarding) return;
    setBusy(true);
    try {
      await hrForwardAparToRevo(forwarding.id, forwardReason.trim());
      push(`Manually forwarded ${forwarding.staff_id} to Reviewing Officer.`, 'success');
      setForwarding(null);
      setForwardReason('');
      await loadCycleData(cycleId);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const header = ['StaffID', 'Name', 'Division', 'Cadre', 'ROs', 'RevO', 'Status', 'RO_Due', 'FinalScore'];
    const lines = filtered.map((m) => {
      const s = staffById.get(m.staff_id);
      const r = reportByStaff.get(m.staff_id);
      const ros = (m.reporting_officers ?? []).map((x) => staffById.get(x.ro_staff_id)?.Name ?? x.ro_staff_id).join(';');
      const revo = m.reviewing_officer_staff_id ? (staffById.get(m.reviewing_officer_staff_id)?.Name ?? m.reviewing_officer_staff_id) : '';
      return [
        m.staff_id,
        s?.Name ?? '',
        s?.Division ?? '',
        m.cadre_group,
        ros,
        revo,
        r?.status ?? 'NOT_STARTED',
        r?.ro_due_at?.slice(0, 10) ?? '',
        r?.final_total_100 ?? '',
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
    });
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `APAR_Register_${cycleId.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderOfficer = (id: string | null | undefined) => {
    if (!id) return <span className="text-text-muted">—</span>;
    const member = staffById.get(id);
    return (
      <div>
        <span className="text-text block leading-tight">{member?.Name ?? id}</span>
        {member?.Name && <span className="text-[10px] font-mono text-text-muted">{id}</span>}
      </div>
    );
  };

  return (
    <div className="space-y-5 pb-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-medium text-text flex items-center gap-2">
            <Users className="text-terracotta" size={22} />
            HR APAR Register (Group I – III)
          </h1>
          <p className="text-sm text-text-muted mt-1">
            Manage Reporting Officer(s) &amp; Reviewing Officer mappings, run bulk actions, verify Part I, and trigger manual forwards.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select appraisal cycle"
            value={cycleId}
            onChange={(e) => setCycleId(e.target.value)}
            className={`${inputCls} w-auto min-w-[200px]`}
          >
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.status})</option>
            ))}
          </select>
          <Button variant="secondary" size="sm" disabled={busy || !cycleId} onClick={() => void handleBulkInit()}>
            <RefreshCw size={14} className="mr-1.5" />
            Auto-Populate Mappings
          </Button>
          <Button variant="secondary" size="sm" disabled={filtered.length === 0} onClick={handleExportCsv}>
            <Download size={14} className="mr-1.5" />
            Export CSV
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard title="Mapped Staff" value={stats.total} />
        <StatCard title="With RO" value={stats.withRo} />
        <StatCard title="Overdue RO (>30d)" value={stats.overdueRo} valueColor={stats.overdueRo > 0 ? 'text-danger' : 'text-text'} />
        <StatCard title="Finalized" value={stats.finalized} />
      </div>

      {/* Bulk HR actions bar */}
      <Card className="p-3.5 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">Bulk Cycle Actions</span>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !cycleId || bulkCounts.toInitiate === 0}
            onClick={() => void handleBulkInitiateDrafts()}
          >
            <FilePlus2 size={14} className="mr-1.5" />
            Initiate All Drafts ({bulkCounts.toInitiate})
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !cycleId || bulkCounts.toCommunicate === 0}
            onClick={() => void handleBulkCommunicate()}
          >
            <Send size={14} className="mr-1.5" />
            Communicate Ready ({bulkCounts.toCommunicate})
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !cycleId || bulkCounts.expiredWindow === 0}
            onClick={() => void handleBulkFinalizeExpired()}
          >
            <CheckCheck size={14} className="mr-1.5" />
            Finalize Expired Window ({bulkCounts.expiredWindow})
          </Button>
        </div>
      </Card>

      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              placeholder="Search staff ID, name, or division…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`${inputCls} pl-8`}
            />
          </div>
          <select
            aria-label="Filter by cadre"
            value={cadreFilter}
            onChange={(e) => setCadreFilter(e.target.value as 'ALL' | AparCadreGroup)}
            className={`${inputCls} w-auto`}
          >
            <option value="ALL">All Cadres (I–III)</option>
            <option value="GROUP_III">Group III</option>
            <option value="GROUP_II">Group II</option>
            <option value="GROUP_I">Group I</option>
          </select>
        </div>

        {loading ? (
          <Skeleton className="h-48 w-full" />
        ) : filtered.length === 0 ? (
          <p className="text-sm text-text-muted py-10 text-center">
            No mappings found for this cycle. Click &ldquo;Auto-Populate Mappings&rdquo; to seed Group I–III staff.
          </p>
        ) : (
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-surface-hover text-left text-text-muted border-b border-border">
                  <th className="py-2.5 px-3">Staff</th>
                  <th className="py-2.5 px-3">Cadre</th>
                  <th className="py-2.5 px-3">RO(s)</th>
                  <th className="py-2.5 px-3">RevO</th>
                  <th className="py-2.5 px-3">Status &amp; SLA</th>
                  <th className="py-2.5 px-3">Score</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((m) => {
                  const s = staffById.get(m.staff_id);
                  const r = reportByStaff.get(m.staff_id);
                  const ros = m.reporting_officers ?? [];
                  return (
                    <tr key={m.id} className="hover:bg-surface-hover">
                      <td className="py-2.5 px-3">
                        <p className="font-medium text-text">{s?.Name ?? m.staff_id}</p>
                        <p className="text-[11px] text-text-muted font-mono">{m.staff_id} · {s?.Division ?? '—'}</p>
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge variant="neutral">{CADRE_LABEL[m.cadre_group].split(' ')[0]} {CADRE_LABEL[m.cadre_group].split(' ')[1]}</Badge>
                      </td>
                      <td className="py-2.5 px-3">
                        {ros.length === 0 ? (
                          <span className="text-text-muted">—</span>
                        ) : (
                          <div className="space-y-1">
                            {ros.map((ro) => (
                              <div key={ro.ro_staff_id}>{renderOfficer(ro.ro_staff_id)}</div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {renderOfficer(m.reviewing_officer_staff_id)}
                      </td>
                      <td className="py-2.5 px-3 space-y-1">
                        {r ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <AparStatusBadge status={r.status} />
                            {r.status === 'SUBMITTED_TO_RO' && <AparSlaPill dueAt={r.ro_due_at} labelPrefix="RO" />}
                          </div>
                        ) : (
                          <Badge variant="neutral">Not started</Badge>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-text">
                        {r?.final_total_100 !== null && r?.final_total_100 !== undefined ? `${r.final_total_100}/100` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button size="sm" variant="ghost" onClick={() => openEditor(m)}>
                            <Settings2 size={13} className="mr-1" /> Map
                          </Button>
                          {r ? (
                            <>
                              <Link to={`/apar/${r.id}`}>
                                <Button size="sm" variant="secondary">Open</Button>
                              </Link>
                              {r.status === 'SUBMITTED_TO_RO' && (
                                <Button size="sm" variant="danger" onClick={() => setForwarding(r)}>
                                  <Send size={13} />
                                </Button>
                              )}
                            </>
                          ) : (
                            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleInitiate(m.staff_id)}>
                              <FilePlus2 size={13} className="mr-1" /> Initiate
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing && (
        <div className="fixed inset-0 z-50 bg-near-black/50 flex items-center justify-center p-4">
          <Card className="w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-base font-serif font-medium text-text">
              Edit Officer Mapping — {staffById.get(editing.staff_id)?.Name ?? editing.staff_id}
              <span className="ml-2 text-xs font-mono text-text-muted">{editing.staff_id}</span>
            </h2>
            <label className="block text-xs text-text-muted space-y-1">
              <span>Cadre Group</span>
              <select value={editCadre} onChange={(e) => setEditCadre(e.target.value as AparCadreGroup)} className={inputCls}>
                <option value="GROUP_III">Group III (Technical Officer)</option>
                <option value="GROUP_II">Group II (Technical Support)</option>
                <option value="GROUP_I">Group I (Support Staff)</option>
              </select>
            </label>
            <div className="text-xs text-text-muted space-y-1.5">
              <span>Reporting Officer(s) — select one or more (Note 2)</span>
              <StaffMultiPicker
                values={editRos}
                onChange={setEditRos}
                excludeIds={[editing.staff_id, ...(editRevo ? [editRevo] : [])]}
                placeholder="Search RO by name, ID, or division…"
                ariaLabel="Search Reporting Officer"
              />
            </div>
            <div className="text-xs text-text-muted space-y-1.5">
              <span>Reviewing Officer</span>
              <StaffSinglePicker
                value={editRevo}
                onChange={setEditRevo}
                excludeIds={[editing.staff_id, ...editRos]}
                placeholder="Search RevO by name, ID, or division…"
                ariaLabel="Search Reviewing Officer"
              />
            </div>
            <label className="block text-xs text-text-muted space-y-1">
              <span>Notes</span>
              <textarea rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className={inputCls} />
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
              <Button disabled={busy} onClick={() => void handleSaveMapping()}>Save Mapping</Button>
            </div>
          </Card>
        </div>
      )}

      {forwarding && (
        <div className="fixed inset-0 z-50 bg-near-black/50 flex items-center justify-center p-4">
          <Card className="w-full max-w-md p-5 space-y-4">
            <h2 className="text-base font-serif font-medium text-text">
              Manual Forward to Reviewing Officer — {staffById.get(forwarding.staff_id)?.Name ?? forwarding.staff_id}
            </h2>
            <p className="text-xs text-text-muted">
              No automatic escalation is enabled. Provide a justification (minimum 10 characters) to manually forward this APAR to the Reviewing Officer.
            </p>
            <textarea
              rows={3}
              value={forwardReason}
              onChange={(e) => setForwardReason(e.target.value)}
              placeholder="e.g. Reporting Officer retired / transferred without submitting after 30 days…"
              className={inputCls}
            />
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button variant="ghost" onClick={() => { setForwarding(null); setForwardReason(''); }}>Cancel</Button>
              <Button
                variant="danger"
                disabled={busy || forwardReason.trim().length < 10}
                onClick={() => void handleManualForward()}
              >
                Forward Now
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
