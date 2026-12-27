import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { friendlyError } from '../lib/errors';
import { fetchProjectSchemes } from '../lib/bd/schemesApi';
import { BUDGET_HEADS, fiscalYearOf, type BudgetHead } from '../lib/projects/heads';
import {
  projectCancelOrArchive,
  projectOnboardDirect,
  projectUpdateMetadata,
  type OnboardBudgetLine,
  type OnboardSanctionedPosition,
} from '../lib/projects/onboardingApi';
import { SCHEMES } from '../lib/projects/schemes';
import { PROJECT_STAGES, STAGE_LABELS, projectStage } from '../lib/projects/stage';
import type { ProjectInfo, ProjectSchemeRecord, ProjectStage } from '../types';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  project?: ProjectInfo | null;
}

const CATEGORIES = ['Sponsored', 'Consultancy', 'In-house', 'Collaborative', 'Grant-in-Aid', 'Technical Services'];
const FUND_TYPES = ['CSIR', 'Internal', 'External', 'Industrial', 'Government', 'International'];
const SPONSOR_TYPES = ['Government', 'Industry', 'PSU', 'Academic', 'International', 'CSIR-Internal'];

const inputCls = 'w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm text-text focus:ring-2 focus:ring-focus-blue outline-none';

interface FormState {
  ProjectID: string;
  ProjectNo: string;
  ProjectName: string;
  track: string;
  ProjectCategory: string;
  FundType: string;
  SponsorerType: string;
  SponsorerName: string;
  stage: ProjectStage;
  StartDate: string;
  CompletioDate: string;
  SanctionedCost: string;
  piStaffId: string;
  piNameFallback: string;
  DivisionCode: string;
  ApprovalAuthority: string;
  Extension: string;
  sanctionRef: string;
  sanctionDate: string;
  mouId: string;
  overheadPct: string;
  gstApplicable: boolean;
}

const EMPTY: FormState = {
  ProjectID: '',
  ProjectNo: '',
  ProjectName: '',
  track: 'GAP',
  ProjectCategory: '',
  FundType: 'External',
  SponsorerType: 'Government',
  SponsorerName: '',
  stage: 'SANCTIONED',
  StartDate: '',
  CompletioDate: '',
  SanctionedCost: '',
  piStaffId: '',
  piNameFallback: '',
  DivisionCode: '',
  ApprovalAuthority: '',
  Extension: '',
  sanctionRef: '',
  sanctionDate: '',
  mouId: '',
  overheadPct: '',
  gstApplicable: false,
};

export function ProjectFormModal({ isOpen, onClose, project }: Props) {
  const { divisions, staff, mous, refreshSlice } = useData();
  const { hasPermission } = useAuth();
  const isEdit = !!project;
  const canArchive = hasPermission(['PME', 'MasterAdmin']);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [schemes, setSchemes] = useState<ProjectSchemeRecord[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [budgetLines, setBudgetLines] = useState<OnboardBudgetLine[]>([]);
  const [positions, setPositions] = useState<OnboardSanctionedPosition[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [archiveMode, setArchiveMode] = useState(false);
  const [archiveStage, setArchiveStage] = useState<'ON_HOLD' | 'FORECLOSED' | 'ARCHIVED'>('ON_HOLD');
  const [archiveReason, setArchiveReason] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetchProjectSchemes().then((rows) => { if (!cancelled) setSchemes(rows.filter((r) => r.active)); }, () => {});
    return () => { cancelled = true; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setErrors({});
    setSubmitError(null);
    setArchiveMode(false);
    setArchiveReason('');
    setBudgetLines([]);
    setPositions([]);
    if (project) {
      const matchedStaff = project.piStaffId
        ? staff.find((s) => s.ID === project.piStaffId)
        : staff.find((s) => s.Name.toLowerCase() === (project.PrincipalInvestigator ?? '').toLowerCase());
      setForm({
        ProjectID: project.ProjectID,
        ProjectNo: project.ProjectNo,
        ProjectName: project.ProjectName,
        track: project.track ?? '',
        ProjectCategory: project.ProjectCategory ?? '',
        FundType: project.FundType ?? '',
        SponsorerType: project.SponsorerType ?? '',
        SponsorerName: project.SponsorerName ?? '',
        stage: projectStage(project) ?? 'ACTIVE',
        StartDate: /^\d{4}-\d{2}-\d{2}$/.test(project.StartDate) ? project.StartDate : '',
        CompletioDate: /^\d{4}-\d{2}-\d{2}$/.test(project.CompletioDate) ? project.CompletioDate : '',
        SanctionedCost: project.SanctionedCost?.replace(/[^0-9.]/g, '') ?? '',
        piStaffId: matchedStaff?.ID ?? project.piStaffId ?? '',
        piNameFallback: project.PrincipalInvestigator ?? '',
        DivisionCode: project.DivisionCode ?? '',
        ApprovalAuthority: project.ApprovalAuthority ?? '',
        Extension: project.Extension ?? '',
        sanctionRef: project.sanctionRef ?? '',
        sanctionDate: project.sanctionDate ?? '',
        mouId: project.mouId ?? '',
        overheadPct: project.overheadPct != null ? String(project.overheadPct) : '',
        gstApplicable: Boolean(project.gstApplicable),
      });
    } else {
      setForm({ ...EMPTY });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when modal opens or switches project
  }, [isOpen, project?.ProjectID]);

  const trackOptions = useMemo(() => {
    if (schemes.length > 0) return schemes.map((s) => ({ code: s.code, label: `${s.code} — ${s.name}`, overhead: s.default_overhead_pct, commercial: s.scheme_group === 'COMMERCIAL_BD' }));
    return SCHEMES.map((s) => ({ code: s.code, label: s.label, overhead: 0, commercial: ['SSP', 'CLP', 'CNP', 'TSP'].includes(s.code) }));
  }, [schemes]);

  const currentFy = useMemo(() => fiscalYearOf(new Date()), []);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((p) => ({ ...p, [key]: value }));
  }

  function handleTrackChange(code: string) {
    const info = trackOptions.find((t) => t.code === code);
    setForm((p) => {
      if (isEdit) {
        return {
          ...p,
          track: code,
          overheadPct: p.overheadPct || (info?.overhead ? String(info.overhead) : ''),
          gstApplicable: info?.commercial ? true : p.gstApplicable,
          FundType: code === 'ULIP' || code === 'OLP' ? 'Internal' : p.FundType || 'External',
        };
      }
      return {
        ...p,
        track: code,
        overheadPct: info ? String(info.overhead) : '',
        gstApplicable: Boolean(info?.commercial),
        FundType: code === 'ULIP' || code === 'OLP' ? 'Internal' : 'External',
      };
    });
  }

  function validateStep1(): boolean {
    const next: Record<string, string> = {};
    if (!form.ProjectID.trim()) next.ProjectID = 'Required';
    if (!form.ProjectNo.trim()) next.ProjectNo = 'Required';
    if (!form.ProjectName.trim()) next.ProjectName = 'Required';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit() {
    if (!validateStep1()) { setStep(1); return; }
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (isEdit && project) {
        await projectUpdateMetadata(project.ProjectID, {
          project_name: form.ProjectName.trim(),
          track: form.track || null,
          stage: form.stage,
          project_category: form.ProjectCategory || null,
          fund_type: form.FundType || null,
          sponsorer_type: form.SponsorerType || null,
          sponsorer_name: form.SponsorerName || null,
          division_code: form.DivisionCode || null,
          approval_authority: form.ApprovalAuthority || null,
          extension: form.Extension || null,
          pi_staff_id: form.piStaffId || null,
          pi_name: form.piStaffId ? null : (form.piNameFallback || null),
          start_date: form.StartDate || null,
          end_date: form.CompletioDate || null,
          sanctioned_cost: form.SanctionedCost || null,
          sanction_ref: form.sanctionRef || null,
          sanction_date: form.sanctionDate || null,
          mou_id: form.mouId || null,
          overhead_pct: form.overheadPct || null,
          gst_applicable: form.gstApplicable,
        });
      } else {
        await projectOnboardDirect(
          {
            project_id: form.ProjectID.trim(),
            project_no: form.ProjectNo.trim(),
            project_name: form.ProjectName.trim(),
            track: form.track || null,
            stage: form.stage,
            project_category: form.ProjectCategory || null,
            fund_type: form.FundType || null,
            sponsorer_type: form.SponsorerType || null,
            sponsorer_name: form.SponsorerName || null,
            division_code: form.DivisionCode || null,
            approval_authority: form.ApprovalAuthority || null,
            extension: form.Extension || null,
            pi_staff_id: form.piStaffId || null,
            pi_name: form.piStaffId ? null : (form.piNameFallback || null),
            start_date: form.StartDate || null,
            end_date: form.CompletioDate || null,
            sanctioned_cost: form.SanctionedCost || null,
            sanction_ref: form.sanctionRef || null,
            sanction_date: form.sanctionDate || null,
            mou_id: form.mouId || null,
            overhead_pct: form.overheadPct || null,
            gst_applicable: form.gstApplicable,
          },
          budgetLines.filter((l) => l.amount > 0),
          positions.filter((p) => p.position_code.trim() && p.sanctioned_count > 0),
        );
      }
      await refreshSlice('projects');
      onClose();
    } catch (e) {
      setSubmitError(friendlyError(e));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleArchive() {
    if (!project) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await projectCancelOrArchive(project.ProjectID, archiveStage, archiveReason.trim());
      await refreshSlice('projects');
      onClose();
    } catch (e) {
      setSubmitError(friendlyError(e));
    } finally {
      setSubmitting(false);
    }
  }

  const piDisplayName = useMemo(() => {
    const match = staff.find((s) => s.ID === form.piStaffId);
    return match ? `${match.Name} (${match.ID})` : (form.piNameFallback || 'Unassigned');
  }, [staff, form.piStaffId, form.piNameFallback]);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={isEdit ? 'Edit Project Metadata' : 'Onboard Project'}>
      {!isEdit && (
        <div className="flex items-center gap-2 mb-4 border-b border-border pb-2 text-xs font-medium">
          {([
            [1, '1. Identity & Track'],
            [2, '2. Sanction & Budget'],
            [3, '3. Positions & Review'],
          ] as const).map(([n, label]) => (
            <button
              key={n}
              type="button"
              onClick={() => { if (n === 1 || validateStep1()) setStep(n); }}
              className={`px-2.5 py-1 rounded-md transition-colors ${step === n ? 'bg-terracotta text-ivory' : 'text-text-muted hover:text-text hover:bg-surface-hover'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-2">
        {(isEdit || step === 1) && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Project No" error={errors.ProjectNo}>
                <input type="text" value={form.ProjectNo} onChange={(e) => update('ProjectNo', e.target.value)} disabled={isEdit} placeholder="GAP-2026-001" className={inputCls + ' disabled:opacity-60 font-mono'} />
              </Field>
              <Field label="Project ID" error={errors.ProjectID}>
                <input type="text" value={form.ProjectID} onChange={(e) => update('ProjectID', e.target.value)} disabled={isEdit} placeholder="Internal ID" className={inputCls + ' disabled:opacity-60 font-mono'} />
              </Field>
            </div>

            <Field label="Project Name" error={errors.ProjectName}>
              <input type="text" value={form.ProjectName} onChange={(e) => update('ProjectName', e.target.value)} className={inputCls} />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Scheme / Track">
                <select value={form.track} onChange={(e) => handleTrackChange(e.target.value)} className={inputCls}>
                  <option value="">— Unclassified —</option>
                  {trackOptions.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
                </select>
              </Field>
              <Field label="Stage">
                <select value={form.stage} onChange={(e) => update('stage', e.target.value as ProjectStage)} className={inputCls}>
                  {PROJECT_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
                </select>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Category">
                <select value={form.ProjectCategory} onChange={(e) => update('ProjectCategory', e.target.value)} className={inputCls}>
                  <option value="">— Select —</option>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Division">
                <select value={form.DivisionCode} onChange={(e) => update('DivisionCode', e.target.value)} className={inputCls}>
                  <option value="">— None —</option>
                  {divisions.map((d) => <option key={d.divCode} value={d.divCode}>{d.divCode}</option>)}
                </select>
              </Field>
            </div>

            <Field label="Principal Investigator (linked staff ID)">
              <select value={form.piStaffId} onChange={(e) => update('piStaffId', e.target.value)} className={inputCls}>
                <option value="">— Select staff —</option>
                {staff.map((s) => <option key={s.ID} value={s.ID}>{s.Name} ({s.ID})</option>)}
              </select>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Fund Type">
                <select value={form.FundType} onChange={(e) => update('FundType', e.target.value)} className={inputCls}>
                  <option value="">— Select —</option>
                  {FUND_TYPES.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </Field>
              <Field label="Sponsor Type">
                <select value={form.SponsorerType} onChange={(e) => update('SponsorerType', e.target.value)} className={inputCls}>
                  <option value="">— Select —</option>
                  {SPONSOR_TYPES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Sponsor / Client Name">
                <input type="text" value={form.SponsorerName} onChange={(e) => update('SponsorerName', e.target.value)} className={inputCls} />
              </Field>
              <Field label="Linked MoU (optional)">
                <select value={form.mouId} onChange={(e) => update('mouId', e.target.value)} className={inputCls}>
                  <option value="">— None —</option>
                  {mous.map((m) => <option key={m.id} value={m.id}>{m.partnerName} ({m.status})</option>)}
                </select>
              </Field>
            </div>
          </>
        )}

        {(isEdit || step === 2) && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Sanction Reference">
                <input type="text" value={form.sanctionRef} onChange={(e) => update('sanctionRef', e.target.value)} placeholder="OM / Sanction No." className={inputCls} />
              </Field>
              <Field label="Sanction Date">
                <input type="date" value={form.sanctionDate} onChange={(e) => update('sanctionDate', e.target.value)} className={inputCls} />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Start Date">
                <input type="date" value={form.StartDate} onChange={(e) => update('StartDate', e.target.value)} className={inputCls} />
              </Field>
              <Field label="Completion Date">
                <input type="date" value={form.CompletioDate} onChange={(e) => update('CompletioDate', e.target.value)} className={inputCls} />
              </Field>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Field label="Sanctioned Cost (₹)">
                <input type="number" min={0} step="0.01" value={form.SanctionedCost} onChange={(e) => update('SanctionedCost', e.target.value)} placeholder="2500000" className={inputCls + ' font-mono'} />
              </Field>
              <Field label="Overhead %">
                <input type="number" min={0} max={100} step="0.5" value={form.overheadPct} onChange={(e) => update('overheadPct', e.target.value)} placeholder="20" className={inputCls + ' font-mono'} />
              </Field>
              <Field label="Approval Authority">
                <input type="text" value={form.ApprovalAuthority} onChange={(e) => update('ApprovalAuthority', e.target.value)} className={inputCls} />
              </Field>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-text">
              <input type="checkbox" checked={form.gstApplicable} onChange={(e) => update('gstApplicable', e.target.checked)} />
              GST applicable (commercial / sponsored / consultancy)
            </label>

            {isEdit && (
              <Field label="Extension Notes">
                <textarea rows={2} value={form.Extension} onChange={(e) => update('Extension', e.target.value)} placeholder="Extension granted till..." className={inputCls + ' resize-y'} />
              </Field>
            )}

            {!isEdit && (
              <div className="border-t border-border pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-muted">Sanctioned Budget Lines (optional)</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setBudgetLines((ls) => [...ls, { fiscal_year: currentFy, head: 'CONSUMABLES', item: '', amount: 0 }])}
                  >
                    <Plus size={12} className="mr-1" /> Add line
                  </Button>
                </div>
                {budgetLines.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-[6.5rem_1fr_7rem_auto] gap-2 items-center">
                    <input
                      value={line.fiscal_year}
                      onChange={(e) => setBudgetLines((ls) => ls.map((l, i) => (i === idx ? { ...l, fiscal_year: e.target.value } : l)))}
                      placeholder="2026-27"
                      className={inputCls + ' font-mono text-xs'}
                    />
                    <select
                      value={line.head}
                      onChange={(e) => setBudgetLines((ls) => ls.map((l, i) => (i === idx ? { ...l, head: e.target.value as BudgetHead } : l)))}
                      className={inputCls + ' text-xs'}
                    >
                      {BUDGET_HEADS.map((h) => <option key={h.head} value={h.head}>{h.label}</option>)}
                    </select>
                    <input
                      type="number"
                      min={0}
                      value={line.amount || ''}
                      onChange={(e) => setBudgetLines((ls) => ls.map((l, i) => (i === idx ? { ...l, amount: Number(e.target.value) || 0 } : l)))}
                      placeholder="₹"
                      className={inputCls + ' font-mono text-xs'}
                    />
                    <button
                      type="button"
                      aria-label="Remove budget line"
                      onClick={() => setBudgetLines((ls) => ls.filter((_, i) => i !== idx))}
                      className="p-1.5 text-text-muted hover:text-danger"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {!isEdit && step === 3 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-muted">Sanctioned Project Positions (optional)</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setPositions((ps) => [...ps, { position_code: 'PA-I', sanctioned_count: 1, monthly_emoluments: null }])}
                >
                  <Plus size={12} className="mr-1" /> Add position
                </Button>
              </div>
              {positions.map((pos, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_5rem_7rem_auto] gap-2 items-center">
                  <input
                    value={pos.position_code}
                    onChange={(e) => setPositions((ps) => ps.map((p, i) => (i === idx ? { ...p, position_code: e.target.value } : p)))}
                    placeholder="JRF / PA-I / SRF"
                    className={inputCls + ' text-xs'}
                  />
                  <input
                    type="number"
                    min={1}
                    value={pos.sanctioned_count}
                    onChange={(e) => setPositions((ps) => ps.map((p, i) => (i === idx ? { ...p, sanctioned_count: Number(e.target.value) || 1 } : p)))}
                    className={inputCls + ' font-mono text-xs'}
                  />
                  <input
                    type="number"
                    min={0}
                    value={pos.monthly_emoluments ?? ''}
                    onChange={(e) => setPositions((ps) => ps.map((p, i) => (i === idx ? { ...p, monthly_emoluments: e.target.value ? Number(e.target.value) : null } : p)))}
                    placeholder="₹/mo"
                    className={inputCls + ' font-mono text-xs'}
                  />
                  <button
                    type="button"
                    aria-label="Remove position"
                    onClick={() => setPositions((ps) => ps.filter((_, i) => i !== idx))}
                    className="p-1.5 text-text-muted hover:text-danger"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-border bg-surface-hover p-3 text-xs space-y-1">
              <p className="font-semibold text-text">Summary</p>
              <p className="text-text-muted"><span className="font-mono text-text">{form.ProjectNo || '—'}</span> · {form.ProjectName || '—'}</p>
              <p className="text-text-muted">Track: <span className="font-mono text-text">{form.track || 'Unclassified'}</span> · PI: <span className="text-text">{piDisplayName}</span></p>
              <p className="text-text-muted">Budget lines: {budgetLines.filter((l) => l.amount > 0).length} · Sanctioned positions: {positions.filter((p) => p.position_code.trim()).length}</p>
            </div>
          </div>
        )}

        {isEdit && canArchive && archiveMode && (
          <div className="rounded-lg border border-danger/30 bg-badge-danger-bg p-3 space-y-2">
            <p className="text-xs font-semibold text-text">Audited status change (replaces hard delete)</p>
            <select
              aria-label="Archive target stage"
              value={archiveStage}
              onChange={(e) => setArchiveStage(e.target.value as 'ON_HOLD' | 'FORECLOSED' | 'ARCHIVED')}
              className={inputCls}
            >
              <option value="ON_HOLD">Put On Hold</option>
              <option value="FORECLOSED">Foreclose</option>
              <option value="ARCHIVED">Archive</option>
            </select>
            <input
              type="text"
              placeholder="Reason (min 10 characters)"
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
              className={inputCls}
            />
            <div className="flex gap-2">
              <Button size="sm" variant="danger" isLoading={submitting} disabled={archiveReason.trim().length < 10} onClick={() => void handleArchive()}>
                Confirm status change
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setArchiveMode(false)}>Cancel</Button>
            </div>
          </div>
        )}

        {submitError && (
          <div role="alert" className="bg-badge-danger-bg border border-danger/30 text-error-crimson px-4 py-3 rounded-lg text-sm">
            {submitError}
          </div>
        )}
      </div>

      <div className="flex justify-between gap-3 pt-3 border-t border-border mt-4">
        <div>
          {isEdit && canArchive && !archiveMode && (
            <Button variant="ghost" onClick={() => setArchiveMode(true)}>Hold / Foreclose / Archive</Button>
          )}
          {!isEdit && step > 1 && (
            <Button variant="ghost" onClick={() => setStep((s) => (s - 1) as 1 | 2)}>Back</Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {!isEdit && step < 3 ? (
            <Button variant="primary" onClick={() => { if (step !== 1 || validateStep1()) setStep((s) => (s + 1) as 2 | 3); }}>
              Next
            </Button>
          ) : (
            <Button variant="primary" isLoading={submitting} onClick={() => void handleSubmit()}>
              {isEdit ? 'Save' : 'Onboard Project'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-text-muted mb-1">{label}</label>
      {children}
      {error && <p role="alert" className="text-xs text-danger mt-1">{error}</p>}
    </div>
  );
}
