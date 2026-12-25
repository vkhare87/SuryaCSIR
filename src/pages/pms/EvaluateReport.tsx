import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Navigate } from 'react-router-dom';
import { usePMS } from '../../contexts/PMSContext';
import { useAuth } from '../../contexts/AuthContext';
import { EVALUATION_DIMENSIONS, SCORE_RANGE } from '../../lib/pms/constants';
import { PEN_PICTURE_SPECS } from '../../lib/pms/annexureSpecs';
import { getGrade, requiresBelowThresholdReasons, requiresOutstandingReasons } from '../../lib/pms/scoring';
import { Button } from '../../components/ui/Button';
import { Skeleton } from '../../components/ui/Skeleton';
import { EvidencePanel } from '../../components/pms/EvidencePanel';
import { PenPictureForm } from '../../components/pms/PenPictureForm';
import { ReportAWPSection } from '../../components/pms/ReportAWPSection';
import { PanelScore2026 } from '../../components/pms/Assessment2026Forms';
import type { PenPicture, PMSReportSection, PMSAnnexure, PMSReport } from '../../types/pms';
import { friendlyError } from '../../lib/errors';

type ReportDetail = PMSReport & { sections: PMSReportSection[]; annexures: PMSAnnexure[] };

export default function EvaluateReport() {
  const { evaluationId } = useParams<{ evaluationId: string }>();
  const { user } = useAuth();
  const { evaluations, reports, saveEvaluationScores, completeEvaluation, savePenPicture, getReport, personName } = usePMS();
  const navigate = useNavigate();

  const evaluation = evaluations.find(e => e.id === evaluationId);
  const report = evaluation ? reports.find(r => r.id === evaluation.reportId) : undefined;

  const [scores, setScores] = useState<Record<string, number>>({});
  const [totalScore, setTotalScore] = useState<number | null>(null);
  const [comments, setComments] = useState('');
  const [reasonsOutstanding, setReasonsOutstanding] = useState('');
  const [reasonsBelow, setReasonsBelow] = useState('');
  const [suggestions, setSuggestions] = useState('');
  const [penPicture, setPenPicture] = useState<PenPicture>({ ratings: {}, narrative: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportDetail, setReportDetail] = useState<ReportDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  useEffect(() => {
    if (evaluation) {
      setScores(evaluation.scores ?? {});
      setTotalScore(evaluation.totalScore);
      setComments(evaluation.comments ?? '');
      setReasonsOutstanding(evaluation.reasonsForOutstanding ?? '');
      setReasonsBelow(evaluation.reasonsBelowThreshold ?? '');
      setSuggestions(evaluation.suggestionsForImprovement ?? '');
      setPenPicture(evaluation.penPicture ?? { ratings: {}, narrative: '' });
    }
  }, [evaluation]);

  const loadDetail = useCallback(async (reportId: string) => {
    setLoadingDetail(true);
    try {
      const detail = await getReport(reportId);
      setReportDetail(detail);
    } catch {
      // non-critical — summary still visible from report state
    } finally {
      setLoadingDetail(false);
    }
  }, [getReport]);

  useEffect(() => {
    if (evaluation?.reportId) void loadDetail(evaluation.reportId);
  }, [evaluation?.reportId, loadDetail]);

  if (!user) return null;
  if (!evaluation) return <Navigate to="/pms/evaluate" replace />;
  if (evaluation.evaluatorId !== user.id) return <Navigate to="/pms/evaluate" replace />;

  const setScore = (key: string, val: string) => {
    const n = parseInt(val, 10);
    if (!isNaN(n)) {
      setScores(prev => ({
        ...prev,
        [key]: Math.min(SCORE_RANGE.max, Math.max(SCORE_RANGE.min, n)),
      }));
    } else if (val === '') {
      setScores(prev => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const filledCount = EVALUATION_DIMENSIONS.filter(d => scores[d.key] != null).length;
  const avgScore = filledCount === EVALUATION_DIMENSIONS.length
    ? Math.round(EVALUATION_DIMENSIONS.reduce((s, d) => s + (scores[d.key] ?? 0), 0) / EVALUATION_DIMENSIONS.length)
    : null;

  const effectiveTotal = totalScore ?? avgScore;
  const needsOutstanding = effectiveTotal != null && requiresOutstandingReasons(effectiveTotal);
  const needsBelow = effectiveTotal != null && requiresBelowThresholdReasons(effectiveTotal);

  const summaryReport = reportDetail ?? report;
  const nonSubmission = Boolean(summaryReport?.nonSubmissionCertificatePath);

  const track = summaryReport?.track ?? 'STANDARD';
  const isSenior = track !== 'STANDARD';
  const penGroups = isSenior ? PEN_PICTURE_SPECS[track as 'ANNEXURE_I' | 'ANNEXURE_II'] : [];
  const penComplete = penGroups.every(g => g.rows.every(r => penPicture.ratings[r.key]))
    && penPicture.narrative.trim().length > 0;

  const handleSave = async (complete: boolean) => {
    if (isSenior) {
      if (complete && !penComplete) {
        setError('Rate every row of the pen picture and record the evaluation report before submitting.');
        return;
      }
      setSaving(true);
      setError(null);
      try {
        await savePenPicture(evaluation.id, penPicture, complete);
        navigate('/pms/evaluate');
      } catch (e) {
        setError(friendlyError(e, 'Save failed'));
      } finally {
        setSaving(false);
      }
      return;
    }
    if (complete && effectiveTotal == null) {
      setError(nonSubmission
        ? 'Enter a total score (a zero score is permitted for non-submission).'
        : 'Score all 12 dimensions or enter a total score before submitting.');
      return;
    }
    if (complete && needsOutstanding && !reasonsOutstanding.trim()) {
      setError('Scores of 90 or above require reasons for the Outstanding grade.');
      return;
    }
    if (complete && needsBelow && (!reasonsBelow.trim() || !suggestions.trim())) {
      setError('Scores of 75 or below require reasons and suggestions for improvement.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        scores,
        totalScore: effectiveTotal ?? 0,
        comments,
        reasonsForOutstanding: reasonsOutstanding || undefined,
        reasonsBelowThreshold: reasonsBelow || undefined,
        suggestionsForImprovement: suggestions || undefined,
      };
      if (complete) {
        await completeEvaluation(evaluation.id, payload);
      } else {
        await saveEvaluationScores(evaluation.id, payload);
      }
      navigate('/pms/evaluate');
    } catch (e) {
      setError(friendlyError(e, 'Save failed'));
    } finally {
      setSaving(false);
    }
  };

  const isCompleted = evaluation.status === 'COMPLETED';

  // A 2026 report gets one panel score, not one per member.
  if (report?.proformaVersion === '2026' && !isCompleted) {
    return (
      <div className="space-y-6 max-w-3xl">
        <div>
          <h1 className="text-2xl font-serif font-medium text-text">Evaluation Committee Appraisal</h1>
          <p className="text-sm text-text-muted mt-1">{personName(report.scientistId)} · {report.cycle?.name}</p>
        </div>
        <PanelScore2026 report={report} />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-serif font-medium text-text">Evaluation Committee Appraisal</h1>
        <p className="text-sm text-text-muted mt-1">
          {report?.cycle?.name ?? 'Report'} · {report ? personName(report.scientistId) : ''}
        </p>
        {isCompleted && (
          <p className="mt-2 text-sm text-archive-green bg-archive-green/10 px-3 py-1.5 rounded-lg inline-block">
            Evaluation submitted — read-only
          </p>
        )}
      </div>

      {nonSubmission && (
        <div className="px-4 py-3 bg-badge-warning-bg border border-turmeric/30 text-badge-warning-fg text-sm rounded-xl">
          Self-appraisal was not submitted by the May 15 deadline (non-submission certificate on file).
          You may award a <strong>zero score</strong> or rate strictly on Reporting Officer inputs.
        </div>
      )}

      {/* Report summary */}
      {loadingDetail ? (
        <Skeleton className="h-20 w-full" />
      ) : summaryReport && (
        <div className="p-4 bg-surface border border-border rounded-2xl">
          <h2 className="font-semibold text-sm text-text mb-2">Report Summary</h2>
          <p className="text-xs text-text-muted">
            Period: {summaryReport.periodFrom ?? '—'} – {summaryReport.periodTo ?? '—'}
          </p>
          {summaryReport.selfScore != null && (
            <p className="text-xs text-text-muted">
              Self-score: {summaryReport.selfScore} ({getGrade(summaryReport.selfScore)})
            </p>
          )}
          {summaryReport.systemRemark && (
            <p className="text-xs text-badge-warning-fg mt-1">{summaryReport.systemRemark}</p>
          )}
        </div>
      )}

      {/* The approved plan this year's work is judged against (§5.E) */}
      {reportDetail && !isSenior && <ReportAWPSection report={reportDetail} />}

      {/* Institutional evidence — claim corroboration + trajectory */}
      {reportDetail && (
        <EvidencePanel report={reportDetail} sections={reportDetail.sections} />
      )}

      {isSenior ? (
        <PenPictureForm
          groups={penGroups}
          value={penPicture}
          onChange={setPenPicture}
          disabled={isCompleted}
        />
      ) : (
       <>
      {/* 12-dimension score grid (worksheet) */}
      <div className="space-y-3">
        <h2 className="font-semibold text-text">
          Dimension Scores{' '}
          <span className="text-text-muted font-normal text-sm">
            (whole numbers {SCORE_RANGE.min} – {SCORE_RANGE.max}) · {filledCount}/{EVALUATION_DIMENSIONS.length} filled
          </span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {EVALUATION_DIMENSIONS.map(dim => (
            <div key={dim.key} className="p-4 bg-surface border border-border rounded-xl">
              <label htmlFor={`score-${dim.key}`} className="block text-sm font-medium text-text mb-0.5">{dim.label}</label>
              <p className="text-xs text-text-muted mb-2">{dim.description}</p>
              <div className="flex items-center gap-2">
                <input
                  id={`score-${dim.key}`}
                  type="number"
                  min={SCORE_RANGE.min}
                  max={SCORE_RANGE.max}
                  step={1}
                  value={scores[dim.key] ?? ''}
                  onChange={e => setScore(dim.key, e.target.value)}
                  disabled={isCompleted}
                  placeholder={`${SCORE_RANGE.min}–${SCORE_RANGE.max}`}
                  className="w-24 px-2 py-1.5 border border-border rounded-lg text-sm bg-background text-text focus:outline-none focus:border-terracotta disabled:opacity-50"
                />
                {scores[dim.key] != null && (
                  <span className="text-xs text-text-muted">{getGrade(scores[dim.key])}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Total score + grade */}
      <div className="p-4 bg-badge-warning-bg border border-terracotta/20 rounded-2xl space-y-2">
        <div className="flex items-center gap-3">
          <label htmlFor="score-total" className="text-sm font-medium text-terracotta">Total score (0–100):</label>
          <input
            id="score-total"
            type="number"
            min={SCORE_RANGE.min}
            max={SCORE_RANGE.max}
            step={1}
            value={totalScore ?? ''}
            onChange={e => {
              const n = parseInt(e.target.value, 10);
              setTotalScore(isNaN(n) ? null : Math.min(SCORE_RANGE.max, Math.max(SCORE_RANGE.min, n)));
            }}
            disabled={isCompleted}
            placeholder={avgScore != null ? String(avgScore) : '—'}
            className="w-24 px-2 py-1.5 border border-border rounded-lg text-sm bg-background text-text focus:outline-none focus:border-terracotta disabled:opacity-50"
          />
          {effectiveTotal != null && (
            <span className="text-sm font-medium text-terracotta">Grade: {getGrade(effectiveTotal)}</span>
          )}
        </div>
        {avgScore != null && totalScore == null && (
          <p className="text-xs text-text-muted">Defaults to dimension average ({avgScore}) unless overridden.</p>
        )}
      </div>

      {/* Conditional mandatory reasons */}
      {needsOutstanding && (
        <div>
          <label htmlFor="reasons-outstanding" className="block text-sm font-medium text-text mb-1">
            Reasons for Outstanding grade <span className="text-danger">*</span>
          </label>
          <textarea
            id="reasons-outstanding"
            rows={3}
            value={reasonsOutstanding}
            onChange={e => setReasonsOutstanding(e.target.value)}
            disabled={isCompleted}
            placeholder="Mandatory for scores of 90 or above…"
            className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none disabled:opacity-50"
          />
        </div>
      )}
      {needsBelow && (
        <>
          <div>
            <label htmlFor="reasons-below" className="block text-sm font-medium text-text mb-1">
              Reasons for score below threshold <span className="text-danger">*</span>
            </label>
            <textarea
              id="reasons-below"
              rows={3}
              value={reasonsBelow}
              onChange={e => setReasonsBelow(e.target.value)}
              disabled={isCompleted}
              placeholder="Mandatory for scores of 75 or below…"
              className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none disabled:opacity-50"
            />
          </div>
          <div>
            <label htmlFor="suggestions" className="block text-sm font-medium text-text mb-1">
              Suggestions for improvement <span className="text-danger">*</span>
            </label>
            <textarea
              id="suggestions"
              rows={3}
              value={suggestions}
              onChange={e => setSuggestions(e.target.value)}
              disabled={isCompleted}
              placeholder="Mandatory for scores of 75 or below…"
              className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none disabled:opacity-50"
            />
          </div>
        </>
      )}
       </>
      )}

      {/* Comments */}
      <div>
        <label htmlFor="comments" className="block text-sm font-medium text-text mb-1">Comments (optional)</label>
        <textarea
          id="comments"
          rows={4}
          value={comments}
          onChange={e => setComments(e.target.value)}
          disabled={isCompleted}
          placeholder="Additional observations or remarks…"
          className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none disabled:opacity-50"
        />
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 bg-badge-danger-bg border border-danger/30 text-badge-danger-fg text-sm rounded-xl">
          {error}
        </div>
      )}

      {isCompleted ? (
        <Button variant="ghost" onClick={() => navigate('/pms/evaluate')}>Back to Queue</Button>
      ) : (
        <div className="flex gap-3">
          <Button variant="ghost" onClick={() => navigate('/pms/evaluate')}>Back</Button>
          <Button variant="secondary" onClick={() => handleSave(false)} isLoading={saving}>
            Save Draft
          </Button>
          <Button
            onClick={() => handleSave(true)}
            isLoading={saving}
            disabled={isSenior ? !penComplete : effectiveTotal == null}
          >
            Submit Appraisal
          </Button>
        </div>
      )}
    </div>
  );
}
