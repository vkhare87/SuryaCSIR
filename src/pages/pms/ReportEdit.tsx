import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { usePMS } from '../../contexts/PMSContext';
import { ReportWizard } from '../../components/pms/ReportWizard';
import { Part1Panel } from '../../components/pms/Part1Panel';
import { ReportItemsPanel } from '../../components/pms/ReportItemsPanel';
import { Button } from '../../components/ui/Button';
import { Skeleton } from '../../components/ui/Skeleton';
import { isPastSelfAppraisalDeadline } from '../../lib/pms/deadlines';
import type { PMSReport, PMSReportSection, PMSAnnexure, PMSAWPActivity } from '../../types/pms';

type FullReport = PMSReport & { sections: PMSReportSection[]; annexures: PMSAnnexure[]; awpActivities: PMSAWPActivity[] };

export default function ReportEdit() {
  const { id } = useParams<{ id: string }>();
  const { getReport, cycles } = usePMS();
  const navigate = useNavigate();

  const [report, setReport] = useState<FullReport | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    getReport(id)
      .then(r => {
        if (r.status !== 'DRAFT') {
          navigate(`/pms/reports/${id}`, { replace: true });
          return;
        }
        setReport(r);
      })
      .catch(() => navigate('/pms', { replace: true }))
      .finally(() => setLoading(false));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <Skeleton className="h-40 w-full" />;
  if (!report) return null;

  const cycle = cycles.find(c => c.id === report.cycleId);
  const cycleOpen = !!(cycle && cycle.status === 'OPEN');

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={() => navigate('/pms')}>← Back</Button>
        <h1 className="text-2xl font-serif font-medium text-text flex-1">
          {cycle?.name ?? 'Appraisal Report'} — Edit
        </h1>
        {!cycleOpen && (
          <span className="text-xs text-badge-warning-fg bg-badge-warning-bg px-2 py-1 rounded-full">
            Cycle closed — cannot submit
          </span>
        )}
      </div>
      {cycleOpen && cycle && isPastSelfAppraisalDeadline(cycle) && (
        <p role="status" className="text-sm text-badge-warning-fg bg-badge-warning-bg px-3 py-2 rounded-lg">
          The May 15 deadline has passed. You can fill in your report, but you can submit it only if the Director condones the delay.
        </p>
      )}
      {report.proformaVersion === '2026' && (
        <>
          <Part1Panel report={report} />
          {report.questionnaireB && (
            <p className="text-xs text-text-muted">Pay Level 13 or above: Questionnaire B applies to your report.</p>
          )}
          <ReportItemsPanel reportId={report.id} editable={cycleOpen} />
        </>
      )}
      <ReportWizard report={report} cycleOpen={cycleOpen} />
    </div>
  );
}
