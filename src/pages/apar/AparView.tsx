import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Download, Edit3, FileDown, Lock, ShieldCheck, Upload } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { Skeleton } from '../../components/ui/Skeleton';
import { AparSlaPill, AparStatusBadge } from '../../components/apar/AparStatusBadge';
import { AparOfficerMarkingForm } from '../../components/apar/AparOfficerMarkingForm';
import {
  communicateApar,
  fetchAparBundle,
  finalizeApar,
  getAparSignedPdfUrl,
  headDecideApar,
  hrForwardAparToRevo,
  saveAparRevoAppraisal,
  saveAparRoAppraisal,
  submitAparRepresentation,
  uploadAparSignedPdf,
  verifyAparPart1,
} from '../../lib/apar/api';
import { APAR_SPECS } from '../../lib/apar/specs';
import { BEHAVIORAL_ATTRIBUTES, CADRE_LABEL, GRADE_LABEL, SEVEN_POINT_SCALE } from '../../lib/apar/scoring';
import { downloadAparPdf } from '../../lib/apar/downloadPdf';
import { friendlyError } from '../../lib/errors';
import { formatDate } from '../../utils/dateUtils';
import type { AparGradeCode, AparReportBundle } from '../../types/apar';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

// The employee gets no total: it would give away the confidential behaviour marks.
function markText(total: number | null, performance: number | null): string {
  if (total !== null) return `${total}/100`;
  return performance !== null ? `Performance ${performance}/75` : '—';
}

export default function AparView() {
  const { id } = useParams<{ id: string }>();
  const { user, hasPermission } = useAuth();
  const { push } = useToast();

  const [bundle, setBundle] = useState<AparReportBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [forwardReason, setForwardReason] = useState('');
  const [headRemarks, setHeadRemarks] = useState('');
  const [headGrade, setHeadGrade] = useState<AparGradeCode | ''>('');
  const [headTotal, setHeadTotal] = useState('');
  const [repGrounds, setRepGrounds] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const b = await fetchAparBundle(id);
      setBundle(b);
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setLoading(false);
    }
  }, [id, push]);

  useEffect(() => {
    void load();
  }, [load]);

  const myRoEntry = useMemo(
    () => bundle?.ro_appraisals.find((r) => r.ro_user_id === user?.id) ?? null,
    [bundle, user?.id],
  );

  if (loading || !bundle) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  const { report, sections, ro_appraisals, revo_appraisal, representations, caller_role_on_report } = bundle;
  const specs = APAR_SPECS[report.cadre_group];
  const attrs = BEHAVIORAL_ATTRIBUTES[report.cadre_group];
  const isHrAdmin = hasPermission(['HRAdmin', 'MasterAdmin']);
  const isDirector = hasPermission(['Director', 'MasterAdmin']);

  const runAction = async (fn: () => Promise<void>, successMsg: string) => {
    setBusy(true);
    try {
      await fn();
      push(successMsg, 'success');
      await load();
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const isEmployee = caller_role_on_report === 'EMPLOYEE' || report.employee_user_id === user?.id;
  // The database refuses an earlier finalize by HR (apar_finalize).
  const objectUntil = report.representation_due_at ? new Date(report.representation_due_at) : null;
  const windowOver = objectUntil !== null && objectUntil <= new Date();
  const isDisclosed = ['COMMUNICATED', 'REPRESENTATION_FILED', 'FINALIZED'].includes(report.status);
  const showScoreCards = caller_role_on_report !== 'EMPLOYEE' || isDisclosed;

  const handleUploadSigned = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await runAction(
      async () => { await uploadAparSignedPdf(report.id, file); },
      'Signed PDF copy uploaded.',
    );
    e.target.value = '';
  };

  const handleDownloadSigned = async () => {
    if (!report.signed_pdf_path) return;
    setBusy(true);
    try {
      const url = await getAparSignedPdfUrl(report.signed_pdf_path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const showRoForm =
    report.status === 'SUBMITTED_TO_RO'
    && (caller_role_on_report === 'RO' || !!myRoEntry)
    && myRoEntry?.status !== 'SUBMITTED';

  const showRevoForm =
    report.status === 'SUBMITTED_TO_REVO'
    && (caller_role_on_report === 'REVO' || revo_appraisal?.revo_user_id === user?.id);

  return (
    <div className="space-y-5 pb-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link to="/apar" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text">
            <ArrowLeft size={13} /> Back to APAR Hub
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-serif font-medium text-text">
              {CADRE_LABEL[report.cadre_group]} — Dossier
            </h1>
            <AparStatusBadge status={report.status} />
            {report.status === 'SUBMITTED_TO_RO' && (
              <AparSlaPill dueAt={report.ro_due_at} labelPrefix="RO window" />
            )}
            {report.status === 'SUBMITTED_TO_REVO' && (
              <AparSlaPill dueAt={report.revo_due_at} labelPrefix="RevO window" />
            )}
            {report.status === 'COMMUNICATED' && (
              <AparSlaPill dueAt={report.representation_due_at} labelPrefix="Rep. window" />
            )}
          </div>
          <p className="text-xs text-text-muted font-mono">
            Staff ID: {report.staff_id} · Period: {report.period_from ?? '—'} to {report.period_to ?? '—'}
            {report.signed_pdf_path ? ' · Signed PDF attached' : ''}
          </p>
          {report.entered_on_behalf_by && (
            <p className="text-xs text-terracotta">
              Draft entered on behalf of employee by HR/Admin
              {report.entered_on_behalf_note ? ` — ${report.entered_on_behalf_note}` : ''}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void runAction(() => downloadAparPdf(bundle), 'Filled PDF downloaded.')}
          >
            <Download size={14} className="mr-1.5" />
            Download Filled PDF
          </Button>
          {report.status === 'DRAFT' && (caller_role_on_report === 'EMPLOYEE' || caller_role_on_report === 'ADMIN') && (
            <Link to={`/apar/${report.id}/edit`}>
              <Button size="sm">
                <Edit3 size={14} className="mr-1.5" />
                Edit Draft
              </Button>
            </Link>
          )}
          {report.signed_pdf_path && (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void handleDownloadSigned()}
            >
              <FileDown size={14} className="mr-1.5" />
              Download Signed Copy
            </Button>
          )}
          {(report.status !== 'FINALIZED' || isHrAdmin) && (
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-surface-hover text-sm text-text cursor-pointer">
              <Upload size={14} />
              <span>Upload Signed Copy</span>
              <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => void handleUploadSigned(e)} />
            </label>
          )}
        </div>
      </div>

      {/* Summary scores strip */}
      <div className={`grid grid-cols-1 ${showScoreCards ? 'sm:grid-cols-4' : 'sm:grid-cols-1'} gap-3`}>
        <Card className="p-4">
          <p className="text-[11px] uppercase tracking-wider text-text-muted font-semibold">Part I Verification</p>
          <p className="text-sm font-medium text-text mt-1 flex items-center gap-1.5">
            {report.part1_verified_at ? (
              <>
                <CheckCircle2 size={15} className="text-archive-green" /> Verified
              </>
            ) : (
              'Pending HR verification'
            )}
          </p>
        </Card>
        {showScoreCards && (
          <>
            <Card className="p-4">
              <p className="text-[11px] uppercase tracking-wider text-text-muted font-semibold">RO Score (mean)</p>
              <p className="text-sm font-mono font-semibold text-text mt-1">
                {markText(report.ro_total_100, report.ro_performance_marks_75)}
                {report.ro_grade_code ? ` · ${GRADE_LABEL[report.ro_grade_code]}` : ''}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] uppercase tracking-wider text-text-muted font-semibold">RevO Score</p>
              <p className="text-sm font-mono font-semibold text-text mt-1">
                {markText(report.revo_total_100, report.revo_performance_marks_75)}
                {report.difference_of_opinion && <span className="ml-1.5 text-danger">(Diff)</span>}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] uppercase tracking-wider text-text-muted font-semibold">Final Score</p>
              <p className="text-sm font-mono font-semibold text-text mt-1">
                {markText(report.final_total_100, report.final_performance_marks_75)}
                {report.final_grade_code ? ` · ${GRADE_LABEL[report.final_grade_code]}` : ''}
              </p>
            </Card>
          </>
        )}
      </div>

      {/* Role-gated Marking Forms */}
      {showRoForm && (
        <AparOfficerMarkingForm
          mode="RO"
          cadre={report.cadre_group}
          initialRo={myRoEntry}
          busy={busy}
          onSave={async (payload, submit) => {
            await runAction(
              () => saveAparRoAppraisal(report.id, payload, submit),
              submit ? 'Reporting Officer marks submitted.' : 'Draft saved.',
            );
          }}
        />
      )}

      {showRevoForm && (
        <AparOfficerMarkingForm
          mode="REVO"
          cadre={report.cadre_group}
          initialRevo={revo_appraisal}
          roGradeHint={report.ro_grade_code}
          busy={busy}
          onSave={async (payload, submit) => {
            await runAction(
              () => saveAparRevoAppraisal(report.id, payload, submit),
              submit ? 'Reviewing Officer appraisal submitted.' : 'Draft saved.',
            );
          }}
        />
      )}

      {/* Head of Institute Decision Panel */}
      {isDirector && (report.status === 'HEAD_OF_LAB_REVIEW' || report.status === 'REPRESENTATION_FILED') && (
        <Card className="p-5 space-y-3 border-terracotta/40">
          <h3 className="text-base font-serif font-medium text-text flex items-center gap-2">
            <ShieldCheck size={17} className="text-terracotta" />
            Head of Institute Decision
          </h3>
          <textarea
            rows={3}
            placeholder="Record decision remarks (required)…"
            value={headRemarks}
            onChange={(e) => setHeadRemarks(e.target.value)}
            className={inputCls}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={headGrade}
              onChange={(e) => setHeadGrade(e.target.value as AparGradeCode)}
              className={inputCls}
            >
              <option value="">Keep current / select override grade…</option>
              {SEVEN_POINT_SCALE.map((g) => (
                <option key={g.code} value={g.code}>{g.label} ({g.marks100})</option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={100}
              placeholder="Override total /100 (optional)"
              value={headTotal}
              onChange={(e) => setHeadTotal(e.target.value)}
              className={inputCls}
            />
          </div>
          <Button
            disabled={busy || !headRemarks.trim()}
            onClick={() => void runAction(
              () => headDecideApar({
                report_id: report.id,
                remarks: headRemarks.trim(),
                final_grade_code: headGrade || null,
                final_total_100: headTotal ? Number(headTotal) : null,
              }),
              'Head of Institute decision recorded.',
            )}
          >
            Record Decision
          </Button>
        </Card>
      )}

      {/* Employee Communication / Representation Panel */}
      {report.status === 'COMMUNICATED' && isEmployee && (
        <Card className="p-5 space-y-3">
          <h3 className="text-base font-serif font-medium text-text">Disclosure & 4-Week Representation Window</h3>
          <p className="text-xs text-text-muted">
            You may accept this APAR to finalize it, or file a formal representation with grounds within the 4-week window.
          </p>
          <textarea
            rows={3}
            placeholder="State grounds if filing a representation…"
            value={repGrounds}
            onChange={(e) => setRepGrounds(e.target.value)}
            className={inputCls}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={busy || !repGrounds.trim()}
              onClick={() => void runAction(
                async () => { await submitAparRepresentation(report.id, repGrounds.trim()); setRepGrounds(''); },
                'Representation filed for Head of Institute review.',
              )}
            >
              Submit Representation
            </Button>
            <Button
              disabled={busy}
              onClick={() => void runAction(() => finalizeApar(report.id), 'APAR accepted and finalized.')}
            >
              Accept & Finalize
            </Button>
          </div>
        </Card>
      )}

      {/* HR Controls */}
      {isHrAdmin && report.status !== 'FINALIZED' && (
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-text-muted">HR Admin Controls</h3>
          <div className="flex flex-wrap gap-2">
            {!report.part1_verified_at && (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void runAction(() => verifyAparPart1(report.id), 'Part I verified.')}
              >
                Verify Part I
              </Button>
            )}
            {report.status === 'REVIEWED_PENDING_DISCLOSURE' && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void runAction(() => communicateApar(report.id), 'APAR communicated to employee (4-week window started).')}
              >
                Communicate to Employee
              </Button>
            )}
            {report.status === 'COMMUNICATED' && !windowOver && (
              <p className="text-sm text-text-muted">
                The employee can object until {formatDate(objectUntil)}. You can finalize after that.
              </p>
            )}
            {report.status === 'COMMUNICATED' && windowOver && (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void runAction(() => finalizeApar(report.id), 'APAR finalized.')}
              >
                Finalize APAR
              </Button>
            )}
          </div>
          {report.status === 'SUBMITTED_TO_RO' && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
              <input
                placeholder="Reason to manually forward to Reviewing Officer (min 10 chars)…"
                value={forwardReason}
                onChange={(e) => setForwardReason(e.target.value)}
                className={`${inputCls} flex-1 min-w-[240px]`}
              />
              <Button
                size="sm"
                variant="danger"
                disabled={busy || forwardReason.trim().length < 10}
                onClick={() => void runAction(
                  async () => { await hrForwardAparToRevo(report.id, forwardReason.trim()); setForwardReason(''); },
                  'Manually forwarded to Reviewing Officer.',
                )}
              >
                Manual Forward to RevO
              </Button>
            </div>
          )}
        </Card>
      )}

      {/* RO & RevO Appraisals */}
      {ro_appraisals.length > 0 && (
        <Card className="p-5 space-y-4">
          <h2 className="text-base font-serif font-medium text-text">Reporting Officer Appraisal(s)</h2>
          {ro_appraisals.map((ro) => (
            <div key={ro.id} className="rounded-xl border border-border p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-text">{ro.ro_name || ro.ro_staff_id}</p>
                  <p className="text-xs text-text-muted">{ro.ro_designation}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={ro.status === 'SUBMITTED' ? 'success' : 'neutral'}>{ro.status}</Badge>
                  {ro.grade_code && <Badge variant="info">{GRADE_LABEL[ro.grade_code]}</Badge>}
                </div>
              </div>
              {ro.critical_appraisal && <p className="text-xs text-text"><strong>Critical Appraisal:</strong> {ro.critical_appraisal}</p>}
              {ro.key_strengths && <p className="text-xs text-text"><strong>Strengths:</strong> {ro.key_strengths}</p>}
              {ro.areas_of_development && <p className="text-xs text-text"><strong>Areas of Development:</strong> {ro.areas_of_development}</p>}
              {ro.pen_picture && <p className="text-xs text-text"><strong>Pen Picture:</strong> {ro.pen_picture}</p>}
              {ro.behavioral_redacted ? (
                <div className="flex items-center gap-1.5 text-xs text-text-muted bg-surface-hover rounded-lg px-3 py-2">
                  <Lock size={13} />
                  Behavioral marks and integrity remarks are confidential under CSIR Note III (disclosed only if rated Poor or Integrity requires monitoring).
                </div>
              ) : ro.behavioral_total_25 !== null && (
                <div className="text-xs text-text-muted space-y-1 pt-2 border-t border-border">
                  <p className="font-mono text-text">
                    Perf: {ro.performance_marks_75 ?? '—'}/75 · Behavioral: {ro.behavioral_total_25}/25 · Total: {ro.total_marks_100 ?? '—'}/100 · Integrity: {ro.integrity_status}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {attrs.map((a) => (
                      <span key={a.key}>{a.label}: {ro.behavioral_scores?.[a.key]?.marks ?? '—'}/5</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </Card>
      )}

      {revo_appraisal && (
        <Card className="p-5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-serif font-medium text-text">Reviewing Officer Appraisal</h2>
            <Badge variant={revo_appraisal.status === 'SUBMITTED' ? 'success' : 'neutral'}>{revo_appraisal.status}</Badge>
          </div>
          <p className="text-xs text-text-muted">
            {revo_appraisal.revo_name || revo_appraisal.revo_staff_id || '—'} ·{' '}
            {revo_appraisal.agrees_with_ro ? 'Agrees with RO' : 'Disagrees with RO'}
          </p>
          {revo_appraisal.exceptions_remarks && <p className="text-xs text-text"><strong>Exceptions:</strong> {revo_appraisal.exceptions_remarks}</p>}
          {revo_appraisal.pen_picture && <p className="text-xs text-text"><strong>Pen Picture:</strong> {revo_appraisal.pen_picture}</p>}
          {revo_appraisal.behavioral_redacted ? (
            <div className="flex items-center gap-1.5 text-xs text-text-muted bg-surface-hover rounded-lg px-3 py-2">
              <Lock size={13} />
              Behavioral marks and integrity remarks are confidential under CSIR Note III.
            </div>
          ) : revo_appraisal.behavioral_total_25 !== null && (
            <p className="text-xs font-mono text-text pt-1">
              Perf: {revo_appraisal.performance_marks_75 ?? '—'}/75 · Behavioral: {revo_appraisal.behavioral_total_25}/25 · Total: {revo_appraisal.total_marks_100 ?? '—'}/100 · Integrity: {revo_appraisal.integrity_status}
            </p>
          )}
        </Card>
      )}

      {report.head_remarks && (
        <Card className="p-5 space-y-1">
          <h2 className="text-base font-serif font-medium text-text">Head of Institute Remarks</h2>
          <p className="text-sm text-text">{report.head_remarks}</p>
        </Card>
      )}

      {representations.length > 0 && (
        <Card className="p-5 space-y-2">
          <h2 className="text-base font-serif font-medium text-text">Representations</h2>
          {representations.map((rep) => (
            <div key={rep.id} className="rounded-lg border border-border p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-text-muted">{rep.created_at.slice(0, 10)}</span>
                <Badge variant={rep.status === 'RESOLVED' ? 'success' : 'warning'}>{rep.status}</Badge>
              </div>
              <p className="text-text">{rep.grounds}</p>
              {rep.decision_notes && <p className="text-text-muted"><strong>Decision:</strong> {rep.decision_notes}</p>}
            </div>
          ))}
        </Card>
      )}

      {/* Employee Sections Snapshot */}
      <Card className="p-5 space-y-5">
        <h2 className="text-base font-serif font-medium text-text">Submitted Proforma Sections</h2>
        {specs.map((step) => {
          const data = sections.find((s) => s.section_key === step.key)?.data ?? {};
          return (
            <div key={step.key} className="border-t border-border pt-4 first:border-t-0 first:pt-0 space-y-3">
              <div>
                <h3 className="text-sm font-medium text-text">{step.title}</h3>
                <p className="text-[11px] text-text-muted">{step.subtitle}</p>
              </div>
              {Object.keys(data).length === 0 ? (
                <p className="text-xs text-text-muted">Not filled.</p>
              ) : (
                <div className="space-y-4">
                  {step.blocks.map((block) => {
                    if (block.kind === 'textarea') {
                      const val = typeof data[block.key] === 'string' ? (data[block.key] as string).trim() : '';
                      return (
                        <div key={block.key} className="space-y-1">
                          <h4 className="text-xs font-semibold text-text">{block.title}</h4>
                          <p className="text-xs text-text-muted whitespace-pre-wrap rounded-lg border border-border bg-surface-hover p-3">
                            {val || 'Nil'}
                          </p>
                        </div>
                      );
                    }
                    if (block.kind === 'fields') {
                      const isFlatPart1 = step.key === 'part1' && block.key === 'details';
                      const obj = isFlatPart1
                        ? (data as Record<string, unknown>)
                        : ((data[block.key] as Record<string, unknown> | undefined) ?? {});
                      return (
                        <div key={block.key} className="space-y-1.5">
                          <h4 className="text-xs font-semibold text-text">{block.title}</h4>
                          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-border p-3">
                            {(block.fields ?? []).map((f) => {
                              const raw = obj[f.key];
                              const display = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '';
                              return (
                                <div key={f.key} className="text-xs">
                                  <dt className="text-text-muted">{f.label}</dt>
                                  <dd className="text-text font-medium">{display || '—'}</dd>
                                </div>
                              );
                            })}
                          </dl>
                        </div>
                      );
                    }
                    const rows = (Array.isArray(data[block.key]) ? data[block.key] : []) as Record<string, unknown>[];
                    const cols = block.columns ?? [];
                    return (
                      <div key={block.key} className="space-y-1.5">
                        <h4 className="text-xs font-semibold text-text">{block.title}</h4>
                        {rows.length === 0 ? (
                          <p className="text-xs text-text-muted">Nil / No entries recorded.</p>
                        ) : (
                          <div className="overflow-x-auto border border-border rounded-lg">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="bg-surface-hover text-left text-text-muted border-b border-border">
                                  {cols.map((c) => <th key={c.key} className="py-2 px-2.5 font-medium">{c.label}</th>)}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {rows.map((r, ri) => (
                                  <tr key={ri}>
                                    {cols.map((c) => {
                                      const cell = r[c.key];
                                      return (
                                        <td key={c.key} className="py-2 px-2.5 text-text align-top">
                                          {typeof cell === 'string' || typeof cell === 'number' ? String(cell) || '—' : '—'}
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </Card>
    </div>
  );
}
