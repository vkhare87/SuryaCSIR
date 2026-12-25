import { useCallback, useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';
import { useToast } from '../../contexts/ToastContext';
import { Card, Badge } from '../ui/Cards';
import { Button } from '../ui/Button';
import { reviewWorkReport, type ProjectStaffWorkReport } from '../../lib/people/api';
import { friendlyError } from '../../lib/errors';

interface WorkReportsPanelProps {
  projectId: string;
  canReview: boolean;
}

/**
 * Displays periodic work reports submitted by project staff on this project
 * and lets the PI, Division Head, PME, or Director review or return them.
 */
export function WorkReportsPanel({ projectId, canReview }: WorkReportsPanelProps) {
  const { push } = useToast();
  const [reports, setReports] = useState<ProjectStaffWorkReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!supabase) { setLoading(false); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('project_staff_work_reports')
        .select('*')
        .eq('project_id', projectId)
        .order('period_from', { ascending: false });
      if (error) throw error;
      setReports((data ?? []) as ProjectStaffWorkReport[]);
    } catch {
      setReports([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const handleDecision = async (id: string, decision: 'REVIEWED' | 'REVISION_REQUESTED') => {
    setBusyId(id);
    try {
      await reviewWorkReport(id, decision, remarks[id] ?? '');
      push(decision === 'REVIEWED' ? 'Work report approved' : 'Returned for revision', 'success');
      await reload();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <FileText size={13} aria-hidden="true" /> Project Staff Work Reports ({reports.length})
        </h3>
      </div>

      {loading ? (
        <p className="text-xs text-text-muted">Loading work reports…</p>
      ) : reports.length === 0 ? (
        <p className="text-xs text-text-muted">No project staff work reports recorded for this project yet.</p>
      ) : (
        <ul className="divide-y divide-border space-y-3">
          {reports.map((rep) => (
            <li key={rep.id} className="pt-3 first:pt-0 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">
                    {rep.period_label}{' '}
                    <span className="font-mono text-xs text-text-muted">
                      ({rep.period_from} → {rep.period_to})
                    </span>
                  </p>
                  <p className="text-xs text-text mt-1">{rep.summary}</p>
                  {rep.deliverables && (
                    <p className="text-xs text-text-muted mt-0.5">Deliverables: {rep.deliverables}</p>
                  )}
                  {rep.pi_remarks && (
                    <p className="text-xs text-terracotta mt-0.5">Remarks: {rep.pi_remarks}</p>
                  )}
                </div>
                <Badge
                  variant={
                    rep.status === 'REVIEWED'
                      ? 'success'
                      : rep.status === 'REVISION_REQUESTED'
                        ? 'warning'
                        : 'info'
                  }
                >
                  {rep.status}
                </Badge>
              </div>
              {canReview && rep.status === 'SUBMITTED' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Optional PI remarks"
                    value={remarks[rep.id] ?? ''}
                    onChange={(e) => setRemarks((r) => ({ ...r, [rep.id]: e.target.value }))}
                    className="flex-1 min-w-[180px] rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-text"
                  />
                  <Button
                    size="sm"
                    disabled={busyId === rep.id}
                    onClick={() => void handleDecision(rep.id, 'REVIEWED')}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyId === rep.id}
                    onClick={() => void handleDecision(rep.id, 'REVISION_REQUESTED')}
                  >
                    Request Revision
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
