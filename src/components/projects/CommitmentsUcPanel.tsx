import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { FileDown, Plus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { BUDGET_HEADS, fiscalYearOf, headLabel, rupees } from '../../lib/projects/heads';
import { fundSummary } from '../../lib/projects/fundSummary';
import { friendlyError } from '../../lib/errors';
import {
  advanceProjectUcSe,
  cancelProjectCommitment,
  fetchProjectCommitments,
  fetchProjectUcSe,
  generateProjectUcSe,
  saveProjectCommitment,
  settleProjectCommitment,
  type ProjectCommitment,
  type ProjectUcSe,
} from '../../lib/projects/workbenchApi';
import type { ProjectInfo } from '../../types';
import type { ProjectFile } from '../../types/projectFile';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

interface Props {
  project: ProjectInfo;
  file: ProjectFile;
  canCreateCommitment: boolean;
}

export function CommitmentsUcPanel({ project, file, canCreateCommitment }: Props) {
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const [commitments, setCommitments] = useState<ProjectCommitment[]>([]);
  const [ucList, setUcList] = useState<ProjectUcSe[]>([]);
  const [busy, setBusy] = useState(false);

  const defaultFy = useMemo(() => fiscalYearOf(new Date()), []);
  const [fy, setFy] = useState(defaultFy);
  const [head, setHead] = useState('CONSUMABLES');
  const [poNo, setPoNo] = useState('');
  const [vendor, setVendor] = useState('');
  const [amount, setAmount] = useState('');

  const [ucFy, setUcFy] = useState(defaultFy);
  const [ucKind, setUcKind] = useState<ProjectUcSe['kind']>('GFR_12A');

  const canFinance = hasPermission(['FinanceAdmin', 'MasterAdmin']);
  const canPme = hasPermission(['PME', 'MasterAdmin']);
  const canDirector = hasPermission(['Director', 'MasterAdmin']);
  const canSend = hasPermission(['PME', 'BD', 'MasterAdmin']);
  const canSettle = canPme || canFinance;

  const load = useCallback(async () => {
    try {
      const [c, u] = await Promise.all([
        fetchProjectCommitments(project.ProjectID),
        fetchProjectUcSe(project.ProjectID),
      ]);
      setCommitments(c);
      setUcList(u);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [project.ProjectID, push]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = useMemo(() => fundSummary(file.budgetLines, file.receipts, file.expenditure), [file]);
  const openCommitted = useMemo(
    () => commitments
      .filter((c) => c.status !== 'CANCELLED' && c.status !== 'SETTLED')
      .reduce((sum, c) => sum + Math.max(0, c.committed_amount - c.settled_amount), 0),
    [commitments],
  );
  const freeBalance = summary.total.received - summary.total.spent - openCommitted;

  const addCommitment = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveProjectCommitment({
        project_id: project.ProjectID,
        fiscal_year: fy,
        head,
        indent_or_po_no: poNo,
        vendor_name: vendor,
        committed_amount: Number(amount) || 0,
      });
      setPoNo('');
      setVendor('');
      setAmount('');
      push('Commitment recorded', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const settleFull = async (c: ProjectCommitment) => {
    const remaining = c.committed_amount - c.settled_amount;
    if (remaining <= 0) return;
    setBusy(true);
    try {
      await settleProjectCommitment(c.id, remaining);
      push('Commitment settled', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    setBusy(true);
    try {
      await cancelProjectCommitment(id, 'Cancelled from project funds workbench');
      push('Commitment cancelled', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const generateUc = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await generateProjectUcSe({ project_id: project.ProjectID, fiscal_year: ucFy, kind: ucKind });
      push('UC/SE draft generated from ledger', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const advanceUc = async (id: string, action: 'PME_VERIFY' | 'FINANCE_VERIFY' | 'DIRECTOR_SIGN' | 'MARK_SENT' | 'RETURN') => {
    setBusy(true);
    try {
      await advanceProjectUcSe(id, action, action === 'RETURN' ? 'Returned for revision' : '');
      push(`UC/SE updated (${action.replace(/_/g, ' ').toLowerCase()})`, 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async (rec: ProjectUcSe) => {
    setBusy(true);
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
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted mb-3">True Available Balance</h3>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-sm">
          <div><div className="text-xs text-text-muted">Sanctioned</div><div className="font-mono font-semibold text-text">{rupees(summary.total.sanctioned)}</div></div>
          <div><div className="text-xs text-text-muted">Received</div><div className="font-mono font-semibold text-text">{rupees(summary.total.received)}</div></div>
          <div><div className="text-xs text-text-muted">Spent</div><div className="font-mono font-semibold text-text">{rupees(summary.total.spent)}</div></div>
          <div><div className="text-xs text-text-muted">Open Commitments</div><div className="font-mono font-semibold text-terracotta">{rupees(openCommitted)}</div></div>
          <div>
            <div className="text-xs text-text-muted">Free Balance</div>
            <div className={`font-mono font-semibold ${freeBalance < 0 ? 'text-danger' : 'text-archive-green'}`}>{rupees(freeBalance)}</div>
          </div>
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <h3 className="text-base font-[500] font-serif text-text">Procurement Commitments &amp; Indents ({commitments.length})</h3>
        {commitments.length === 0 ? (
          <p className="text-xs text-text-muted">No indents or purchase orders recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-text-muted border-b border-border">
                  <th className="py-2 pr-3">Indent / PO</th>
                  <th className="py-2 pr-3">FY / Head</th>
                  <th className="py-2 pr-3">Vendor</th>
                  <th className="py-2 pr-3 text-right">Committed</th>
                  <th className="py-2 pr-3 text-right">Settled</th>
                  <th className="py-2 pr-3">Status</th>
                  {canSettle && <th className="py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {commitments.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2 pr-3 font-mono text-xs text-text">{c.indent_or_po_no}</td>
                    <td className="py-2 pr-3 text-xs text-text-muted">{c.fiscal_year} · {headLabel(c.head)}</td>
                    <td className="py-2 pr-3 text-xs text-text">{c.vendor_name || '—'}</td>
                    <td className="py-2 pr-3 text-right font-mono text-xs text-text">{rupees(c.committed_amount)}</td>
                    <td className="py-2 pr-3 text-right font-mono text-xs text-text-muted">{rupees(c.settled_amount)}</td>
                    <td className="py-2 pr-3">
                      <Badge variant={c.status === 'SETTLED' ? 'success' : c.status === 'CANCELLED' ? 'neutral' : 'warning'}>{c.status}</Badge>
                    </td>
                    {canSettle && (
                      <td className="py-2 text-right space-x-1 whitespace-nowrap">
                        {!['SETTLED', 'CANCELLED'].includes(c.status) && (
                          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void settleFull(c)}>Settle</Button>
                        )}
                        {c.settled_amount === 0 && c.status !== 'CANCELLED' && (
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void cancel(c.id)}>Cancel</Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(canCreateCommitment || canSettle) && (
          <form onSubmit={(e) => void addCommitment(e)} className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-3 border-t border-border">
            <input required value={fy} onChange={(e) => setFy(e.target.value)} placeholder="2026-27" className={`${inputCls} font-mono`} />
            <select value={head} onChange={(e) => setHead(e.target.value)} className={inputCls}>
              {BUDGET_HEADS.map((h) => <option key={h.head} value={h.head}>{h.label}</option>)}
            </select>
            <input required value={poNo} onChange={(e) => setPoNo(e.target.value)} placeholder="Indent / PO No." className={`${inputCls} font-mono`} />
            <input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="Vendor" className={inputCls} />
            <div className="flex gap-2">
              <input required type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="₹" className={`${inputCls} font-mono`} />
              <Button size="sm" type="submit" disabled={busy}><Plus size={14} /></Button>
            </div>
          </form>
        )}
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-[500] font-serif text-text">Utilization Certificates (GFR 12A/12C) &amp; SE</h3>
            <p className="text-xs text-text-muted">Computed from the receipts &amp; expenditure ledger · PME → Finance → Director → Sent.</p>
          </div>
        </div>

        {(canCreateCommitment || canSettle) && (
          <form onSubmit={(e) => void generateUc(e)} className="flex flex-wrap gap-2 items-end">
            <label className="text-xs text-text-muted">
              FY
              <input required value={ucFy} onChange={(e) => setUcFy(e.target.value)} placeholder="2026-27" className={`${inputCls} mt-1 w-28 font-mono`} />
            </label>
            <label className="text-xs text-text-muted">
              Document
              <select value={ucKind} onChange={(e) => setUcKind(e.target.value as ProjectUcSe['kind'])} className={`${inputCls} mt-1`}>
                <option value="GFR_12A">GFR 12-A</option>
                <option value="GFR_12C">GFR 12-C</option>
                <option value="SE_ANNUAL">Annual SE</option>
                <option value="SE_FINAL">Final SE</option>
              </select>
            </label>
            <Button size="sm" type="submit" disabled={busy}>Generate / refresh draft</Button>
          </form>
        )}

        {ucList.length === 0 ? (
          <p className="text-xs text-text-muted">No UC/SE generated yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {ucList.map((u) => (
              <li key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium text-text">
                    {u.kind.replace(/_/g, ' ')} · <span className="font-mono">{u.fiscal_year}</span>
                  </p>
                  <p className="text-xs text-text-muted font-mono">
                    Open {rupees(u.opening_balance)} · Rec {rupees(u.grants_received)} · Exp {rupees(u.expenditure)} · Close {rupees(u.closing_balance)}
                  </p>
                  {u.verification_code && (
                    <p className="text-[11px] font-mono text-archive-green">Verify: {u.verification_code}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={u.status === 'DIRECTOR_SIGNED' || u.status === 'SENT_TO_SPONSOR' ? 'success' : 'info'}>
                    {u.status}
                  </Badge>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void downloadPdf(u)}>
                    <FileDown size={13} className="mr-1" /> PDF
                  </Button>
                  {u.status === 'DRAFT' && canPme && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void advanceUc(u.id, 'PME_VERIFY')}>PME Verify</Button>
                  )}
                  {u.status === 'PME_VERIFIED' && canFinance && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void advanceUc(u.id, 'FINANCE_VERIFY')}>Finance Verify</Button>
                  )}
                  {u.status === 'PME_VERIFIED' && (canFinance || canPme) && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void advanceUc(u.id, 'RETURN')}>Return</Button>
                  )}
                  {u.status === 'FINANCE_VERIFIED' && canDirector && (
                    <Button size="sm" disabled={busy} onClick={() => void advanceUc(u.id, 'DIRECTOR_SIGN')}>Director Sign</Button>
                  )}
                  {u.status === 'FINANCE_VERIFIED' && (canDirector || canFinance) && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void advanceUc(u.id, 'RETURN')}>Return</Button>
                  )}
                  {u.status === 'DIRECTOR_SIGNED' && canSend && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void advanceUc(u.id, 'MARK_SENT')}>Mark Sent</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
