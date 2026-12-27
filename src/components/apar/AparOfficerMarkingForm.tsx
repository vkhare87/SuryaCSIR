import { useMemo, useState, type FormEvent } from 'react';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import {
  BEHAVIORAL_ATTRIBUTES,
  SEVEN_POINT_SCALE,
  computeAparScores,
} from '../../lib/apar/scoring';
import type {
  AparBehavioralEntry,
  AparCadreGroup,
  AparGradeCode,
  AparIntegrityStatus,
  AparRevoAppraisal,
  AparRoAppraisal,
} from '../../types/apar';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

interface Props {
  mode: 'RO' | 'REVO';
  cadre: AparCadreGroup;
  initialRo?: AparRoAppraisal | null;
  initialRevo?: AparRevoAppraisal | null;
  roGradeHint?: AparGradeCode | null;
  busy: boolean;
  onSave: (payload: Record<string, unknown>, submit: boolean) => Promise<void>;
}

export function AparOfficerMarkingForm({
  mode, cadre, initialRo, initialRevo, roGradeHint, busy, onSave,
}: Props) {
  const attrs = BEHAVIORAL_ATTRIBUTES[cadre];
  const src = mode === 'RO' ? initialRo : initialRevo;

  const [workAssigned, setWorkAssigned] = useState(initialRo?.work_assigned_summary ?? '');
  const [workCompleted, setWorkCompleted] = useState(initialRo?.work_completed_summary ?? '');
  const [distinguished, setDistinguished] = useState(src?.distinguished_service_remarks ?? '');
  const [critical, setCritical] = useState(initialRo?.critical_appraisal ?? '');
  const [strengths, setStrengths] = useState(src?.key_strengths ?? '');
  const [development, setDevelopment] = useState(src?.areas_of_development ?? '');
  const [agrees, setAgrees] = useState(initialRevo?.agrees_with_ro ?? true);
  const [exceptions, setExceptions] = useState(initialRevo?.exceptions_remarks ?? '');
  const [gradeCode, setGradeCode] = useState<AparGradeCode | ''>(src?.grade_code ?? (mode === 'REVO' ? (roGradeHint ?? '') : ''));
  const [behavioral, setBehavioral] = useState<Record<string, AparBehavioralEntry>>(() => {
    const out: Record<string, AparBehavioralEntry> = {};
    for (const a of attrs) {
      out[a.key] = {
        marks: src?.behavioral_scores?.[a.key]?.marks ?? 0,
        remarks: src?.behavioral_scores?.[a.key]?.remarks ?? '',
      };
    }
    return out;
  });
  const [integrity, setIntegrity] = useState<AparIntegrityStatus>(src?.integrity_status ?? 'IMPECCABLE');
  const [integrityRemarks, setIntegrityRemarks] = useState(src?.integrity_remarks ?? '');
  const [penPicture, setPenPicture] = useState(src?.pen_picture ?? '');

  const computed = useMemo(
    () => computeAparScores(gradeCode || null, behavioral),
    [gradeCode, behavioral],
  );

  const buildPayload = () => {
    const cleanedBehavioral: Record<string, { marks?: number; remarks: string }> = {};
    for (const [key, entry] of Object.entries(behavioral)) {
      const m = Number(entry?.marks);
      const rem = (entry?.remarks ?? '').trim();
      if (Number.isFinite(m) && m >= 1 && m <= 5) {
        cleanedBehavioral[key] = { marks: m, remarks: entry?.remarks ?? '' };
      } else if (rem) {
        cleanedBehavioral[key] = { remarks: entry?.remarks ?? '' };
      }
    }
    return {
      ro_staff_id: initialRo?.ro_staff_id,
      work_assigned_summary: workAssigned,
      work_completed_summary: workCompleted,
      distinguished_service_remarks: distinguished,
      critical_appraisal: critical,
      key_strengths: strengths,
      areas_of_development: development,
      agrees_with_ro: agrees,
      exceptions_remarks: exceptions,
      grade_code: gradeCode || null,
      behavioral_scores: cleanedBehavioral,
      integrity_status: integrity,
      integrity_remarks: integrityRemarks,
      pen_picture: penPicture,
    };
  };

  const handleSubmit = async (e: FormEvent, submit: boolean) => {
    e.preventDefault();
    await onSave(buildPayload(), submit);
  };

  return (
    <Card className="p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h3 className="text-base font-[500] font-serif text-text">
            {mode === 'RO' ? 'Reporting Officer Marking Workbench' : 'Reviewing Officer Appraisal Workbench'}
          </h3>
          <p className="text-xs text-text-muted">
            {mode === 'RO'
              ? 'Submitting marks advances the APAR to the Reviewing Officer once all assigned Reporting Officers submit.'
              : 'If your grade disagrees with the Reporting Officer, it routes to the Head of Institute.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="info">Perf: {computed.performanceMarks75 ?? '—'}/75</Badge>
          <Badge variant="neutral">Beh: {computed.behavioralTotal25}/25</Badge>
          <Badge variant="success">Total: {computed.totalMarks100 ?? '—'}/100</Badge>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e, true)} className="space-y-4">
        {mode === 'REVO' && (
          <div className="space-y-2 rounded-lg border border-border bg-surface-hover p-3">
            <label className="inline-flex items-center gap-2 text-sm text-text font-medium">
              <input type="checkbox" checked={agrees} onChange={(e) => setAgrees(e.target.checked)} />
              I accept the Reporting Officer&apos;s appraisal report
            </label>
            {!agrees && (
              <textarea
                rows={2}
                required
                minLength={5}
                placeholder="Specify exceptions / points of disagreement (required, routes to Head of Institute)"
                value={exceptions}
                onChange={(e) => setExceptions(e.target.value)}
                className={inputCls}
              />
            )}
          </div>
        )}

        {mode === 'RO' && cadre === 'GROUP_I' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="text-xs text-text-muted">
              1. Brief description of work assigned
              <textarea rows={3} value={workAssigned} onChange={(e) => setWorkAssigned(e.target.value)} className={`${inputCls} mt-1`} />
            </label>
            <label className="text-xs text-text-muted">
              2. Details of work completed
              <textarea rows={3} value={workCompleted} onChange={(e) => setWorkCompleted(e.target.value)} className={`${inputCls} mt-1`} />
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {mode === 'RO' && (
            <label className="text-xs text-text-muted md:col-span-2">
              {cadre === 'GROUP_I' ? '4. Critical appraisal by Reporting Officer' : 'Critical appraisal (significant achievements & shortfalls)'}
              <textarea rows={2} value={critical} onChange={(e) => setCritical(e.target.value)} className={`${inputCls} mt-1`} />
            </label>
          )}
          <label className="text-xs text-text-muted">
            Key Strengths
            <textarea rows={2} value={strengths} onChange={(e) => setStrengths(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-xs text-text-muted">
            Key Areas of Development
            <textarea rows={2} value={development} onChange={(e) => setDevelopment(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-xs text-text-muted md:col-span-2">
            Specialized Work / Distinguished Service Remarks (optional)
            <textarea rows={2} value={distinguished} onChange={(e) => setDistinguished(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <label className="text-xs font-semibold uppercase tracking-wider text-text-muted block">
            Seven-Point Performance Grade (apportioned out of 75)
          </label>
          <select
            required
            value={gradeCode}
            onChange={(e) => setGradeCode(e.target.value as AparGradeCode)}
            className={`${inputCls} max-w-md`}
          >
            <option value="">Select grade…</option>
            {SEVEN_POINT_SCALE.map((g) => (
              <option key={g.code} value={g.code}>
                {g.label} — {g.marks100} marks ({g.marks75}/75)
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Behavioral Aspects (5 × 1–5 = 25 marks)
          </h4>
          <p className="text-[11px] text-text-muted">
            Scale: 5 Outstanding · 4 Very Good · 3 Good · 2 Satisfactory · 1 Poor. (Confidential from employee unless Poor or adverse Integrity.)
          </p>
          <div className="overflow-x-auto border border-border rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-text-muted border-b border-border bg-surface-hover">
                  <th className="py-2 px-3">Attribute</th>
                  <th className="py-2 px-3 w-36">Marks (1–5)</th>
                  <th className="py-2 px-3">Remarks (optional)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {attrs.map((a) => (
                  <tr key={a.key}>
                    <td className="py-2 px-3 font-medium text-text">{a.label}</td>
                    <td className="py-2 px-3">
                      <select
                        aria-label={`Marks for ${a.label}`}
                        value={behavioral[a.key]?.marks || ''}
                        onChange={(e) => setBehavioral((prev) => ({
                          ...prev,
                          [a.key]: { ...prev[a.key], marks: Number(e.target.value) || 0 },
                        }))}
                        className={inputCls}
                      >
                        <option value="">—</option>
                        {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        placeholder="Remarks"
                        value={behavioral[a.key]?.remarks ?? ''}
                        onChange={(e) => setBehavioral((prev) => ({
                          ...prev,
                          [a.key]: { ...prev[a.key], remarks: e.target.value },
                        }))}
                        className={inputCls}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {computed.hasPoorBehavioral && (
            <p className="text-xs text-danger font-medium">
              Note: At least one attribute is rated Poor (1). Under CSIR Note III, poor behavioral marks will be communicated to the employee.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-border pt-3">
          <label className="text-xs text-text-muted">
            Integrity (GoI DoP O.M. 51/5/71-Estt(A), 20 May 1972)
            <select value={integrity} onChange={(e) => setIntegrity(e.target.value as AparIntegrityStatus)} className={`${inputCls} mt-1`}>
              <option value="IMPECCABLE">Impeccable / Beyond Doubt</option>
              <option value="NOT_WATCHED">Not watched for sufficient time / nothing adverse heard</option>
              <option value="TO_BE_MONITORED">To be monitored (separate confidential note required)</option>
            </select>
          </label>
          <label className="text-xs text-text-muted">
            Integrity Remarks
            <input value={integrityRemarks} onChange={(e) => setIntegrityRemarks(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-xs text-text-muted md:col-span-2">
            Pen Picture
            <textarea rows={2} value={penPicture} onChange={(e) => setPenPicture(e.target.value)} className={`${inputCls} mt-1`} />
          </label>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border">
          <Button type="button" variant="secondary" disabled={busy} onClick={(e) => void handleSubmit(e, false)}>
            Save Draft
          </Button>
          <Button type="submit" disabled={busy}>
            {mode === 'RO' ? 'Submit to Reviewing Officer' : 'Submit Review'}
          </Button>
        </div>
      </form>
    </Card>
  );
}
