import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { FileDown, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import { rupees } from '../../lib/projects/heads';
import { fetchBdOrganizations, type BdOrganization } from '../../lib/bd/crmApi';
import {
  deleteServiceCostItem,
  fetchServiceCostItems,
  fetchServiceRequests,
  saveServiceCostItem,
  saveServiceRequest,
  transitionServiceRequest,
  type BdCostItemKind,
  type BdServiceCostItem,
  type BdServiceKind,
  type BdServiceRequest,
  type BdServiceStatus,
} from '../../lib/bd/commercializationApi';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';
const ITEM_KINDS: BdCostItemKind[] = ['MANPOWER', 'EQUIPMENT', 'CONSUMABLES', 'TRAVEL', 'TESTING_SAMPLE', 'EXTERNAL_LAB', 'OTHER'];

const STATUS_VARIANT: Record<BdServiceStatus, 'neutral' | 'warning' | 'success' | 'danger'> = {
  INTAKE: 'neutral',
  COSTED: 'neutral',
  QUOTED: 'warning',
  WORK_ORDER_ISSUED: 'warning',
  IN_PROGRESS: 'warning',
  REPORT_DELIVERED: 'success',
  INVOICED: 'warning',
  PAID: 'success',
  CLOSED: 'neutral',
  CANCELLED: 'danger',
};

export function ServiceRequestsPanel() {
  const { divisions, staff } = useData();
  const { hasPermission } = useAuth();
  const { push } = useToast();

  const canWrite = hasPermission(['BD', 'PME', 'Director', 'HOD', 'DivisionHead', 'MasterAdmin']);
  const canConfirmPay = hasPermission(['FinanceAdmin', 'MasterAdmin']);

  const [requests, setRequests] = useState<BdServiceRequest[]>([]);
  const [orgs, setOrgs] = useState<BdOrganization[]>([]);
  const [kindFilter, setKindFilter] = useState<'ALL' | BdServiceKind>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [items, setItems] = useState<BdServiceCostItem[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stageRef, setStageRef] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);

  const [form, setForm] = useState({
    service_kind: 'CNP' as BdServiceKind,
    title: '',
    organization_id: '',
    client_name: '',
    division_code: '',
    lead_staff_id: '',
    scope: '',
    quote_valid_until: '',
  });

  const [itemForm, setItemForm] = useState({
    item_kind: 'MANPOWER' as BdCostItemKind,
    description: '',
    quantity: '1',
    unit: 'unit',
    unit_rate_inr: '',
  });

  const load = useCallback(async () => {
    try {
      const [reqs, o] = await Promise.all([fetchServiceRequests(), fetchBdOrganizations()]);
      setRequests(reqs);
      setOrgs(o);
      setSelectedId((prev) => prev ?? reqs[0]?.id ?? null);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [push]);

  const loadItems = useCallback(async (reqId: string | null) => {
    if (!reqId) {
      setItems([]);
      return;
    }
    try {
      const rows = await fetchServiceCostItems(reqId);
      setItems(rows);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadItems(selectedId);
  }, [selectedId, loadItems]);

  const filtered = useMemo(
    () => (kindFilter === 'ALL' ? requests : requests.filter((r) => r.service_kind === kindFilter)),
    [requests, kindFilter],
  );
  const selected = useMemo(() => requests.find((r) => r.id === selectedId) ?? null, [requests, selectedId]);

  const activeCount = useMemo(
    () => requests.filter((r) => !['CLOSED', 'CANCELLED'].includes(r.status)).length,
    [requests],
  );
  const invoicedValue = useMemo(
    () => requests
      .filter((r) => ['QUOTED', 'WORK_ORDER_ISSUED', 'IN_PROGRESS', 'REPORT_DELIVERED', 'INVOICED'].includes(r.status))
      .reduce((s, r) => s + r.total_inr, 0),
    [requests],
  );
  const confirmedReceipts = useMemo(
    () => requests
      .filter((r) => r.status === 'PAID' || r.status === 'CLOSED')
      .reduce((s, r) => s + (r.paid_amount_inr ?? r.total_inr), 0),
    [requests],
  );

  const handleAddRequest = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const id = await saveServiceRequest({
        service_kind: form.service_kind,
        title: form.title,
        organization_id: form.organization_id || null,
        client_name: form.client_name,
        division_code: form.division_code || divisions[0]?.divCode || 'GEN',
        lead_staff_id: form.lead_staff_id || null,
        scope: form.scope,
        quote_valid_until: form.quote_valid_until || null,
      });
      setForm({ service_kind: 'CNP', title: '', organization_id: '', client_name: '', division_code: '', lead_staff_id: '', scope: '', quote_valid_until: '' });
      setShowAdd(false);
      setSelectedId(id);
      push('Service request created', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    try {
      await saveServiceCostItem({
        service_request_id: selected.id,
        item_kind: itemForm.item_kind,
        description: itemForm.description,
        quantity: Number(itemForm.quantity) || 1,
        unit: itemForm.unit || 'unit',
        unit_rate_inr: Number(itemForm.unit_rate_inr) || 0,
      });
      setItemForm({ item_kind: 'MANPOWER', description: '', quantity: '1', unit: 'unit', unit_rate_inr: '' });
      push('Cost item added', 'success');
      await Promise.all([load(), loadItems(selected.id)]);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    if (!selected) return;
    setBusy(true);
    try {
      await deleteServiceCostItem(itemId);
      push('Cost item removed', 'success');
      await Promise.all([load(), loadItems(selected.id)]);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (status: BdServiceStatus) => {
    if (!selected) return;
    setBusy(true);
    try {
      await transitionServiceRequest({
        service_id: selected.id,
        status,
        ref: stageRef.trim() || null,
        paid_amount_inr: status === 'PAID' ? selected.total_inr : null,
      });
      setStageRef('');
      push(`Request moved to ${status}`, 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!selected) return;
    setPdfBusy(true);
    try {
      const [{ pdf }, { ServiceQuotationPdf }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('./ServiceQuotationPdf'),
      ]);
      const blob = await pdf(<ServiceQuotationPdf request={selected} items={items} />).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${selected.request_code || selected.id}-quotation.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const costLocked = selected ? ['INVOICED', 'PAID', 'CLOSED', 'CANCELLED'].includes(selected.status) : false;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wider text-text-muted">Active Requests</div>
          <div className="text-xl font-mono font-semibold text-text mt-1">{activeCount}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wider text-text-muted">Quoted / Invoiced</div>
          <div className="text-xl font-mono font-semibold text-terracotta mt-1">{rupees(invoicedValue)}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs uppercase tracking-wider text-text-muted">Confirmed Receipts</div>
          <div className="text-xl font-mono font-semibold text-text mt-1">{rupees(confirmedReceipts)}</div>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {(['ALL', 'CNP', 'TSP'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${kindFilter === k ? 'bg-terracotta text-ivory' : 'border border-border bg-surface text-text-muted hover:text-text'}`}
            >
              {k === 'ALL' ? 'All Services' : k === 'CNP' ? 'Consultancy (CNP)' : 'Testing (TSP)'}
            </button>
          ))}
        </div>
        {canWrite && (
          <Button size="sm" variant="secondary" onClick={() => setShowAdd((v) => !v)}>
            <Plus size={14} className="mr-1" /> New Service Request
          </Button>
        )}
      </div>

      {showAdd && canWrite && (
        <Card className="p-4">
          <form onSubmit={handleAddRequest} className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              className={inputCls}
              value={form.service_kind}
              onChange={(e) => setForm((f) => ({ ...f, service_kind: e.target.value as BdServiceKind }))}
            >
              <option value="CNP">Consultancy (CNP)</option>
              <option value="TSP">Testing / Tech Service (TSP)</option>
            </select>
            <input
              required
              placeholder="Title / assignment name"
              className={inputCls}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
            <select
              className={inputCls}
              value={form.organization_id}
              onChange={(e) => {
                const org = orgs.find((o) => o.id === e.target.value);
                setForm((f) => ({ ...f, organization_id: e.target.value, client_name: org ? org.name : f.client_name }));
              }}
            >
              <option value="">Link CRM org (optional)</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <input
              required
              placeholder="Client organisation name"
              className={inputCls}
              value={form.client_name}
              onChange={(e) => setForm((f) => ({ ...f, client_name: e.target.value }))}
            />
            <select
              className={inputCls}
              value={form.division_code}
              onChange={(e) => setForm((f) => ({ ...f, division_code: e.target.value }))}
            >
              <option value="">Division</option>
              {divisions.map((d) => <option key={d.divCode} value={d.divCode}>{d.divName}</option>)}
            </select>
            <select
              className={inputCls}
              value={form.lead_staff_id}
              onChange={(e) => setForm((f) => ({ ...f, lead_staff_id: e.target.value }))}
            >
              <option value="">Lead staff (optional)</option>
              {staff.map((s) => <option key={s.ID} value={s.ID}>{s.Name}</option>)}
            </select>
            <input
              placeholder="Scope of work / samples / deliverables"
              className={`${inputCls} md:col-span-2`}
              value={form.scope}
              onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value }))}
            />
            <input
              type="date"
              className={inputCls}
              value={form.quote_valid_until}
              onChange={(e) => setForm((f) => ({ ...f, quote_valid_until: e.target.value }))}
            />
            <div className="md:col-span-3 flex justify-end gap-2">
              <Button size="sm" variant="ghost" type="button" onClick={() => setShowAdd(false)}>Cancel</Button>
              <Button size="sm" type="submit" disabled={busy}>Create Request</Button>
            </div>
          </form>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-0 overflow-hidden lg:col-span-1">
          <div className="px-4 py-3 border-b border-border text-xs font-semibold uppercase tracking-wider text-text-muted">
            Requests ({filtered.length})
          </div>
          {filtered.length === 0 ? (
            <p className="p-4 text-xs text-text-muted">No consultancy or testing requests yet.</p>
          ) : (
            <ul className="divide-y divide-border max-h-[520px] overflow-y-auto">
              {filtered.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`w-full text-left px-4 py-3 transition-colors hover:bg-surface-hover ${selectedId === r.id ? 'bg-surface-hover border-l-2 border-l-terracotta' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-text-muted">{r.request_code || r.service_kind}</span>
                      <Badge variant={STATUS_VARIANT[r.status]}>{r.status}</Badge>
                    </div>
                    <div className="text-sm font-medium text-text mt-1 truncate">{r.title}</div>
                    <div className="flex items-center justify-between text-xs text-text-muted mt-1">
                      <span className="truncate">{r.client_name}</span>
                      <span className="font-mono text-text">{rupees(r.total_inr)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5 lg:col-span-2 space-y-4">
          {!selected ? (
            <p className="text-sm text-text-muted">Select a service request to manage its cost sheet and workflow.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-text-muted">{selected.request_code}</span>
                    <Badge variant={STATUS_VARIANT[selected.status]}>{selected.status}</Badge>
                  </div>
                  <h3 className="text-base font-semibold text-text mt-1">{selected.title}</h3>
                  <p className="text-xs text-text-muted">{selected.client_name} · {selected.division_code}</p>
                </div>
                <Button size="sm" variant="secondary" disabled={pdfBusy} onClick={() => void handleDownloadPdf()}>
                  <FileDown size={14} className="mr-1" /> {pdfBusy ? 'Generating…' : 'Quotation PDF'}
                </Button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <div className="rounded-lg border border-border bg-surface-hover p-2.5">
                  <div className="text-text-muted">Direct</div>
                  <div className="font-mono font-semibold text-text mt-0.5">{rupees(selected.direct_cost_inr)}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-2.5">
                  <div className="text-text-muted">Overhead ({selected.overhead_pct}%)</div>
                  <div className="font-mono font-semibold text-text mt-0.5">{rupees(selected.overhead_inr)}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-2.5">
                  <div className="text-text-muted">Subtotal</div>
                  <div className="font-mono font-semibold text-text mt-0.5">{rupees(selected.subtotal_inr)}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-2.5">
                  <div className="text-text-muted">GST ({selected.gst_pct}%)</div>
                  <div className="font-mono font-semibold text-text mt-0.5">{rupees(selected.gst_inr)}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-2.5">
                  <div className="text-text-muted">Grand Total</div>
                  <div className="font-mono font-semibold text-terracotta mt-0.5">{rupees(selected.total_inr)}</div>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Cost Sheet Line Items</h4>
                <div className="overflow-x-auto border border-border rounded-lg">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-text-muted border-b border-border bg-surface-hover">
                        <th className="py-2 px-3">Kind</th>
                        <th className="py-2 px-3">Description</th>
                        <th className="py-2 px-3 text-right">Qty</th>
                        <th className="py-2 px-3 text-right">Rate</th>
                        <th className="py-2 px-3 text-right">Amount</th>
                        {canWrite && !costLocked && <th className="py-2 px-2 w-8" />}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {items.length === 0 ? (
                        <tr><td colSpan={6} className="py-3 px-3 text-text-muted">No items added yet.</td></tr>
                      ) : items.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2 px-3 font-mono text-text-muted">{it.item_kind}</td>
                          <td className="py-2 px-3 text-text">{it.description}</td>
                          <td className="py-2 px-3 text-right font-mono">{it.quantity} {it.unit}</td>
                          <td className="py-2 px-3 text-right font-mono">{rupees(it.unit_rate_inr)}</td>
                          <td className="py-2 px-3 text-right font-mono text-text">{rupees(it.amount_inr)}</td>
                          {canWrite && !costLocked && (
                            <td className="py-2 px-2 text-right">
                              <button
                                type="button"
                                aria-label={`Delete ${it.description}`}
                                disabled={busy}
                                onClick={() => void handleDeleteItem(it.id)}
                                className="text-text-muted hover:text-danger"
                              >
                                <Trash2 size={13} />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {canWrite && !costLocked && (
                  <form onSubmit={handleAddItem} className="grid grid-cols-1 sm:grid-cols-6 gap-2 pt-1">
                    <select
                      className={inputCls}
                      value={itemForm.item_kind}
                      onChange={(e) => setItemForm((f) => ({ ...f, item_kind: e.target.value as BdCostItemKind }))}
                    >
                      {ITEM_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                    </select>
                    <input
                      required
                      placeholder="Description"
                      className={`${inputCls} sm:col-span-2`}
                      value={itemForm.description}
                      onChange={(e) => setItemForm((f) => ({ ...f, description: e.target.value }))}
                    />
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      placeholder="Qty"
                      className={inputCls}
                      value={itemForm.quantity}
                      onChange={(e) => setItemForm((f) => ({ ...f, quantity: e.target.value }))}
                    />
                    <input
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Unit rate ₹"
                      className={inputCls}
                      value={itemForm.unit_rate_inr}
                      onChange={(e) => setItemForm((f) => ({ ...f, unit_rate_inr: e.target.value }))}
                    />
                    <Button size="sm" type="submit" disabled={busy}>Add</Button>
                  </form>
                )}
              </div>

              {!['CLOSED', 'CANCELLED'].includes(selected.status) && (canWrite || canConfirmPay) && (
                <div className="border-t border-border pt-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      placeholder="WO / Invoice / Payment reference (optional)"
                      className={`${inputCls} max-w-xs`}
                      value={stageRef}
                      onChange={(e) => setStageRef(e.target.value)}
                    />
                    {canWrite && selected.status === 'COSTED' && (
                      <Button size="sm" disabled={busy} onClick={() => void handleTransition('QUOTED')}>Mark Quoted</Button>
                    )}
                    {canWrite && selected.status === 'QUOTED' && (
                      <Button size="sm" disabled={busy} onClick={() => void handleTransition('WORK_ORDER_ISSUED')}>Issue Work Order</Button>
                    )}
                    {canWrite && selected.status === 'WORK_ORDER_ISSUED' && (
                      <Button size="sm" disabled={busy} onClick={() => void handleTransition('IN_PROGRESS')}>Start Work</Button>
                    )}
                    {canWrite && selected.status === 'IN_PROGRESS' && (
                      <Button size="sm" disabled={busy} onClick={() => void handleTransition('REPORT_DELIVERED')}>Deliver Report</Button>
                    )}
                    {(canWrite || canConfirmPay) && selected.status === 'REPORT_DELIVERED' && (
                      <Button size="sm" disabled={busy} onClick={() => void handleTransition('INVOICED')}>Raise Invoice</Button>
                    )}
                    {canWrite && selected.status === 'INVOICED' && (
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleTransition('REPORT_DELIVERED')}>Take Bill Back</Button>
                    )}
                    {canConfirmPay && selected.status === 'INVOICED' && (
                      <Button size="sm" disabled={busy} onClick={() => void handleTransition('PAID')}>Confirm Payment</Button>
                    )}
                    {(canWrite || canConfirmPay) && selected.status === 'PAID' && (
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleTransition('CLOSED')}>Close Request</Button>
                    )}
                    {canWrite && (!costLocked || selected.status === 'INVOICED') && (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void handleTransition('CANCELLED')}>Cancel</Button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
