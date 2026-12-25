import { useEffect, useMemo, useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { Briefcase } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { Card } from '../components/ui/Cards';
import {
  currentOrders, fetchOutsideEngagements, maxRenewalEnd, recordOutsideEngagement, renewOutsideEngagement, renewalState,
  type OutsideEngagement, type OutsideKind,
} from '../lib/people/outsideEngagements';
import { friendlyError } from '../lib/errors';

const TONE = { ended: 'text-text-muted', due: 'text-danger', soon: 'text-turmeric', ok: 'text-archive-green' } as const;
const today = () => new Date().toISOString().slice(0, 10);
const input = 'px-2 py-1 rounded-lg border border-border bg-surface text-xs text-text';

// 7.3 EP11: outsourced staff and retired experts on orders of at most six months.
export default function OutsideEngagements() {
  const { roles } = useAuth();
  const { divisions } = useData();
  const isHr = roles.includes('HRAdmin') || roles.includes('MasterAdmin') || roles.includes('SystemAdmin');
  const [rows, setRows] = useState<OutsideEngagement[]>([]);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ kind: 'RETIRED_EXPERT' as OutsideKind, personName: '', agency: '', divisionCode: '',
    purpose: '', fromOn: today(), toOn: '', orderRef: '', monthlyAmount: '' });
  const [renew, setRenew] = useState<Record<string, { toOn: string; orderRef: string }>>({});

  const load = () => fetchOutsideEngagements().then(setRows, (e) => setMsg(friendlyError(e)));
  useEffect(() => { void load(); }, []);
  const current = useMemo(() => currentOrders(rows), [rows]);
  const todayIso = today();

  const act = async (fn: () => Promise<void>, done: string) => {
    setMsg('');
    try { await fn(); setMsg(done); await load(); } catch (e) { setMsg(friendlyError(e)); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act(() => recordOutsideEngagement({
      ...form, agency: form.agency || undefined,
      monthlyAmount: form.monthlyAmount ? Number(form.monthlyAmount) : null,
    }), 'Engagement recorded');
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-3xl font-[500] text-text tracking-tight font-serif flex items-center gap-3">
          <Briefcase size={26} className="text-terracotta" /> Outsourced &amp; Retired Experts
        </h1>
        <p className="text-text-muted mt-1 text-sm">Each order runs at most six months. HR is reminded 60 and 30 days before it ends.</p>
      </div>
      {msg && <p className="text-xs text-text-muted">{msg}</p>}

      <Card className="p-0 overflow-hidden">
        {current.length === 0 ? (
          <p className="p-4 text-xs text-text-muted">No engagements recorded.</p>
        ) : (
          <ul className="divide-y divide-border">
            {current.map((r) => {
              const state = renewalState(r, todayIso);
              const rn = renew[r.id] ?? { toOn: '', orderRef: '' };
              return (
                <li key={r.id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="min-w-0">
                    <span className="text-text font-medium">{r.person_name}</span>
                    <span className="text-text-muted"> · {r.kind === 'RETIRED_EXPERT' ? 'Retired expert' : `Outsourced${r.agency ? ` (${r.agency})` : ''}`} · {r.division_code} · {r.purpose}</span>
                    <span className="block font-mono text-text-muted">
                      {r.from_on} → <span className={clsx(TONE[state])}>{r.to_on}</span> · {r.order_ref}
                      {r.renewed_from && ' · renewal'}
                    </span>
                  </span>
                  {isHr && state !== 'ok' && (
                    <span className="flex items-center gap-1.5">
                      <input type="date" value={rn.toOn} max={maxRenewalEnd(r)} aria-label={`Renew ${r.person_name} until`}
                        onChange={(e) => setRenew({ ...renew, [r.id]: { ...rn, toOn: e.target.value } })} className={input} />
                      <input value={rn.orderRef} placeholder="Order no." aria-label="Renewal order number"
                        onChange={(e) => setRenew({ ...renew, [r.id]: { ...rn, orderRef: e.target.value } })} className={clsx(input, 'w-24')} />
                      <button type="button" disabled={!rn.toOn || !rn.orderRef.trim()}
                        onClick={() => void act(() => renewOutsideEngagement(r.id, rn.toOn, rn.orderRef), 'Renewed')}
                        className="px-2 py-1 rounded border border-border text-archive-green disabled:opacity-50">Renew</button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {isHr && (
        <Card className="p-4">
          <form onSubmit={submit} className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">Record an order</p>
            <div className="flex flex-wrap gap-2">
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as OutsideKind })} aria-label="Kind" className={input}>
                <option value="RETIRED_EXPERT">Retired expert</option>
                <option value="OUTSOURCED">Outsourced</option>
              </select>
              <input required value={form.personName} onChange={(e) => setForm({ ...form, personName: e.target.value })} placeholder="Name" aria-label="Name" className={input} />
              {form.kind === 'OUTSOURCED' && (
                <input value={form.agency} onChange={(e) => setForm({ ...form, agency: e.target.value })} placeholder="Agency" aria-label="Agency" className={input} />
              )}
              <select required value={form.divisionCode} onChange={(e) => setForm({ ...form, divisionCode: e.target.value })} aria-label="Division" className={input}>
                <option value="">Division…</option>
                {divisions.map((d) => <option key={d.divCode} value={d.divCode}>{d.divCode}</option>)}
              </select>
              <input required value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} placeholder="Purpose" aria-label="Purpose" className={clsx(input, 'flex-1 min-w-40')} />
              <input required type="date" value={form.fromOn} onChange={(e) => setForm({ ...form, fromOn: e.target.value })} aria-label="From" className={input} />
              <input required type="date" value={form.toOn} min={form.fromOn} onChange={(e) => setForm({ ...form, toOn: e.target.value })} aria-label="To" className={input} />
              <input required value={form.orderRef} onChange={(e) => setForm({ ...form, orderRef: e.target.value })} placeholder="Order no." aria-label="Order number" className={input} />
              <input type="number" min={0} value={form.monthlyAmount} onChange={(e) => setForm({ ...form, monthlyAmount: e.target.value })} placeholder="₹ per month" aria-label="Monthly amount" className={clsx(input, 'w-28')} />
              <button type="submit" className="px-3 py-1 rounded-lg bg-terracotta hover:bg-terracotta-hover text-ivory text-xs font-semibold">Save</button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
