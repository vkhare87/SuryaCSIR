import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { usePMS } from '../../contexts/PMSContext';
import { useAuth } from '../../contexts/AuthContext';
import { getGrade } from '../../lib/pms/scoring';
import { canAdmin } from '../../lib/pms/permissions';
import { EC_ACTION_LABEL } from '../../lib/pms/constants';
import { representationWindowOpen } from '../../lib/pms/deadlines';
import { StatusBadge } from '../../components/pms/StatusBadge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Skeleton } from '../../components/ui/Skeleton';
import { ReportAWPSection } from '../../components/pms/ReportAWPSection';
import { Part1Panel } from '../../components/pms/Part1Panel';
import { ReportItemsPanel } from '../../components/pms/ReportItemsPanel';
import type { PMSReport, PMSReportSection, PMSAnnexure, PMSAWPActivity, PMSCommitteeDecision } from '../../types/pms';
import { friendlyError } from '../../lib/errors';

type FullReport = PMSReport & { sections: PMSReportSection[]; annexures: PMSAnnexure[]; awpActivities: PMSAWPActivity[] };

export default function ReportView() {
  const { id } = useParams<{ id: string }>();
  const {
    getReport, getCommitteeDecision, submitRepresentation, refileFinalizedReport,
    committees, empoweredMembers, representations, addRepresentationObservation,
  } = usePMS();
  const [observation, setObservation] = useState('');
  const [observing, setObserving] = useState(false);
  const [observeError, setObserveError] = useState<string | null>(null);
  const { user } = useAuth();
  const navigate = useNavigate();

  const [report, setReport] = useState<FullReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [committeeDecision, setCommitteeDecision] = useState<PMSCommitteeDecision | null>(null);
  const [exportLoading, setExportLoading] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [refiling, setRefiling] = useState(false);
  const [refileResult, setRefileResult] = useState<string | null>(null);
  const [showRepresent, setShowRepresent] = useState(false);
  const [grounds, setGrounds] = useState('');
  const [representError, setRepresentError] = useState<string | null>(null);
  const [representing, setRepresenting] = useState(false);

  useEffect(() => {
    if (!id) return;
    getReport(id)
      .then(r => {
        if (r.status === 'DRAFT') {
          navigate(`/pms/reports/${id}/edit`, { replace: true });
          return;
        }
        setReport(r);
        getCommitteeDecision(id).then(setCommitteeDecision).catch(() => {});
      })
      .catch(() => navigate('/pms', { replace: true }))
      .finally(() => setLoading(false));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleExportPDF = async () => {
    if (!report) return;
    setExportError(null);
    setExportLoading(true);
    try {
      const [{ pdf }, { ReportPDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('../../components/pms/ReportPDF'),
      ]);
      const blob = await pdf(
        <ReportPDF
          report={report}
          sections={report.sections}
          annexures={report.annexures}
          finalScore={committeeDecision?.finalScore}
          justification={committeeDecision?.justification}
          panelScore={committeeDecision?.panelScore}
          ecAction={committeeDecision?.ecAction}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `PMS_Report_${report.id.slice(0, 8)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError(friendlyError(e, 'Failed to export PDF'));
    } finally {
      setExportLoading(false);
    }
  };

  const handleRefile = async () => {
    if (!report) return;
    setRefiling(true);
    const ok = await refileFinalizedReport(report.id);
    setRefileResult(ok ? 'Final record filed.' : 'Filing failed. Try again.');
    setRefiling(false);
  };

  const handleRepresent = async () => {
    if (!report) return;
    if (grounds.trim().length < 20) {
      setRepresentError('Please state your grounds in at least 20 characters.');
      return;
    }
    setRepresenting(true);
    setRepresentError(null);
    try {
      await submitRepresentation(report.id, grounds);
      setShowRepresent(false);
      setReport({ ...report, status: 'UNDER_GRIEVANCE_REVIEW' });
    } catch (e) {
      setRepresentError(friendlyError(e, 'Failed to submit representation'));
    } finally {
      setRepresenting(false);
    }
  };

  if (loading) return <Skeleton className="h-40 w-full" />;
  if (!report) return null;

  const canRepresent = user?.id === report.scientistId && representationWindowOpen(report);
  const pendingRep = representations.find(r => r.reportId === report.id && r.status === 'PENDING');
  const onCommittee = !!user && (
    committees.some(c => c.id === report.committeeId && (c.members ?? []).some(m => m.userId === user.id))
    || empoweredMembers.some(m => m.cycleId === report.cycleId && m.userId === user.id));

  const handleObserve = async () => {
    if (!pendingRep) return;
    if (observation.trim().length < 20) {
      setObserveError('The observation must be at least 20 characters.');
      return;
    }
    setObserving(true);
    setObserveError(null);
    try {
      await addRepresentationObservation(pendingRep.id, observation.trim());
      setObservation('');
    } catch (e) {
      setObserveError(friendlyError(e, 'Failed to save the observation'));
    } finally {
      setObserving(false);
    }
  };
  const isSenior = report.track !== 'STANDARD';
  const heading = report.track === 'ANNEXURE_II'
    ? 'Performance Mapping Proforma — Director'
    : report.track === 'ANNEXURE_I'
      ? 'Performance Mapping Proforma — Chief Scientist / OS / DS'
      : (report.cycle?.name ?? 'Appraisal Report');

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={() => navigate('/pms')}>← Back</Button>
        <h1 className="text-2xl font-serif font-medium text-text flex-1">
          {heading}
        </h1>
        <StatusBadge status={report.status} />
        {user && canAdmin(user) && report.status === 'FINALIZED' && (
          <Button variant="secondary" size="sm" onClick={handleRefile} isLoading={refiling}>
            File final record
          </Button>
        )}
        {refileResult && <span className="text-xs text-text-muted">{refileResult}</span>}
        <Button variant="secondary" size="sm" onClick={handleExportPDF} isLoading={exportLoading}>
          <Download size={14} className="mr-1.5" /> Export PDF
        </Button>
      </div>

      {exportError && (
        <p role="alert" className="text-sm text-danger">{exportError}</p>
      )}

      {report.systemRemark && (
        <div className="px-4 py-3 bg-badge-warning-bg border border-turmeric/30 text-badge-warning-fg text-sm rounded-xl">
          <span className="font-medium">System remark:</span> {report.systemRemark}
        </div>
      )}

      <div className="bg-surface border border-border rounded-2xl p-5">
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <span className="text-text-muted">Period: </span>
            <span className="text-text">
              {report.periodFrom && report.periodTo
                ? `${report.periodFrom} – ${report.periodTo}`
                : '—'}
            </span>
          </div>
          {!isSenior && (
            <div>
              <span className="text-text-muted">Self Score: </span>
              <span className="text-text">
                {report.selfScore != null ? `${report.selfScore} (${getGrade(report.selfScore)})` : '—'}
              </span>
            </div>
          )}
          {report.submittedAt && (
            <div>
              <span className="text-text-muted">Submitted: </span>
              <span className="text-text">{new Date(report.submittedAt).toLocaleDateString()}</span>
            </div>
          )}
          {report.dutyDays != null && (
            <div>
              <span className="text-text-muted">Duty Days: </span>
              <span className="text-text">{report.dutyDays}</span>
            </div>
          )}
        </div>
      </div>

      {report.proformaVersion === '2026' && (
        <>
          <Part1Panel report={report} />
          <ReportItemsPanel reportId={report.id} editable={false} />
        </>
      )}

      {/* Final decision */}
      {committeeDecision?.finalScore != null && (
        <div className="bg-surface border border-border rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-text">Final Decision</h2>
            {canRepresent && (
              <Button size="sm" variant="secondary" onClick={() => { setGrounds(''); setRepresentError(null); setShowRepresent(true); }}>
                Submit Representation
              </Button>
            )}
          </div>
          <p className="text-sm text-text">
            Final score: <strong>{committeeDecision.finalScore}</strong> — Grade:{' '}
            <strong>{getGrade(committeeDecision.finalScore)}</strong>
          </p>
          {committeeDecision.panelScore != null && (
            <p className="text-sm text-text">Evaluation Committee: <strong>{committeeDecision.panelScore}</strong></p>
          )}
          {committeeDecision.ecAction && (
            <p className="text-sm text-text">Empowered Committee: <strong>{EC_ACTION_LABEL[committeeDecision.ecAction]}</strong></p>
          )}
          <p className="text-xs text-text-muted italic">"{committeeDecision.justification}"</p>
          {committeeDecision.reasonsForOutstanding && (
            <p className="text-xs text-text-muted"><span className="font-medium">Reasons for Outstanding:</span> {committeeDecision.reasonsForOutstanding}</p>
          )}
          {committeeDecision.reasonsBelowThreshold && (
            <p className="text-xs text-text-muted"><span className="font-medium">Reasons below threshold:</span> {committeeDecision.reasonsBelowThreshold}</p>
          )}
          {committeeDecision.suggestionsForImprovement && (
            <p className="text-xs text-text-muted"><span className="font-medium">Suggestions:</span> {committeeDecision.suggestionsForImprovement}</p>
          )}
          {canRepresent && (
            <p className="text-xs text-text-muted">
              You may submit a representation within 15 days of the score being communicated.
            </p>
          )}
        </div>
      )}

      {/* Committee observation on a pending representation (2026 guidelines) */}
      {pendingRep && onCommittee && (
        <div className="bg-surface border border-border rounded-2xl p-5 space-y-3">
          <h2 className="font-semibold text-text">Representation by the scientist</h2>
          <p className="text-sm text-text-muted">{pendingRep.grounds}</p>
          <label htmlFor="rep-observation" className="block text-sm font-medium text-text">
            Your committee's observation <span className="text-text-muted font-normal">(min 20 characters)</span>
          </label>
          <textarea
            id="rep-observation"
            rows={3}
            value={observation}
            onChange={e => setObservation(e.target.value)}
            className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none"
          />
          {observeError && <p role="alert" className="text-sm text-danger">{observeError}</p>}
          <Button size="sm" onClick={handleObserve} isLoading={observing}>Send observation</Button>
        </div>
      )}

      {/* Part V: Annual Work Plan */}
      {report.awpActivities.length > 0 && (
        <div className="space-y-2">
          <h2 className="font-semibold text-text">Part V — Annual Work Plan</h2>
          <div className="divide-y divide-border border border-border rounded-2xl overflow-hidden">
            {report.awpActivities.map(a => (
              <div key={a.id} className="px-4 py-3 bg-surface text-sm">
                <p className="text-text font-medium">{a.natureOfActivity}</p>
                <p className="text-xs text-text-muted">
                  Role: {a.role} · Time committed: {a.timeCommittedPercentage}%
                </p>
                {a.milestones.length > 0 && (
                  <p className="text-xs text-text-muted mt-0.5">Milestones: {a.milestones.join('; ')}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {report.track === 'STANDARD' && <ReportAWPSection report={report} />}

      {report.sections.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-semibold text-text">Sections</h2>
          {report.sections.map(s => (
            <div key={s.id} className="bg-surface border border-border rounded-xl p-4">
              <p className="text-xs font-mono font-medium text-text-muted mb-2 uppercase tracking-wider">
                {s.sectionKey}
              </p>
              <pre className="text-xs text-text overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(s.data, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}

      {report.annexures.length > 0 && (
        <div className="space-y-2">
          <h2 className="font-semibold text-text">Annexures</h2>
          {report.annexures.map(a => (
            <div
              key={a.id}
              className="flex items-center justify-between px-4 py-3 bg-surface border border-border rounded-xl text-sm"
            >
              <span className="text-text">{a.fileName}</span>
              <span className="text-xs text-text-muted">{(a.fileSize / 1024).toFixed(0)} KB</span>
            </div>
          ))}
        </div>
      )}

      <Modal isOpen={showRepresent} onClose={() => setShowRepresent(false)} title="Submit Representation">
        <div className="space-y-4 p-4">
          <p className="text-sm text-text-muted">
            Your representation will be routed to the independent 5-member Grievance Redressal Committee.
          </p>
          <textarea
            rows={5}
            value={grounds}
            onChange={e => setGrounds(e.target.value)}
            placeholder="State the grounds for your representation…"
            className="w-full px-3 py-2 border border-border rounded-xl text-sm bg-background text-text focus:outline-none focus:border-terracotta resize-none"
          />
          {representError && <p className="text-sm text-danger">{representError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowRepresent(false)}>Cancel</Button>
            <Button onClick={handleRepresent} isLoading={representing}>Submit</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
