import { useMemo, useState } from 'react';
import { Finalize2026, Report2026Summary } from '../../components/pms/Assessment2026Forms';
import { Navigate } from 'react-router-dom';
import { usePMS } from '../../contexts/PMSContext';
import { ReportAWPSection } from '../../components/pms/ReportAWPSection';
import { useAuth } from '../../contexts/AuthContext';
import { canCommitteeDecide } from '../../lib/pms/permissions';
import { SCORE_RANGE } from '../../lib/pms/constants';
import { getGrade, isValidScore, requiresBelowThresholdReasons, requiresOutstandingReasons } from '../../lib/pms/scoring';
import { StatusBadge } from '../../components/pms/StatusBadge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Skeleton } from '../../components/ui/Skeleton';
import { EvidencePanel } from '../../components/pms/EvidencePanel';
import type { PMSEvaluation, PMSReportSection, PMSAnnexure, PMSReport, ReportStatus } from '../../types/pms';
import { friendlyError } from '../../lib/errors';

type ReportDetail = PMSReport & { sections: PMSReportSection[]; annexures: PMSAnnexure[] };

// Display order for the cycle-progress strip — earliest stage first.
const STATUS_ORDER: ReportStatus[] = [
  'DRAFT', 'SUBMITTED', 'UNDER_EVALUATION_COMMITTEE_REVIEW',
  'EMPOWERED_COMMITTEE_REVIEW', 'FINALIZED', 'UNDER_GRIEVANCE_REVIEW', 'NOT_ASSESSED',
];
const STATUS_LABEL: Record<ReportStatus, string> = {
  DRAFT: 'Draft', SUBMITTED: 'Submitted',
  UNDER_EVALUATION_COMMITTEE_REVIEW: 'With Evaluators',
  EMPOWERED_COMMITTEE_REVIEW: 'With Committee',
  FINALIZED: 'Finalized', NOT_ASSESSED: 'Not Assessed',
  UNDER_GRIEVANCE_REVIEW: 'Grievance',
};

export default function CommitteeQueue() {
  const { user } = useAuth();
  const { reports, isLoading, personName, getReportEvaluations, getReport, finalizeReport, finalizeSeniorReport } = usePMS();

  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [reportEvaluations, setReportEvaluations] = useState<PMSEvaluation[]>([]);
  const [reportDetail, setReportDetail] = useState<ReportDetail | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [finalScore, setFinalScore] = useState('');
  const [justification, setJustification] = useState('');
  const [reasonsOutstanding, setReasonsOutstanding] = useState('');
  const [reasonsBelow, setReasonsBelow] = useState('');
  const [suggestions, setSuggestions] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfWarning, setPdfWarning] = useState<string | null>(null);

  const statusCounts = useMemo(
    () => STATUS_ORDER
      .map(s => ({ status: s, count: reports.filter(r => r.status === s).length }))
      .filter(s => s.count > 0),
    [reports],
  );

  // MasterAdmin may watch the queue; only the Empowered Committee decides.
  if (!user || !(canCommitteeDecide(user) || user.activeRole === 'MasterAdmin')) return <Navigate to="/pms" replace />;
  const canDecide = canCommitteeDecide(user);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  // Annexure-II is evaluated by the DG outside SURYA — the committee records
  // the returned Appendix-C outcome straight from SUBMITTED.
  const committeeReports = reports.filter(r =>
    r.status === 'EMPOWERED_COMMITTEE_REVIEW'
    || (r.track === 'ANNEXURE_II' && r.status === 'SUBMITTED')
  );

  const openModal = async (reportId: string) => {
    setSelectedReportId(reportId);
    setFinalScore('');
    setJustification('');
    setReasonsOutstanding('');
    setReasonsBelow('');
    setSuggestions('');
    setError(null);
    setReportDetail(null);
    setLoadingReview(true);
    try {
      const [evals, detail] = await Promise.all([
        getReportEvaluations(reportId),
        getReport(reportId).catch(() => null),
      ]);
      setReportEvaluations(evals.filter(e => e.status === 'COMPLETED'));
      setReportDetail(detail);
    } catch {
      setReportEvaluations([]);
    } finally {
      setLoadingReview(false);
    }
  };

  const selectedReport = reports.find(r => r.id === selectedReportId);
  const isSenior = selectedReport != null && selectedReport.track !== 'STANDARD';

  const parsedScore = finalScore === '' ? null : parseInt(finalScore, 10);
  const needsOutstanding = parsedScore != null && !isNaN(parsedScore) && requiresOutstandingReasons(parsedScore);
  const needsBelow = parsedScore != null && !isNaN(parsedScore) && requiresBelowThresholdReasons(parsedScore);
  const justLen = justification.trim().length;

  const handleFinalize = async () => {
    if (!selectedReportId) return;
    if (isSenior) {
      if (justLen < 50) {
        setError('Review remarks must be at least 50 characters.');
        return;
      }
      setSaving(true);
      setError(null);
      try {
        await finalizeSeniorReport(selectedReportId, justification);
        setSelectedReportId(null);
      } catch (e) {
        setError(friendlyError(e, 'Finalization failed'));
      } finally {
        setSaving(false);
      }
      return;
    }
    if (parsedScore == null || !isValidScore(parsedScore)) {
      setError(`Score must be a whole number between ${SCORE_RANGE.min} and ${SCORE_RANGE.max}.`);
      return;
    }
    if (justLen < 50) {
      setError('Justification must be at least 50 characters.');
      return;
    }
    if (needsOutstanding && !reasonsOutstanding.trim()) {
      setError('Scores of 90 or above require reasons for the Outstanding grade.');
      return;
    }
    if (needsBelow && (!reasonsBelow.trim() || !suggestions.trim())) {
      setError('Scores of 75 or below require reasons and suggestions for improvement.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const filed = await finalizeReport(selectedReportId, {
        finalScore: parsedScore,
        justification,
        reasonsForOutstanding: reasonsOutstanding || undefined,
        reasonsBelowThreshold: reasonsBelow || undefined,
        suggestionsForImprovement: suggestions || undefined,
      });
      setPdfWarning(filed ? null
        : 'Report finalized, but the final PDF record was not filed. A PMS admin must open the report and press "File final record".');
      setSelectedReportId(null);
    } catch (e) {
      setError(friendlyError(e, 'Finalization failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-serif font-medium text-text">Empowered Committee Queue</h1>
      <p className="text-sm text-text-muted">
        {committeeReports.length} report{committeeReports.length !== 1 ? 's' : ''} awaiting final decision
      </p>
      {pdfWarning && <p className="text-sm text-danger">{pdfWarning}</p>}

      {statusCounts.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {statusCounts.map(s => (
            <div key={s.status} className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-border bg-surface text-xs">
              <span className="text-text-muted">{STATUS_LABEL[s.status]}</span>
              <span className="font-semibold text-text tabular-nums">{s.count}</span>
            </div>
          ))}
        </div>
      )}

      {committeeReports.length === 0 ? (
        <div className="py-16 text-center text-text-muted border border-border rounded-2xl">
          No reports awaiting committee decision.
        </div>
      ) : (
        <div className="divide-y divide-border border border-border rounded-2xl overflow-hidden">
          {committeeReports.map(r => (
            <div
              key={r.id}
              className="flex items-center justify-between px-5 py-4 bg-surface hover:bg-surface-hover transition-colors"
            >
              <div>
                <p className="font-medium text-text text-sm">{r.cycle?.name ?? r.cycleId}</p>
                <p className="text-xs text-text-muted mt-0.5">
                  {personName(r.scientistId)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <StatusBadge status={r.status} />
                {canDecide && <Button size="sm" onClick={() => openModal(r.id)}>Decide</Button>}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        isOpen={!!selectedReportId}
        onClose={() => setSelectedReportId(null)}
        title="Empowered Committee Decision"
      >
        <div className="space-y-4 p-4">
          <p className="text-sm font-medium text-text-muted">{selectedReport && personName(selectedReport.scientistId)} · {selectedReport?.cycle?.name}</p>

          {selectedReport?.proformaVersion === '2026' ? (
            <div className="space-y-4">
              <Report2026Summary report={selectedReport} />
              <Finalize2026 report={selectedReport} onDone={() => setSelectedReportId(null)} />
            </div>
          ) : loadingReview ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <>
              {/* Evaluation Committee appraisals */}
              <div className="p-4 bg-surface border border-border rounded-xl">
                <h3 className="text-sm font-semibold text-text mb-2">Evaluation Committee Appraisal</h3>
                {reportEvaluations.length > 0 ? (
                  <div className="space-y-1.5">
                    {reportEvaluations.map(ev => (
                      <p key={ev.id} className="text-sm text-text">
                        <span className="text-xs text-text-muted">{personName(ev.evaluatorId)}</span>{' '}
                        {ev.totalScore != null
                          ? <>scored <strong>{ev.totalScore}</strong> ({getGrade(ev.totalScore)})</>
                          : 'no total score recorded'}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-text-muted">No completed evaluations on record.</p>
                )}
              </div>

              {reportDetail && !isSenior && <ReportAWPSection report={reportDetail} />}

              {/* Institutional evidence — claim corroboration + trajectory */}
              {reportDetail && (
                <EvidencePanel report={reportDetail} sections={reportDetail.sections} />
              )}

              {!isSenior && (
               <>
              {/* Final score */}
              <div>
                <label className="block text-sm font-medium text-text mb-1">
                  Final Score ({SCORE_RANGE.min} – {SCORE_RANGE.max}, whole numbers)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={SCORE_RANGE.min}
                    max={SCORE_RANGE.max}
                    step={1}
                    value={finalScore}
                    onChange={e => setFinalScore(e.target.value)}
                    placeholder="0 – 100"
                    className="w-32 px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta"
                  />
                  {parsedScore != null && !isNaN(parsedScore) && (
                    <span className="text-sm text-text-muted">{getGrade(parsedScore)}</span>
                  )}
                </div>
              </div>

              {needsOutstanding && (
                <div>
                  <label className="block text-sm font-medium text-text mb-1">
                    Reasons for Outstanding grade <span className="text-danger">*</span>
                  </label>
                  <textarea
                    rows={3}
                    value={reasonsOutstanding}
                    onChange={e => setReasonsOutstanding(e.target.value)}
                    placeholder="Mandatory for scores of 90 or above…"
                    className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none"
                  />
                </div>
              )}
              {needsBelow && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-text mb-1">
                      Reasons for score below threshold <span className="text-danger">*</span>
                    </label>
                    <textarea
                      rows={3}
                      value={reasonsBelow}
                      onChange={e => setReasonsBelow(e.target.value)}
                      placeholder="Mandatory for scores of 75 or below…"
                      className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-text mb-1">
                      Suggestions for improvement <span className="text-danger">*</span>
                    </label>
                    <textarea
                      rows={3}
                      value={suggestions}
                      onChange={e => setSuggestions(e.target.value)}
                      placeholder="Mandatory for scores of 75 or below…"
                      className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none"
                    />
                  </div>
                </>
              )}
               </>
              )}

              {/* Justification */}
              <div>
                <label className="block text-sm font-medium text-text mb-1">
                  {isSenior ? 'Review remarks' : 'Justification'}{' '}
                  <span className="text-text-muted font-normal">(min 50 characters)</span>
                </label>
                <textarea
                  rows={4}
                  value={justification}
                  onChange={e => setJustification(e.target.value)}
                  placeholder="Explain the basis for the final score decision…"
                  className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none"
                />
                <p className={`text-xs mt-1 ${justLen < 50 ? 'text-danger' : 'text-archive-green'}`}>
                  {justLen}/50 characters minimum
                </p>
              </div>

              {error && <p role="alert" className="text-sm text-danger">{error}</p>}

              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setSelectedReportId(null)}>Cancel</Button>
                <Button
                  onClick={handleFinalize}
                  isLoading={saving}
                  disabled={justLen < 50}
                >
                  Finalize Report
                </Button>
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
