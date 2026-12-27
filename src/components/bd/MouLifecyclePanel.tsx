import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckSquare, Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import {
  fetchBdMous,
  fetchBdOrganizations,
  fetchMouObligations,
  renewBdMou,
  saveBdMou,
  saveMouObligation,
  toggleMouObligation,
  transitionBdMou,
  type BdAgreementKind,
  type BdMou,
  type BdMouWorkflowStatus,
  type BdOrganization,
  type MouObligation,
} from '../../lib/bd/crmApi';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';
const KINDS: BdAgreementKind[] = ['MOU', 'NDA', 'MTA', 'MOA', 'COLLABORATION'];
const WF_STATUSES: BdMouWorkflowStatus[] = ['DRAFT', 'BD_REVIEW', 'LEGAL_REVIEW', 'DIRECTOR_APPROVED', 'SIGNED', 'ACTIVE', 'UNDER_RENEWAL', 'EXPIRED', 'TERMINATED'];

export function MouLifecyclePanel() {
  const { divisions, refreshSlice } = useData();
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const canWrite = hasPermission(['BD', 'PME', 'Director', 'MasterAdmin']);

  const [mous, setMous] = useState<BdMou[]>([]);
  const [orgs, setOrgs] = useState<BdOrganization[]>([]);
  const [obligations, setObligations] = useState<MouObligation[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [renewDate, setRenewDate] = useState('');
  const [obTitle, setObTitle] = useState('');
  const [obDue, setObDue] = useState('');
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    organization_id: '', partner_name: '', partner_type: 'Industry',
    agreement_kind: 'MOU' as BdAgreementKind, division_code: '', purpose: '', signed_date: '', valid_until: '',
  });

  const load = useCallback(async () => {
    try {
      const [m, o, ob] = await Promise.all([fetchBdMous(), fetchBdOrganizations(), fetchMouObligations()]);
      setMous(m);
      setOrgs(o);
      setObligations(ob);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setObTitle('');
    setObDue('');
    setRenewDate('');
  }, [expandedId]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveBdMou({
        organization_id: form.organization_id || null,
        partner_name: form.partner_name,
        partner_type: form.partner_type,
        agreement_kind: form.agreement_kind,
        division_code: form.division_code || null,
        purpose: form.purpose,
        signed_date: form.signed_date || null,
        valid_until: form.valid_until || null,
      });
      setForm({ organization_id: '', partner_name: '', partner_type: 'Industry', agreement_kind: 'MOU', division_code: '', purpose: '', signed_date: '', valid_until: '' });
      setShowAdd(false);
      push('Agreement saved', 'success');
      await Promise.all([load(), refreshSlice?.('partnerships')]);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (id: string, wf: BdMouWorkflowStatus) => {
    setBusy(true);
    try {
      await transitionBdMou(id, wf);
      push('Agreement status updated', 'success');
      await Promise.all([load(), refreshSlice?.('partnerships')]);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRenew = async (id: string) => {
    if (!renewDate) return;
    setBusy(true);
    try {
      await renewBdMou(id, renewDate);
      setRenewDate('');
      push('Agreement renewed', 'success');
      await Promise.all([load(), refreshSlice?.('partnerships')]);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddObligation = async (e: FormEvent, mouId: string) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveMouObligation({ mou_id: mouId, title: obTitle, party: 'CSIR', due_date: obDue || null });
      setObTitle('');
      setObDue('');
      push('Obligation added', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleObligation = async (o: MouObligation) => {
    setBusy(true);
    try {
      await toggleMouObligation(o.id, o.status === 'DONE' ? 'OPEN' : 'DONE');
      push(o.status === 'DONE' ? 'Obligation reopened' : 'Obligation completed', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        {canWrite && (
          <Button size="sm" variant="secondary" onClick={() => setShowAdd((v) => !v)}>
            <Plus size={14} className="mr-1" /> {showAdd ? 'Cancel' : 'New MoU / NDA / MTA'}
          </Button>
        )}
      </div>

      {showAdd && canWrite && (
        <Card className="p-4">
          <form onSubmit={(e) => void handleAdd(e)} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select value={form.agreement_kind} onChange={(e) => setForm((f) => ({ ...f, agreement_kind: e.target.value as BdAgreementKind }))} className={inputCls}>
              {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <select value={form.organization_id} onChange={(e) => {
              const id = e.target.value;
              const match = orgs.find((o) => o.id === id);
              setForm((f) => ({ ...f, organization_id: id, partner_name: match?.name ?? f.partner_name }));
            }} className={inputCls}>
              <option value="">— CRM org (optional) —</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <input required placeholder="Partner name" value={form.partner_name} onChange={(e) => setForm((f) => ({ ...f, partner_name: e.target.value }))} className={inputCls} />
            <select value={form.division_code} onChange={(e) => setForm((f) => ({ ...f, division_code: e.target.value }))} className={inputCls}>
              <option value="">Division…</option>
              {divisions.map((d) => <option key={d.divCode} value={d.divCode}>{d.divCode}</option>)}
            </select>
            <input placeholder="Scope / purpose" value={form.purpose} onChange={(e) => setForm((f) => ({ ...f, purpose: e.target.value }))} className={`${inputCls} sm:col-span-2`} />
            <input type="date" aria-label="Signed date" value={form.signed_date} onChange={(e) => setForm((f) => ({ ...f, signed_date: e.target.value }))} className={`${inputCls} font-mono`} />
            <div className="flex gap-2">
              <input type="date" aria-label="Valid until" value={form.valid_until} onChange={(e) => setForm((f) => ({ ...f, valid_until: e.target.value }))} className={`${inputCls} font-mono`} />
              <Button size="sm" type="submit" disabled={busy}>Save</Button>
            </div>
          </form>
        </Card>
      )}

      <div className="space-y-2">
        {mous.map((m) => {
          const obs = obligations.filter((o) => o.mou_id === m.id);
          const open = expandedId === m.id;
          return (
            <Card key={m.id} className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button type="button" onClick={() => setExpandedId(open ? null : m.id)} className="text-left min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs text-terracotta">{m.mou_code ?? m.agreement_kind}</span>
                    <span className="font-medium text-text">{m.partner_name}</span>
                    <Badge variant="neutral">{m.agreement_kind}</Badge>
                    {m.renewal_of_mou_id && <Badge variant="info">Renewed</Badge>}
                  </div>
                  <p className="text-xs text-text-muted mt-0.5">
                    {m.purpose || 'No purpose recorded'} · valid until <span className="font-mono">{m.valid_until ?? '—'}</span> · {obs.length} obligation(s)
                  </p>
                </button>
                <div className="flex items-center gap-2">
                  {canWrite ? (
                    <select
                      aria-label={`Workflow status of ${m.partner_name}`}
                      value={m.workflow_status}
                      disabled={busy}
                      onChange={(e) => void handleTransition(m.id, e.target.value as BdMouWorkflowStatus)}
                      className="rounded border border-border bg-surface px-2 py-1 text-xs text-text"
                    >
                      {WF_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
                    </select>
                  ) : (
                    <Badge variant="info">{m.workflow_status}</Badge>
                  )}
                </div>
              </div>

              {open && (
                <div className="border-t border-border pt-3 space-y-3">
                  <ul className="divide-y divide-border text-xs">
                    {obs.map((o) => (
                      <li key={o.id} className="py-1.5 flex items-center justify-between gap-2">
                        <span className={o.status === 'DONE' ? 'line-through text-text-muted' : 'text-text'}>
                          <CheckSquare size={12} className="inline mr-1.5" />
                          {o.title} <span className="text-text-muted">({o.party}{o.due_date ? ` · ${o.due_date}` : ''})</span>
                        </span>
                        {canWrite && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleObligation(o)}
                            className="text-brand-blue hover:underline"
                          >
                            {o.status === 'DONE' ? 'Reopen' : 'Mark done'}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>

                  {canWrite && (
                    <div className="flex flex-wrap gap-4 items-end">
                      <form onSubmit={(e) => void handleAddObligation(e, m.id)} className="flex flex-wrap gap-2 flex-1">
                        <input required placeholder="Add obligation" value={obTitle} onChange={(e) => setObTitle(e.target.value)} className={`${inputCls} max-w-xs`} />
                        <input type="date" value={obDue} onChange={(e) => setObDue(e.target.value)} className={`${inputCls} w-36 font-mono`} />
                        <Button size="sm" type="submit" variant="secondary" disabled={busy}>Add</Button>
                      </form>
                      <div className="flex items-center gap-2">
                        <input type="date" aria-label="Renewal valid until" value={renewDate} onChange={(e) => setRenewDate(e.target.value)} className={`${inputCls} w-36 font-mono`} />
                        <Button size="sm" disabled={busy || !renewDate} onClick={() => void handleRenew(m.id)}>
                          <RefreshCw size={12} className="mr-1" /> Renew
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Card>
          );
        })}
        {mous.length === 0 && <Card className="p-6 text-center text-sm text-text-muted">No agreements recorded yet.</Card>}
      </div>
    </div>
  );
}
