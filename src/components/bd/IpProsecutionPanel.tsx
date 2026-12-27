import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { StaffMultiPicker } from '../ui/StaffPicker';
import { friendlyError } from '../../lib/errors';
import { rupees } from '../../lib/projects/heads';
import {
  addIpProsecutionEvent,
  fetchIpAnnuities,
  fetchIpDisclosures,
  fetchIpProsecutionEvents,
  markIpAnnuityPaid,
  reviewIpDisclosure,
  saveIpAnnuity,
  saveIpDisclosure,
  type IdfStatus,
  type IpAnnuity,
  type IpDisclosure,
  type IpEventKind,
  type IpKind,
  type IpProsecutionEvent,
} from '../../lib/bd/commercializationApi';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';
const IP_EVENTS: IpEventKind[] = ['PROVISIONAL_FILED', 'COMPLETE_FILED', 'PCT_FILED', 'PUBLISHED', 'FER_ISSUED', 'FER_REPLIED', 'HEARING', 'GRANTED', 'REFUSED', 'ABANDONED', 'ASSIGNMENT'];

const IDF_VARIANT: Record<IdfStatus, 'neutral' | 'warning' | 'success' | 'danger'> = {
  DRAFT: 'neutral',
  SUBMITTED: 'warning',
  BD_SCREENING: 'warning',
  IP_COMMITTEE_APPROVED: 'success',
  FILED: 'success',
  REJECTED: 'danger',
};

function daysUntil(iso: string): number {
  const target = new Date(`${iso}T00:00:00Z`).getTime();
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((target - todayUtc) / 86_400_000);
}

export function IpProsecutionPanel() {
  const { ipIntelligence, divisions, staff, refreshSlice } = useData();
  const { hasPermission } = useAuth();
  const { push } = useToast();

  const canReview = hasPermission(['BD', 'Director', 'MasterAdmin']);
  const canPayAnnuity = hasPermission(['BD', 'FinanceAdmin', 'MasterAdmin']);

  const [subTab, setSubTab] = useState<'idf' | 'prosecution' | 'annuities'>('idf');
  const [disclosures, setDisclosures] = useState<IpDisclosure[]>([]);
  const [selectedIpId, setSelectedIpId] = useState<string>('');
  const [events, setEvents] = useState<IpProsecutionEvent[]>([]);
  const [annuities, setAnnuities] = useState<IpAnnuity[]>([]);
  const [busy, setBusy] = useState(false);

  const [idfForm, setIdfForm] = useState({
    title: '',
    division_code: '',
    ip_kind: 'Patent' as IpKind,
    lead_inventor_staff_id: '',
    co_inventor_staff_ids: [] as string[],
    external_co_inventors: '',
    summary: '',
    commercial_potential: '',
  });
  const [eventForm, setEventForm] = useState({
    event_kind: 'FER_ISSUED' as IpEventKind,
    jurisdiction: 'IN',
    application_no: '',
    event_date: new Date().toISOString().slice(0, 10),
    due_date: '',
    notes: '',
  });
  const [annuityForm, setAnnuityForm] = useState({
    ip_id: '',
    jurisdiction: 'IN',
    annuity_year: '3',
    due_date: new Date().toISOString().slice(0, 10),
    fee_inr: '',
  });

  const load = useCallback(async () => {
    try {
      const [idfs, anns] = await Promise.all([fetchIpDisclosures(), fetchIpAnnuities()]);
      setDisclosures(idfs);
      setAnnuities(anns);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [push]);

  useEffect(() => {
    setSelectedIpId((prev) => prev || ipIntelligence[0]?.id || '');
  }, [ipIntelligence]);

  const loadEvents = useCallback(async (ipId: string) => {
    if (!ipId) {
      setEvents([]);
      return;
    }
    try {
      const rows = await fetchIpProsecutionEvents(ipId);
      setEvents(rows);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadEvents(selectedIpId);
  }, [selectedIpId, loadEvents]);

  const handleSubmitIdf = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const staffCoInventors = idfForm.co_inventor_staff_ids.map((sid) => {
        const s = staff.find((m) => m.ID === sid);
        return s ? `${s.Name} (${s.ID})` : sid;
      });
      const extCoInventors = idfForm.external_co_inventors.split(',').map((s) => s.trim()).filter(Boolean);
      await saveIpDisclosure({
        title: idfForm.title,
        division_code: idfForm.division_code || divisions[0]?.divCode || 'GEN',
        ip_kind: idfForm.ip_kind,
        lead_inventor_staff_id: idfForm.lead_inventor_staff_id || null,
        co_inventors: [...staffCoInventors, ...extCoInventors],
        summary: idfForm.summary,
        commercial_potential: idfForm.commercial_potential,
        submit: true,
      });
      setIdfForm({ title: '', division_code: '', ip_kind: 'Patent', lead_inventor_staff_id: '', co_inventor_staff_ids: [], external_co_inventors: '', summary: '', commercial_potential: '' });
      push('Invention disclosure submitted', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewIdf = async (id: string, status: 'BD_SCREENING' | 'IP_COMMITTEE_APPROVED' | 'FILED' | 'REJECTED') => {
    setBusy(true);
    try {
      const ipId = await reviewIpDisclosure({ idf_id: id, status });
      push(ipId ? `Disclosure marked ${status} (${ipId})` : `Disclosure marked ${status}`, 'success');
      await load();
      if (status === 'FILED') await refreshSlice?.('outputs');
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedIpId) return;
    setBusy(true);
    try {
      await addIpProsecutionEvent({
        ip_id: selectedIpId,
        event_kind: eventForm.event_kind,
        jurisdiction: eventForm.jurisdiction,
        application_no: eventForm.application_no || null,
        event_date: eventForm.event_date,
        due_date: eventForm.due_date || null,
        notes: eventForm.notes,
      });
      setEventForm((f) => ({ ...f, application_no: '', due_date: '', notes: '' }));
      push('Prosecution event recorded', 'success');
      await loadEvents(selectedIpId);
      if (eventForm.event_kind === 'PUBLISHED' || eventForm.event_kind === 'GRANTED') {
        await refreshSlice?.('outputs');
      }
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddAnnuity = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveIpAnnuity({
        ip_id: annuityForm.ip_id || selectedIpId,
        jurisdiction: annuityForm.jurisdiction,
        annuity_year: Number(annuityForm.annuity_year) || 3,
        due_date: annuityForm.due_date,
        fee_inr: Number(annuityForm.fee_inr) || 0,
      });
      setAnnuityForm((f) => ({ ...f, fee_inr: '' }));
      push('Annuity deadline added', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePayAnnuity = async (a: IpAnnuity) => {
    setBusy(true);
    try {
      await markIpAnnuityPaid({ annuity_id: a.id, fee_inr: a.fee_inr });
      push('Annuity marked paid', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {([
          ['idf', `Invention Disclosures (${disclosures.length})`],
          ['prosecution', 'Prosecution Timeline'],
          ['annuities', `Patent Annuities (${annuities.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${subTab === key ? 'bg-terracotta text-ivory' : 'border border-border bg-surface text-text-muted hover:text-text'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'idf' && (
        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted mb-3">Submit Invention Disclosure (IDF)</h3>
            <form onSubmit={handleSubmitIdf} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                required
                placeholder="Invention title"
                className={`${inputCls} sm:col-span-2`}
                value={idfForm.title}
                onChange={(e) => setIdfForm((f) => ({ ...f, title: e.target.value }))}
              />
              <select
                className={inputCls}
                value={idfForm.ip_kind}
                onChange={(e) => setIdfForm((f) => ({ ...f, ip_kind: e.target.value as IpKind }))}
              >
                {(['Patent', 'Copyright', 'Design', 'Trademark', 'TradeSecret'] as const).map((k) => <option key={k}>{k}</option>)}
              </select>
              <select
                className={inputCls}
                value={idfForm.division_code}
                onChange={(e) => setIdfForm((f) => ({ ...f, division_code: e.target.value }))}
              >
                <option value="">Division</option>
                {divisions.map((d) => <option key={d.divCode} value={d.divCode}>{d.divName}</option>)}
              </select>
              <select
                className={inputCls}
                value={idfForm.lead_inventor_staff_id}
                onChange={(e) => setIdfForm((f) => ({ ...f, lead_inventor_staff_id: e.target.value }))}
              >
                <option value="">Lead inventor (optional)</option>
                {staff.map((s) => <option key={s.ID} value={s.ID}>{s.Name}</option>)}
              </select>
              <div className="sm:col-span-2 space-y-1.5">
                <span className="block text-xs text-text-muted">In-house co-inventors</span>
                <StaffMultiPicker
                  values={idfForm.co_inventor_staff_ids}
                  onChange={(ids) => setIdfForm((f) => ({ ...f, co_inventor_staff_ids: ids }))}
                  excludeIds={idfForm.lead_inventor_staff_id ? [idfForm.lead_inventor_staff_id] : []}
                  placeholder="Search co-inventor by name or ID…"
                  ariaLabel="Search co-inventors"
                />
              </div>
              <input
                placeholder="External co-inventors (optional, comma-separated)"
                className={inputCls}
                value={idfForm.external_co_inventors}
                onChange={(e) => setIdfForm((f) => ({ ...f, external_co_inventors: e.target.value }))}
              />
              <div className="sm:col-span-4 flex justify-end">
                <Button size="sm" type="submit" disabled={busy}><Plus size={13} className="mr-1" /> Submit IDF</Button>
              </div>
            </form>
          </Card>

          <Card className="p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-text-muted border-b border-border bg-surface-hover">
                    <th className="py-2 px-4">Code / Title</th>
                    <th className="py-2 px-3">Kind / Div</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Linked IP</th>
                    {canReview && <th className="py-2 px-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {disclosures.length === 0 ? (
                    <tr><td colSpan={5} className="py-4 px-4 text-text-muted">No invention disclosures yet.</td></tr>
                  ) : disclosures.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-mono text-text-muted">{d.idf_code}</div>
                        <div className="font-medium text-text">{d.title}</div>
                      </td>
                      <td className="py-2.5 px-3 text-text-muted">{d.ip_kind} · {d.division_code}</td>
                      <td className="py-2.5 px-3"><Badge variant={IDF_VARIANT[d.status]}>{d.status}</Badge></td>
                      <td className="py-2.5 px-3 font-mono text-text-muted">{d.linked_ip_id || '—'}</td>
                      {canReview && (
                        <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                          {d.status === 'SUBMITTED' && (
                            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleReviewIdf(d.id, 'BD_SCREENING')}>Screen</Button>
                          )}
                          {(d.status === 'SUBMITTED' || d.status === 'BD_SCREENING') && (
                            <>
                              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleReviewIdf(d.id, 'IP_COMMITTEE_APPROVED')}>Approve</Button>
                              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void handleReviewIdf(d.id, 'REJECTED')}>Reject</Button>
                            </>
                          )}
                          {d.status === 'IP_COMMITTEE_APPROVED' && (
                            <Button size="sm" disabled={busy} onClick={() => void handleReviewIdf(d.id, 'FILED')}>Mark Filed</Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {subTab === 'prosecution' && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-semibold uppercase tracking-wider text-text-muted">Select IP Record</label>
            <select
              className={`${inputCls} max-w-md`}
              value={selectedIpId}
              onChange={(e) => setSelectedIpId(e.target.value)}
            >
              <option value="">Choose patent / IP</option>
              {ipIntelligence.map((ip) => <option key={ip.id} value={ip.id}>{ip.id} — {ip.title} ({ip.status})</option>)}
            </select>
          </div>

          <div className="overflow-x-auto border border-border rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-text-muted border-b border-border bg-surface-hover">
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Event</th>
                  <th className="py-2 px-3">Jurisdiction</th>
                  <th className="py-2 px-3">Due Date</th>
                  <th className="py-2 px-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {events.length === 0 ? (
                  <tr><td colSpan={5} className="py-3 px-3 text-text-muted">No prosecution events logged for this IP record.</td></tr>
                ) : events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2 px-3 font-mono">{ev.event_date}</td>
                    <td className="py-2 px-3 font-medium text-text">{ev.event_kind}</td>
                    <td className="py-2 px-3 text-text-muted">{ev.jurisdiction} {ev.application_no ? `· ${ev.application_no}` : ''}</td>
                    <td className="py-2 px-3 font-mono text-text-muted">{ev.due_date || '—'}</td>
                    <td className="py-2 px-3 text-text-muted">{ev.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {canReview && selectedIpId && (
            <form onSubmit={handleAddEvent} className="grid grid-cols-1 sm:grid-cols-6 gap-2">
              <select
                className={inputCls}
                value={eventForm.event_kind}
                onChange={(e) => setEventForm((f) => ({ ...f, event_kind: e.target.value as IpEventKind }))}
              >
                {IP_EVENTS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <input
                placeholder="Jurisdiction"
                className={inputCls}
                value={eventForm.jurisdiction}
                onChange={(e) => setEventForm((f) => ({ ...f, jurisdiction: e.target.value }))}
              />
              <input
                type="date"
                className={inputCls}
                value={eventForm.event_date}
                onChange={(e) => setEventForm((f) => ({ ...f, event_date: e.target.value }))}
              />
              <input
                type="date"
                className={inputCls}
                value={eventForm.due_date}
                onChange={(e) => setEventForm((f) => ({ ...f, due_date: e.target.value }))}
              />
              <input
                placeholder="Notes / app no."
                className={inputCls}
                value={eventForm.notes}
                onChange={(e) => setEventForm((f) => ({ ...f, notes: e.target.value }))}
              />
              <Button size="sm" type="submit" disabled={busy}>Log Event</Button>
            </form>
          )}
        </Card>
      )}

      {subTab === 'annuities' && (
        <div className="space-y-4">
          {canPayAnnuity && (
            <Card className="p-4">
              <form onSubmit={handleAddAnnuity} className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                <select
                  required
                  className={`${inputCls} sm:col-span-2`}
                  value={annuityForm.ip_id}
                  onChange={(e) => setAnnuityForm((f) => ({ ...f, ip_id: e.target.value }))}
                >
                  <option value="">Select IP</option>
                  {ipIntelligence.map((ip) => <option key={ip.id} value={ip.id}>{ip.id} — {ip.title}</option>)}
                </select>
                <input
                  required
                  type="number"
                  min="1"
                  max="25"
                  placeholder="Year"
                  className={inputCls}
                  value={annuityForm.annuity_year}
                  onChange={(e) => setAnnuityForm((f) => ({ ...f, annuity_year: e.target.value }))}
                />
                <input
                  required
                  type="date"
                  className={inputCls}
                  value={annuityForm.due_date}
                  onChange={(e) => setAnnuityForm((f) => ({ ...f, due_date: e.target.value }))}
                />
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Fee ₹"
                  className={inputCls}
                  value={annuityForm.fee_inr}
                  onChange={(e) => setAnnuityForm((f) => ({ ...f, fee_inr: e.target.value }))}
                />
                <Button size="sm" type="submit" disabled={busy}>Add Annuity</Button>
              </form>
            </Card>
          )}

          <Card className="p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-text-muted border-b border-border bg-surface-hover">
                    <th className="py-2 px-4">IP ID / Jurisdiction</th>
                    <th className="py-2 px-3">Year</th>
                    <th className="py-2 px-3">Due Date</th>
                    <th className="py-2 px-3 text-right">Fee</th>
                    <th className="py-2 px-3">Status</th>
                    {canPayAnnuity && <th className="py-2 px-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {annuities.length === 0 ? (
                    <tr><td colSpan={6} className="py-4 px-4 text-text-muted">No patent annuities scheduled yet.</td></tr>
                  ) : annuities.map((a) => {
                    const left = daysUntil(a.due_date);
                    const urgent = a.status !== 'PAID' && a.status !== 'WAIVED' && left <= 90;
                    return (
                      <tr key={a.id}>
                        <td className="py-2.5 px-4 font-mono text-text">{a.ip_id} · {a.jurisdiction}</td>
                        <td className="py-2.5 px-3">Year {a.annuity_year}</td>
                        <td className="py-2.5 px-3 font-mono">
                          {a.due_date}{' '}
                          {urgent && (
                            <span className="text-danger font-semibold">({left < 0 ? 'overdue' : `${left}d`})</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">{rupees(a.fee_inr)}</td>
                        <td className="py-2.5 px-3"><Badge variant={a.status === 'PAID' ? 'success' : urgent ? 'danger' : 'warning'}>{a.status}</Badge></td>
                        {canPayAnnuity && (
                          <td className="py-2.5 px-3 text-right">
                            {a.status !== 'PAID' && a.status !== 'WAIVED' && (
                              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handlePayAnnuity(a)}>Mark Paid</Button>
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
        </div>
      )}
    </div>
  );
}
