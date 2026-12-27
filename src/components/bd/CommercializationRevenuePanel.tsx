import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import { rupees } from '../../lib/projects/heads';
import {
  advanceRevenueDistribution,
  createRevenueDistribution,
  createTechTransfer,
  fetchRevenueBeneficiaries,
  fetchRevenueDistributions,
  fetchServiceRequests,
  fetchTechTransfersDetailed,
  fetchTransferMilestones,
  recordMilestoneReceipt,
  saveTransferMilestone,
  setRevenueBeneficiaries,
  updateTransferTerms,
  type BdDistributionStatus,
  type BdExclusivity,
  type BdMilestoneKind,
  type BdRevenueBeneficiary,
  type BdRevenueDistribution,
  type BdRevenueSourceKind,
  type BdServiceRequest,
  type BdTransferDetailed,
  type BdTransferMilestone,
} from '../../lib/bd/commercializationApi';
import { fetchBdOrganizations, type BdOrganization } from '../../lib/bd/crmApi';
import { fetchAllTechnologies, type InstituteTechnology } from '../../lib/bd/schemesApi';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

const DIST_VARIANT: Record<BdDistributionStatus, 'neutral' | 'warning' | 'success' | 'danger'> = {
  DRAFT: 'neutral',
  BD_VERIFIED: 'warning',
  FINANCE_APPROVED: 'warning',
  DIRECTOR_APPROVED: 'success',
  DISBURSED: 'success',
};

function currentFy(): string {
  const now = new Date();
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

export function CommercializationRevenuePanel() {
  const { hasPermission } = useAuth();
  const { staff, refreshSlice } = useData();
  const { push } = useToast();

  const canBd = hasPermission(['BD', 'PME', 'Director', 'MasterAdmin']);
  const canCreateTransfer = hasPermission(['BD', 'PME', 'MasterAdmin']);
  const canVerifyBd = hasPermission(['BD', 'MasterAdmin']);
  const canFinance = hasPermission(['FinanceAdmin', 'MasterAdmin']);
  const canDirector = hasPermission(['Director', 'MasterAdmin']);

  const [transfers, setTransfers] = useState<BdTransferDetailed[]>([]);
  const [milestones, setMilestones] = useState<BdTransferMilestone[]>([]);
  const [services, setServices] = useState<BdServiceRequest[]>([]);
  const [orgs, setOrgs] = useState<BdOrganization[]>([]);
  const [technologies, setTechnologies] = useState<InstituteTechnology[]>([]);
  const [showAddTransfer, setShowAddTransfer] = useState(false);
  const [ttForm, setTtForm] = useState({
    technology_id: '',
    technology_title: '',
    organization_id: '',
    licensee: '',
    licensee_type: 'Industry',
    agreement_type: 'License',
    agreement_date: '',
    value_lakhs: '',
    division_code: '',
    exclusivity: 'NON_EXCLUSIVE' as BdExclusivity,
    territory: 'India',
    royalty_pct: '',
    license_term_years: '',
  });
  const [distributions, setDistributions] = useState<BdRevenueDistribution[]>([]);
  const [selectedDistId, setSelectedDistId] = useState<string | null>(null);
  const [beneficiaries, setBeneficiaries] = useState<BdRevenueBeneficiary[]>([]);
  const [busy, setBusy] = useState(false);

  const [editingTransferId, setEditingTransferId] = useState<string | null>(null);
  const [termsForm, setTermsForm] = useState<{
    exclusivity: BdExclusivity;
    territory: string;
    royalty_pct: string;
    license_term_years: string;
  }>({ exclusivity: 'NON_EXCLUSIVE', territory: 'India', royalty_pct: '', license_term_years: '' });

  const [msForm, setMsForm] = useState({
    transfer_id: '',
    milestone_kind: 'UPFRONT' as BdMilestoneKind,
    title: '',
    due_date: '',
    expected_amount_inr: '',
  });
  const [receiptRef, setReceiptRef] = useState('');

  const [distForm, setDistForm] = useState({
    source_kind: 'LICENSING' as BdRevenueSourceKind,
    fiscal_year: currentFy(),
    gross_receipt_inr: '',
    deductions_inr: '0',
    payment_id: '',
    remarks: '',
  });
  const [benDraft, setBenDraft] = useState<{ staff_id: string; beneficiary_name: string; share_pct: string }[]>([
    { staff_id: '', beneficiary_name: '', share_pct: '100' },
  ]);

  const load = useCallback(async () => {
    try {
      const [tt, ms, dist, sr] = await Promise.all([
        fetchTechTransfersDetailed(),
        fetchTransferMilestones(),
        fetchRevenueDistributions(),
        fetchServiceRequests(),
      ]);
      setServices(sr);
      setTransfers(tt);
      setMilestones(ms);
      setDistributions(dist);
      setSelectedDistId((prev) => prev ?? dist[0]?.id ?? null);
    } catch (e) {
      push(friendlyError(e), 'error');
    }
    fetchBdOrganizations().then(setOrgs, () => {});
    fetchAllTechnologies().then(setTechnologies, () => {});
  }, [push]);

  const loadBeneficiaries = useCallback(async (id: string | null) => {
    if (!id) {
      setBeneficiaries([]);
      setBenDraft([{ staff_id: '', beneficiary_name: '', share_pct: '100' }]);
      return;
    }
    try {
      const rows = await fetchRevenueBeneficiaries(id);
      setBeneficiaries(rows);
      if (rows.length > 0) {
        setBenDraft(rows.map((r) => ({
          staff_id: r.staff_id ?? '',
          beneficiary_name: r.beneficiary_name,
          share_pct: String(r.share_pct),
        })));
      } else {
        setBenDraft([{ staff_id: '', beneficiary_name: '', share_pct: '100' }]);
      }
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadBeneficiaries(selectedDistId);
  }, [selectedDistId, loadBeneficiaries]);

  const selectedDist = distributions.find((d) => d.id === selectedDistId) ?? null;

  const startEditTerms = (t: BdTransferDetailed) => {
    setEditingTransferId(t.id);
    setTermsForm({
      exclusivity: t.exclusivity,
      territory: t.territory,
      royalty_pct: t.royalty_pct != null ? String(t.royalty_pct) : '',
      license_term_years: t.license_term_years != null ? String(t.license_term_years) : '',
    });
  };

  const handleSaveTerms = async (e: FormEvent, transferId: string) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateTransferTerms({
        transfer_id: transferId,
        exclusivity: termsForm.exclusivity,
        territory: termsForm.territory.trim() || 'India',
        royalty_pct: termsForm.royalty_pct ? Number(termsForm.royalty_pct) : null,
        license_term_years: termsForm.license_term_years ? Number(termsForm.license_term_years) : null,
      });
      setEditingTransferId(null);
      push('Licensing terms updated', 'success');
      await Promise.all([load(), refreshSlice?.('partnerships')]);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMilestone = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveTransferMilestone({
        transfer_id: msForm.transfer_id,
        milestone_kind: msForm.milestone_kind,
        title: msForm.title,
        due_date: msForm.due_date || null,
        expected_amount_inr: Number(msForm.expected_amount_inr) || 0,
      });
      setMsForm({ transfer_id: '', milestone_kind: 'UPFRONT', title: '', due_date: '', expected_amount_inr: '' });
      push('Payment milestone added', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordReceipt = async (m: BdTransferMilestone) => {
    setBusy(true);
    try {
      await recordMilestoneReceipt({
        milestone_id: m.id,
        received_amount_inr: m.expected_amount_inr,
        payment_ref: receiptRef.trim() || null,
      });
      setReceiptRef('');
      push('Receipt confirmed', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  // Received money that is not shared yet. A draft may be worked out again.
  const payments = useMemo(() => {
    const shared = new Set(distributions
      .filter((d) => d.status !== 'DRAFT')
      .flatMap((d) => [d.transfer_milestone_id, d.service_request_id]));
    const rows = distForm.source_kind === 'LICENSING'
      ? milestones.filter((m) => m.status === 'RECEIVED').map((m) => ({
        id: m.id,
        label: `${transfers.find((t) => t.id === m.transfer_id)?.licensee ?? 'Licence'} · ${m.title}`,
        gross: m.received_amount_inr ?? 0,
        deductions: 0,
      }))
      : services
        .filter((r) => r.service_kind === (distForm.source_kind === 'CONSULTANCY' ? 'CNP' : 'TSP') && ['PAID', 'CLOSED'].includes(r.status))
        .map((r) => ({
          id: r.id,
          label: `${r.request_code} · ${r.title}`,
          gross: r.paid_amount_inr ?? r.total_inr,
          deductions: r.gst_inr,
        }));
    return rows.filter((r) => !shared.has(r.id));
  }, [distributions, milestones, services, transfers, distForm.source_kind]);

  const choosePayment = (id: string) => {
    const p = payments.find((x) => x.id === id);
    setDistForm((f) => ({
      ...f,
      payment_id: id,
      gross_receipt_inr: p ? String(p.gross) : '',
      deductions_inr: p ? String(p.deductions) : '0',
    }));
  };

  const handleCreateDistribution = async (e: FormEvent) => {
    e.preventDefault();
    const licensing = distForm.source_kind === 'LICENSING';
    setBusy(true);
    try {
      const id = await createRevenueDistribution({
        source_kind: distForm.source_kind,
        fiscal_year: distForm.fiscal_year,
        gross_receipt_inr: Number(distForm.gross_receipt_inr) || 0,
        deductions_inr: Number(distForm.deductions_inr) || 0,
        transfer_id: licensing ? milestones.find((m) => m.id === distForm.payment_id)?.transfer_id ?? null : null,
        transfer_milestone_id: licensing ? distForm.payment_id : null,
        service_request_id: licensing ? null : distForm.payment_id,
        remarks: distForm.remarks || null,
      });
      setDistForm({ source_kind: 'LICENSING', fiscal_year: currentFy(), gross_receipt_inr: '', deductions_inr: '0', payment_id: '', remarks: '' });
      setSelectedDistId(id);
      push('Revenue distribution calculated from CSIR rules', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBeneficiaries = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedDist) return;
    setBusy(true);
    try {
      await setRevenueBeneficiaries(
        selectedDist.id,
        benDraft.map((b) => ({
          staff_id: b.staff_id || null,
          beneficiary_name: b.beneficiary_name,
          share_pct: Number(b.share_pct) || 0,
        })),
      );
      push('Beneficiary split saved', 'success');
      await loadBeneficiaries(selectedDist.id);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAdvance = async (action: 'BD_VERIFY' | 'FINANCE_APPROVE' | 'DIRECTOR_APPROVE' | 'DISBURSE') => {
    if (!selectedDist) return;
    setBusy(true);
    try {
      await advanceRevenueDistribution(selectedDist.id, action, receiptRef.trim() || null);
      setReceiptRef('');
      push(`Distribution updated (${action})`, 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTransfer = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await createTechTransfer({
        technology_id: ttForm.technology_id || null,
        technology_title: ttForm.technology_title,
        organization_id: ttForm.organization_id || null,
        licensee: ttForm.licensee,
        licensee_type: ttForm.licensee_type,
        agreement_type: ttForm.agreement_type,
        agreement_date: ttForm.agreement_date || null,
        value_lakhs: ttForm.value_lakhs ? Number(ttForm.value_lakhs) : null,
        division_code: ttForm.division_code || null,
        exclusivity: ttForm.exclusivity,
        territory: ttForm.territory,
        royalty_pct: ttForm.royalty_pct ? Number(ttForm.royalty_pct) : null,
        license_term_years: ttForm.license_term_years ? Number(ttForm.license_term_years) : null,
        status: 'Signed',
      });
      setTtForm({
        technology_id: '', technology_title: '', organization_id: '', licensee: '',
        licensee_type: 'Industry', agreement_type: 'License', agreement_date: '',
        value_lakhs: '', division_code: '', exclusivity: 'NON_EXCLUSIVE', territory: 'India',
        royalty_pct: '', license_term_years: '',
      });
      setShowAddTransfer(false);
      push('Technology transfer recorded', 'success');
      await Promise.all([load(), refreshSlice?.('partnerships')]);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-text-muted">
              Tech Transfer Terms &amp; Royalty Schedule
            </h3>
            <p className="text-xs text-text-muted mt-0.5">
              Track exclusivity, royalty %, upfront fees, and Finance-confirmed receipts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCreateTransfer && (
              <Button size="sm" variant="secondary" onClick={() => setShowAddTransfer((v) => !v)}>
                <Plus size={14} className="mr-1" /> {showAddTransfer ? 'Cancel' : 'Record Tech Transfer'}
              </Button>
            )}
            {canFinance && (
              <input
                placeholder="Receipt / UTR reference"
                className={`${inputCls} max-w-[220px]`}
                value={receiptRef}
                onChange={(e) => setReceiptRef(e.target.value)}
              />
            )}
          </div>
        </div>

        {showAddTransfer && canCreateTransfer && (
          <form onSubmit={(e) => void handleCreateTransfer(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-lg border border-border bg-surface-hover/50 p-3.5">
            <select
              aria-label="Catalog technology"
              className={inputCls}
              value={ttForm.technology_id}
              onChange={(e) => {
                const tech = technologies.find((t) => t.id === e.target.value);
                setTtForm((f) => ({
                  ...f,
                  technology_id: e.target.value,
                  technology_title: tech ? tech.title : f.technology_title,
                  division_code: tech ? tech.division_code : f.division_code,
                }));
              }}
            >
              <option value="">Link catalog technology (optional)</option>
              {technologies.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
            <input
              required
              placeholder="Technology title"
              className={inputCls}
              value={ttForm.technology_title}
              onChange={(e) => setTtForm((f) => ({ ...f, technology_title: e.target.value }))}
            />
            <select
              aria-label="CRM client organization"
              className={inputCls}
              value={ttForm.organization_id}
              onChange={(e) => {
                const org = orgs.find((o) => o.id === e.target.value);
                const mappedType = org?.org_type === 'STARTUP' ? 'Startup'
                  : org?.org_type === 'PSU' ? 'PSU'
                    : org?.org_type === 'GOVT_MINISTRY' ? 'Government'
                      : 'Industry';
                setTtForm((f) => ({
                  ...f,
                  organization_id: e.target.value,
                  licensee: org ? org.name : f.licensee,
                  licensee_type: org ? mappedType : f.licensee_type,
                }));
              }}
            >
              <option value="">Link CRM client (optional)</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <input
              required
              placeholder="Licensee / partner firm"
              className={inputCls}
              value={ttForm.licensee}
              onChange={(e) => setTtForm((f) => ({ ...f, licensee: e.target.value }))}
            />
            <select className={inputCls} value={ttForm.licensee_type} onChange={(e) => setTtForm((f) => ({ ...f, licensee_type: e.target.value }))}>
              {['Industry', 'Startup', 'PSU', 'Government', 'Other'].map((t) => <option key={t}>{t}</option>)}
            </select>
            <select className={inputCls} value={ttForm.agreement_type} onChange={(e) => setTtForm((f) => ({ ...f, agreement_type: e.target.value }))}>
              {['License', 'Know-how Transfer', 'Joint Development', 'Consultancy', 'Sponsored'].map((t) => <option key={t}>{t}</option>)}
            </select>
            <input type="date" aria-label="Agreement date" className={inputCls} value={ttForm.agreement_date} onChange={(e) => setTtForm((f) => ({ ...f, agreement_date: e.target.value }))} />
            <input type="number" min="0" step="0.01" placeholder="Value (₹ lakhs)" className={inputCls} value={ttForm.value_lakhs} onChange={(e) => setTtForm((f) => ({ ...f, value_lakhs: e.target.value }))} />
            <select className={inputCls} value={ttForm.exclusivity} onChange={(e) => setTtForm((f) => ({ ...f, exclusivity: e.target.value as BdExclusivity }))}>
              <option value="NON_EXCLUSIVE">NON_EXCLUSIVE</option>
              <option value="EXCLUSIVE">EXCLUSIVE</option>
              <option value="CO_EXCLUSIVE">CO_EXCLUSIVE</option>
            </select>
            <input placeholder="Territory" className={inputCls} value={ttForm.territory} onChange={(e) => setTtForm((f) => ({ ...f, territory: e.target.value }))} />
            <input type="number" min="0" max="100" step="0.1" placeholder="Royalty %" className={inputCls} value={ttForm.royalty_pct} onChange={(e) => setTtForm((f) => ({ ...f, royalty_pct: e.target.value }))} />
            <input type="number" min="1" placeholder="Term (years)" className={inputCls} value={ttForm.license_term_years} onChange={(e) => setTtForm((f) => ({ ...f, license_term_years: e.target.value }))} />
            <div className="sm:col-span-3 flex justify-end">
              <Button size="sm" type="submit" disabled={busy}>Save Tech Transfer</Button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto border border-border rounded-lg">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-text-muted border-b border-border bg-surface-hover">
                <th className="py-2 px-3">Technology / Licensee</th>
                <th className="py-2 px-3">Terms</th>
                <th className="py-2 px-3">Milestones</th>
                <th className="py-2 px-3 text-right">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {transfers.length === 0 ? (
                <tr><td colSpan={4} className="py-3 px-3 text-text-muted">No tech transfer agreements yet.</td></tr>
              ) : transfers.map((t) => {
                const tms = milestones.filter((m) => m.transfer_id === t.id);
                return (
                  <tr key={t.id} className="align-top">
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-text">{t.technology_title}</div>
                      <div className="text-text-muted">{t.licensee} · {t.agreement_type}</div>
                    </td>
                    <td className="py-2.5 px-3 text-text-muted">
                      <div>{t.exclusivity} · {t.territory}</div>
                      <div>{t.royalty_pct != null ? `${t.royalty_pct}% royalty` : 'No royalty %'}{t.license_term_years ? ` · ${t.license_term_years}y` : ''}</div>
                      {canBd && editingTransferId === t.id ? (
                        <form onSubmit={(e) => void handleSaveTerms(e, t.id)} className="mt-2 space-y-1.5 min-w-[200px]">
                          <select
                            className={inputCls}
                            value={termsForm.exclusivity}
                            onChange={(e) => setTermsForm((f) => ({ ...f, exclusivity: e.target.value as BdExclusivity }))}
                          >
                            <option value="NON_EXCLUSIVE">NON_EXCLUSIVE</option>
                            <option value="EXCLUSIVE">EXCLUSIVE</option>
                            <option value="CO_EXCLUSIVE">CO_EXCLUSIVE</option>
                          </select>
                          <input
                            placeholder="Territory"
                            className={inputCls}
                            value={termsForm.territory}
                            onChange={(e) => setTermsForm((f) => ({ ...f, territory: e.target.value }))}
                          />
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              placeholder="Royalty %"
                              className={inputCls}
                              value={termsForm.royalty_pct}
                              onChange={(e) => setTermsForm((f) => ({ ...f, royalty_pct: e.target.value }))}
                            />
                            <input
                              type="number"
                              min="1"
                              placeholder="Years"
                              className={inputCls}
                              value={termsForm.license_term_years}
                              onChange={(e) => setTermsForm((f) => ({ ...f, license_term_years: e.target.value }))}
                            />
                          </div>
                          <div className="flex gap-1.5">
                            <Button size="sm" type="submit" disabled={busy}>Save</Button>
                            <Button size="sm" variant="ghost" type="button" onClick={() => setEditingTransferId(null)}>Cancel</Button>
                          </div>
                        </form>
                      ) : canBd ? (
                        <button
                          type="button"
                          onClick={() => startEditTerms(t)}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-brand-blue hover:underline"
                        >
                          <Pencil size={11} /> Edit terms
                        </button>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 space-y-1.5">
                      {tms.length === 0 ? (
                        <span className="text-text-muted">None scheduled</span>
                      ) : tms.map((m) => (
                        <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-2 py-1">
                          <div>
                            <span className="font-medium text-text">{m.title}</span>{' '}
                            <span className="text-text-muted">({m.milestone_kind}) · {rupees(m.expected_amount_inr)}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant={m.status === 'RECEIVED' ? 'success' : m.status === 'OVERDUE' ? 'danger' : 'warning'}>{m.status}</Badge>
                            {canFinance && m.status !== 'RECEIVED' && m.status !== 'WAIVED' && (
                              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleRecordReceipt(m)}>
                                Record Receipt
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-text">
                      {t.value_lakhs != null ? `₹${t.value_lakhs.toLocaleString('en-IN')} L` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {canBd && transfers.length > 0 && (
          <form onSubmit={handleAddMilestone} className="grid grid-cols-1 sm:grid-cols-6 gap-2 pt-1">
            <select
              required
              className={inputCls}
              value={msForm.transfer_id}
              onChange={(e) => setMsForm((f) => ({ ...f, transfer_id: e.target.value }))}
            >
              <option value="">Select transfer</option>
              {transfers.map((t) => <option key={t.id} value={t.id}>{t.technology_title}</option>)}
            </select>
            <select
              className={inputCls}
              value={msForm.milestone_kind}
              onChange={(e) => setMsForm((f) => ({ ...f, milestone_kind: e.target.value as BdMilestoneKind }))}
            >
              <option value="UPFRONT">UPFRONT</option>
              <option value="MILESTONE">MILESTONE</option>
              <option value="ROYALTY">ROYALTY</option>
              <option value="ANNUAL_MINIMUM">ANNUAL_MINIMUM</option>
              <option value="RENEWAL">RENEWAL</option>
            </select>
            <input
              required
              placeholder="Milestone title"
              className={inputCls}
              value={msForm.title}
              onChange={(e) => setMsForm((f) => ({ ...f, title: e.target.value }))}
            />
            <input
              type="date"
              className={inputCls}
              value={msForm.due_date}
              onChange={(e) => setMsForm((f) => ({ ...f, due_date: e.target.value }))}
            />
            <input
              required
              type="number"
              min="0"
              step="0.01"
              placeholder="Amount ₹"
              className={inputCls}
              value={msForm.expected_amount_inr}
              onChange={(e) => setMsForm((f) => ({ ...f, expected_amount_inr: e.target.value }))}
            />
            <Button size="sm" type="submit" disabled={busy}><Plus size={13} className="mr-1" /> Add</Button>
          </form>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-4 space-y-3 lg:col-span-1">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            CSIR Revenue-Sharing Ledger ({distributions.length})
          </h3>
          {(canBd || canFinance) && (
            <form onSubmit={handleCreateDistribution} className="space-y-2 border-b border-border pb-3">
              <div className="grid grid-cols-2 gap-2">
                <select
                  className={inputCls}
                  value={distForm.source_kind}
                  onChange={(e) => setDistForm((f) => ({ ...f, source_kind: e.target.value as BdRevenueSourceKind, payment_id: '', gross_receipt_inr: '', deductions_inr: '0' }))}
                >
                  <option value="LICENSING">LICENSING</option>
                  <option value="CONSULTANCY">CONSULTANCY</option>
                  <option value="TESTING">TESTING</option>
                </select>
                <input
                  required
                  placeholder="FY (e.g. 2026-27)"
                  className={inputCls}
                  value={distForm.fiscal_year}
                  onChange={(e) => setDistForm((f) => ({ ...f, fiscal_year: e.target.value }))}
                />
              </div>
              <select
                required
                aria-label="Payment to share"
                className={inputCls}
                value={distForm.payment_id}
                onChange={(e) => choosePayment(e.target.value)}
              >
                <option value="">{payments.length ? 'Choose the received payment…' : 'No received payment left to share'}</option>
                {payments.map((p) => <option key={p.id} value={p.id}>{p.label} · {rupees(p.gross)}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder="Gross ₹"
                  className={inputCls}
                  value={distForm.gross_receipt_inr}
                  onChange={(e) => setDistForm((f) => ({ ...f, gross_receipt_inr: e.target.value }))}
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Deductions ₹"
                  className={inputCls}
                  value={distForm.deductions_inr}
                  onChange={(e) => setDistForm((f) => ({ ...f, deductions_inr: e.target.value }))}
                />
              </div>
              <Button size="sm" className="w-full" type="submit" disabled={busy}>Calculate Distribution</Button>
            </form>
          )}
          <ul className="divide-y divide-border max-h-80 overflow-y-auto">
            {distributions.length === 0 ? (
              <li className="py-2 text-xs text-text-muted">No distributions recorded yet.</li>
            ) : distributions.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => setSelectedDistId(d.id)}
                  className={`w-full text-left py-2.5 px-2 rounded hover:bg-surface-hover ${selectedDistId === d.id ? 'bg-surface-hover' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-text">{d.source_kind} · {d.fiscal_year}</span>
                    <Badge variant={DIST_VARIANT[d.status]}>{d.status}</Badge>
                  </div>
                  <div className="text-xs font-mono text-text-muted mt-0.5">Net {rupees(d.distributable_inr)}</div>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-5 lg:col-span-2 space-y-4">
          {!selectedDist ? (
            <p className="text-sm text-text-muted">Select or create a revenue distribution to review splits and approvals.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h4 className="text-base font-semibold text-text">{selectedDist.source_kind} · FY {selectedDist.fiscal_year}</h4>
                  <p className="text-xs text-text-muted">
                    Rule snapshot: Lab {selectedDist.rule_snapshot.lab_pct ?? 0}% / HQ {selectedDist.rule_snapshot.csir_hq_pct ?? 0}% / Pool {selectedDist.rule_snapshot.team_pool_pct ?? 0}%
                  </p>
                </div>
                <Badge variant={DIST_VARIANT[selectedDist.status]}>{selectedDist.status}</Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-lg border border-border bg-surface-hover p-3">
                  <div className="text-text-muted">Distributable</div>
                  <div className="font-mono font-semibold text-text mt-0.5">{rupees(selectedDist.distributable_inr)}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-3">
                  <div className="text-text-muted">Lab Share</div>
                  <div className="font-mono font-semibold text-text mt-0.5">{rupees(selectedDist.lab_share_inr)}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-3">
                  <div className="text-text-muted">CSIR HQ Share</div>
                  <div className="font-mono font-semibold text-text mt-0.5">{rupees(selectedDist.csir_hq_share_inr)}</div>
                </div>
                <div className="rounded-lg border border-border bg-surface-hover p-3">
                  <div className="text-text-muted">Inventor / Team Pool</div>
                  <div className="font-mono font-semibold text-terracotta mt-0.5">{rupees(selectedDist.team_pool_inr)}</div>
                </div>
              </div>

              <div className="space-y-2">
                <h5 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Beneficiaries ({beneficiaries.length})</h5>
                {beneficiaries.length > 0 && (
                  <div className="overflow-x-auto border border-border rounded-lg">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-text-muted border-b border-border bg-surface-hover">
                          <th className="py-1.5 px-3">Beneficiary</th>
                          <th className="py-1.5 px-3 text-right">Share %</th>
                          <th className="py-1.5 px-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {beneficiaries.map((b) => (
                          <tr key={b.id}>
                            <td className="py-1.5 px-3 text-text">{b.beneficiary_name}</td>
                            <td className="py-1.5 px-3 text-right font-mono">{b.share_pct}%</td>
                            <td className="py-1.5 px-3 text-right font-mono text-text">{rupees(b.amount_inr)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {canBd && selectedDist.status === 'DRAFT' && (
                  <form onSubmit={handleSaveBeneficiaries} className="space-y-2 pt-1">
                    {benDraft.map((row, i) => (
                      <div key={i} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_5rem_auto] gap-2 items-center">
                        <select
                          className={inputCls}
                          value={row.staff_id}
                          onChange={(e) => {
                            const s = staff.find((st) => st.ID === e.target.value);
                            setBenDraft((prev) => prev.map((r, idx) => idx === i ? { ...r, staff_id: e.target.value, beneficiary_name: s ? s.Name : r.beneficiary_name } : r));
                          }}
                        >
                          <option value="">Staff (optional)</option>
                          {staff.map((s) => <option key={s.ID} value={s.ID}>{s.Name}</option>)}
                        </select>
                        <input
                          required
                          placeholder="Beneficiary name"
                          className={`${inputCls} sm:col-span-2`}
                          value={row.beneficiary_name}
                          onChange={(e) => setBenDraft((prev) => prev.map((r, idx) => idx === i ? { ...r, beneficiary_name: e.target.value } : r))}
                        />
                        <input
                          required
                          type="number"
                          min="0.01"
                          max="100"
                          step="0.01"
                          placeholder="%"
                          className={inputCls}
                          value={row.share_pct}
                          onChange={(e) => setBenDraft((prev) => prev.map((r, idx) => idx === i ? { ...r, share_pct: e.target.value } : r))}
                        />
                        {benDraft.length > 1 && (
                          <button
                            type="button"
                            aria-label="Remove beneficiary row"
                            onClick={() => setBenDraft((prev) => prev.filter((_, idx) => idx !== i))}
                            className="p-1.5 text-text-muted hover:text-danger"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="ghost" type="button" onClick={() => setBenDraft((prev) => [...prev, { staff_id: '', beneficiary_name: '', share_pct: '0' }])}>
                        + Add Row
                      </Button>
                      <Button size="sm" variant="secondary" type="submit" disabled={busy}>Save Split (100%)</Button>
                    </div>
                  </form>
                )}
              </div>

              <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                {canVerifyBd && selectedDist.status === 'DRAFT' && (
                  <Button size="sm" disabled={busy} onClick={() => void handleAdvance('BD_VERIFY')}>Verify (BD)</Button>
                )}
                {canFinance && selectedDist.status === 'BD_VERIFIED' && (
                  <Button size="sm" disabled={busy} onClick={() => void handleAdvance('FINANCE_APPROVE')}>Approve (Finance)</Button>
                )}
                {canDirector && selectedDist.status === 'FINANCE_APPROVED' && (
                  <Button size="sm" disabled={busy} onClick={() => void handleAdvance('DIRECTOR_APPROVE')}>Approve (Director)</Button>
                )}
                {canFinance && selectedDist.status === 'DIRECTOR_APPROVED' && (
                  <Button size="sm" disabled={busy} onClick={() => void handleAdvance('DISBURSE')}>Mark Disbursed (Finance)</Button>
                )}
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
