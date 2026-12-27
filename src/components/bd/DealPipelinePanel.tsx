import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import { isThreadIdle } from '../../lib/home/stage6';
import { THREAD_STAGES } from '../../lib/home/leadersApi';
import { rupees } from '../../lib/projects/heads';
import {
  advanceBdDealStage,
  convertDealToMou,
  convertDealToTransfer,
  fetchBdDeals,
  fetchBdOrganizations,
  saveBdDeal,
  type BdDeal,
  type BdDealKind,
  type BdOrganization,
} from '../../lib/bd/crmApi';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';
const DEAL_KINDS: BdDealKind[] = ['SSP', 'CNP', 'TSP', 'CLP', 'MOU', 'NDA', 'LICENSE', 'JOINT_DEV', 'GRANT'];

export function DealPipelinePanel() {
  const { divisions, refreshSlice } = useData();
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const canEdit = hasPermission(['BD', 'PME', 'Director', 'HOD', 'DivisionHead', 'MasterAdmin']);
  const canConvert = hasPermission(['BD', 'PME', 'Director', 'MasterAdmin']);
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [deals, setDeals] = useState<BdDeal[]>([]);
  const [orgs, setOrgs] = useState<BdOrganization[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    organization_id: '',
    partner_name: '',
    partner_type: 'Industry',
    division_code: '',
    deal_kind: 'SSP' as BdDealKind,
    estimated_value_inr: '',
    probability_pct: '40',
    next_step: '',
  });

  const load = useCallback(async () => {
    try {
      const [d, o] = await Promise.all([fetchBdDeals(), fetchBdOrganizations()]);
      setDeals(d);
      setOrgs(o);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDeals = useMemo(() => deals.filter((d) => d.status === 'OPEN'), [deals]);
  const totalValue = useMemo(() => openDeals.reduce((s, d) => s + (d.estimated_value_inr ?? 0), 0), [openDeals]);
  const weightedValue = useMemo(
    () => openDeals.reduce((s, d) => s + ((d.estimated_value_inr ?? 0) * d.probability_pct) / 100, 0),
    [openDeals],
  );
  const idleCount = useMemo(() => openDeals.filter((d) => isThreadIdle(d.last_contact_on, todayIso)).length, [openDeals, todayIso]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveBdDeal({
        organization_id: form.organization_id || null,
        partner_name: form.partner_name,
        partner_type: form.partner_type,
        division_code: form.division_code || divisions[0]?.divCode || 'GEN',
        deal_kind: form.deal_kind,
        estimated_value_inr: form.estimated_value_inr ? Number(form.estimated_value_inr) : null,
        probability_pct: Number(form.probability_pct) || 30,
        next_step: form.next_step,
      });
      setForm({ organization_id: '', partner_name: '', partner_type: 'Industry', division_code: '', deal_kind: 'SSP', estimated_value_inr: '', probability_pct: '40', next_step: '' });
      setShowAdd(false);
      push('Deal added to pipeline', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStage = async (d: BdDeal, stage: string) => {
    setBusy(true);
    try {
      await advanceBdDealStage(d, stage);
      push('Deal stage updated', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toMou = async (d: BdDeal) => {
    setBusy(true);
    try {
      await convertDealToMou(d.id, d.deal_kind === 'NDA' ? 'NDA' : 'MOU');
      push('Converted to MoU draft', 'success');
      await Promise.all([load(), refreshSlice?.('partnerships')]);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toTransfer = async (d: BdDeal) => {
    setBusy(true);
    try {
      await convertDealToTransfer(d.id, d.purpose || `${d.partner_name} Technology`, d.estimated_value_inr ? d.estimated_value_inr / 100000 : null);
      push('Converted to Tech Transfer', 'success');
      await Promise.all([load(), refreshSlice?.('partnerships')]);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wider text-text-muted">Open Pipeline</div>
          <div className="text-xl font-mono font-semibold text-text mt-1">{rupees(totalValue)}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wider text-text-muted">Weighted Value</div>
          <div className="text-xl font-mono font-semibold text-terracotta mt-1">{rupees(weightedValue)}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wider text-text-muted">Idle 21d+</div>
          <div className={`text-xl font-mono font-semibold mt-1 ${idleCount > 0 ? 'text-danger' : 'text-archive-green'}`}>{idleCount}</div>
        </Card>
      </div>

      {canEdit && (
        <div className="flex justify-end">
          <Button size="sm" variant="secondary" onClick={() => setShowAdd((v) => !v)}>
            <Plus size={14} className="mr-1" /> {showAdd ? 'Cancel' : 'New Deal'}
          </Button>
        </div>
      )}

      {showAdd && canEdit && (
        <Card className="p-4">
          <form onSubmit={(e) => void handleAdd(e)} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select value={form.organization_id} onChange={(e) => {
              const id = e.target.value;
              const match = orgs.find((o) => o.id === id);
              setForm((f) => ({ ...f, organization_id: id, partner_name: match?.name ?? f.partner_name }));
            }} className={inputCls}>
              <option value="">— CRM org (optional) —</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <input required placeholder="Partner name" value={form.partner_name} onChange={(e) => setForm((f) => ({ ...f, partner_name: e.target.value }))} className={inputCls} />
            <select value={form.deal_kind} onChange={(e) => setForm((f) => ({ ...f, deal_kind: e.target.value as BdDealKind }))} className={inputCls}>
              {DEAL_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <select value={form.division_code} onChange={(e) => setForm((f) => ({ ...f, division_code: e.target.value }))} className={inputCls}>
              <option value="">Division…</option>
              {divisions.map((d) => <option key={d.divCode} value={d.divCode}>{d.divCode}</option>)}
            </select>
            <input type="number" min={0} placeholder="Est. value (₹)" value={form.estimated_value_inr} onChange={(e) => setForm((f) => ({ ...f, estimated_value_inr: e.target.value }))} className={`${inputCls} font-mono`} />
            <input type="number" min={0} max={100} placeholder="Prob %" value={form.probability_pct} onChange={(e) => setForm((f) => ({ ...f, probability_pct: e.target.value }))} className={`${inputCls} font-mono`} />
            <input placeholder="Next step" value={form.next_step} onChange={(e) => setForm((f) => ({ ...f, next_step: e.target.value }))} className={inputCls} />
            <Button size="sm" type="submit" disabled={busy}>Save Deal</Button>
          </form>
        </Card>
      )}

      {deals.length === 0 ? (
        <Card className="p-6 text-center text-sm text-text-muted">No pipeline deals recorded yet.</Card>
      ) : (
        <Card className="p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-text-muted border-b border-border">
                  <th className="py-2 px-4">Partner / Kind</th>
                  <th className="py-2 px-3">Div</th>
                  <th className="py-2 px-3 text-right">Value</th>
                  <th className="py-2 px-3">Stage</th>
                  <th className="py-2 px-3">Activity</th>
                  {canConvert && <th className="py-2 px-4 text-right">Convert</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {deals.map((d) => {
                  const idle = d.status === 'OPEN' && isThreadIdle(d.last_contact_on, todayIso);
                  return (
                    <tr key={d.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-text">{d.partner_name}</div>
                        <div className="text-xs text-text-muted">{d.deal_kind} · {d.probability_pct}%{d.next_step ? ` · ${d.next_step}` : ''}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-text-muted">{d.division_code}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs text-text">
                        {d.estimated_value_inr != null ? rupees(d.estimated_value_inr) : '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        {canEdit ? (
                          <select
                            aria-label={`Stage of ${d.partner_name}`}
                            value={d.stage}
                            disabled={busy}
                            onChange={(e) => void handleStage(d, e.target.value)}
                            className="rounded border border-border bg-surface px-2 py-1 text-xs text-text"
                          >
                            {THREAD_STAGES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
                          </select>
                        ) : (
                          <Badge variant="neutral">{d.stage.replace(/_/g, ' ')}</Badge>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge variant={idle ? 'danger' : 'neutral'}>{idle ? 'Idle 21d+' : d.last_contact_on}</Badge>
                      </td>
                      {canConvert && (
                        <td className="py-2.5 px-4 text-right space-x-1 whitespace-nowrap">
                          {d.converted_mou_id ? (
                            <Badge variant="success">MoU created</Badge>
                          ) : (
                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void toMou(d)}>
                              <ArrowRight size={12} className="mr-1" /> MoU
                            </Button>
                          )}
                          {d.converted_transfer_id ? (
                            <Badge variant="success">Transferred</Badge>
                          ) : (
                            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void toTransfer(d)}>
                              <ArrowRight size={12} className="mr-1" /> Transfer
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
