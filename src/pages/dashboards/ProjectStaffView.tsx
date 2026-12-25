import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Briefcase, Clock, FileText } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useHome } from '../../contexts/HomeContext';
import { useToast } from '../../contexts/ToastContext';
import { supabase } from '../../utils/supabaseClient';
import { Badge, Card } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { DoFirstStrip } from '../../components/home/common/DoFirstStrip';
import {
  loadWorkReports, saveWorkReport, submitWorkReport,
  type ProjectStaffWorkReport,
} from '../../lib/people/api';
import { friendlyError } from '../../lib/errors';

interface EngagementSummary {
  engagement_id: string;
  person_name: string;
  project_no: string;
  position_code: string;
  from_on: string;
  to_on: string;
  days_left: number;
  emoluments: number | null;
  tenure_days_used: number;
  tenure_cap_days: number;
}

export function ProjectStaffView() {
  const { user } = useAuth();
  const { greeting, doNext, registerClaimedKeys } = useHome();
  const { push } = useToast();
  const [engagement, setEngagement] = useState<EngagementSummary | null>(null);
  const [workReports, setWorkReports] = useState<ProjectStaffWorkReport[]>([]);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportDraft, setReportDraft] = useState({
    periodLabel: '',
    periodFrom: '',
    periodTo: '',
    summary: '',
    deliverables: '',
    blockers: '',
  });

  const refreshReports = useCallback((engagementId: string) => {
    loadWorkReports(engagementId)
      .then(setWorkReports)
      .catch(() => setWorkReports([]));
  }, []);

  useEffect(() => {
    registerClaimedKeys(doNext ? [doNext.id] : []);
  }, [doNext, registerClaimedKeys]);

  useEffect(() => {
    let cancelled = false;
    if (!supabase || !user?.id) return;
    supabase.rpc('my_engagement').then(({ data, error }) => {
      if (cancelled || error || !Array.isArray(data) || data.length === 0) return;
      const r = data[0] as Record<string, unknown>;
      setEngagement({
        engagement_id: String(r.engagement_id ?? ''),
        person_name: String(r.person_name ?? ''),
        project_no: String(r.project_no ?? ''),
        position_code: String(r.position_code ?? ''),
        from_on: String(r.from_on ?? ''),
        to_on: String(r.to_on ?? ''),
        days_left: Number(r.days_left ?? 0),
        emoluments: r.emoluments != null ? Number(r.emoluments) : null,
        tenure_days_used: Number(r.tenure_days_used ?? 0),
        tenure_cap_days: Number(r.tenure_cap_days ?? 1825),
      });
      if (r.engagement_id) refreshReports(String(r.engagement_id));
    });
    return () => { cancelled = true; };
  }, [user?.id, refreshReports]);

  const handleSaveAndSubmitReport = async (e: FormEvent, submitNow: boolean) => {
    e.preventDefault();
    if (!engagement?.engagement_id) return;
    setReportBusy(true);
    try {
      const id = await saveWorkReport({
        engagementId: engagement.engagement_id,
        periodLabel: reportDraft.periodLabel,
        periodFrom: reportDraft.periodFrom,
        periodTo: reportDraft.periodTo,
        summary: reportDraft.summary,
        deliverables: reportDraft.deliverables,
        blockers: reportDraft.blockers,
      });
      if (submitNow) await submitWorkReport(id);
      push(submitNow ? 'Work report submitted to PI' : 'Work report draft saved', 'success');
      setShowReportForm(false);
      setReportDraft({ periodLabel: '', periodFrom: '', periodTo: '', summary: '', deliverables: '', blockers: '' });
      refreshReports(engagement.engagement_id);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <section aria-label="Project staff greeting" className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-[500] font-serif text-text leading-snug">{greeting}</h1>
        {engagement && (
          <p className="text-xs text-text-muted font-mono tabular-nums">
            {engagement.position_code} · {engagement.project_no} · ends {engagement.to_on}
          </p>
        )}
      </section>

      <DoFirstStrip />

      {doNext && (
        <Card className="p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-text-muted font-semibold">Do this next</p>
            <p className="text-base font-medium text-text truncate">{doNext.label}</p>
            <p className="text-xs text-text-muted truncate">{doNext.detail}</p>
          </div>
          <Link
            to={doNext.link}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-terracotta hover:bg-terracotta-hover text-ivory text-sm font-semibold shrink-0"
          >
            Open <ArrowRight size={15} />
          </Link>
        </Card>
      )}

      {/* Two clocks: current contract + CSIR tenure cap */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <Clock size={13} /> Clock 1 · Current contract
          </h2>
          {engagement ? (
            <>
              <p className="text-2xl font-mono tabular-nums text-text">
                {engagement.days_left} <span className="text-xs font-sans text-text-muted">days left</span>
              </p>
              <p className="text-xs text-text-muted font-mono tabular-nums">
                {engagement.from_on} → {engagement.to_on}
                {engagement.emoluments != null ? ` · ₹${engagement.emoluments.toLocaleString('en-IN')}/mo` : ''}
              </p>
            </>
          ) : (
            <p className="text-xs text-text-muted">No active engagement linked to this login yet.</p>
          )}
        </Card>

        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <Briefcase size={13} /> Clock 2 · CSIR tenure cap
          </h2>
          {engagement ? (
            <>
              <p className="text-2xl font-mono tabular-nums text-text">
                {engagement.tenure_days_used} <span className="text-xs font-sans text-text-muted">/ {engagement.tenure_cap_days} days used</span>
              </p>
              <p className="text-xs text-text-muted font-mono tabular-nums">
                {Math.max(0, engagement.tenure_cap_days - engagement.tenure_days_used)} days remaining under CSIR cap
              </p>
            </>
          ) : (
            <p className="text-xs text-text-muted">Cap calculation activates once your engagement is linked.</p>
          )}
        </Card>
      </div>

      {/* Periodic work reports */}
      {engagement && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
              <FileText size={13} /> Periodic work reports ({workReports.length})
            </h2>
            <Button size="sm" variant="secondary" onClick={() => setShowReportForm(v => !v)}>
              {showReportForm ? 'Close' : 'New work report'}
            </Button>
          </div>
          {showReportForm && (
            <form onSubmit={e => void handleSaveAndSubmitReport(e, true)} className="space-y-2 border-t border-border pt-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input required placeholder="Period (e.g. Q3 2026)" value={reportDraft.periodLabel} onChange={e => setReportDraft({ ...reportDraft, periodLabel: e.target.value })} className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text" />
                <input required type="date" aria-label="Period from" value={reportDraft.periodFrom} onChange={e => setReportDraft({ ...reportDraft, periodFrom: e.target.value })} className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text" />
                <input required type="date" aria-label="Period to" value={reportDraft.periodTo} onChange={e => setReportDraft({ ...reportDraft, periodTo: e.target.value })} className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text" />
              </div>
              <textarea required rows={3} placeholder="Work summary (min 10 chars)" value={reportDraft.summary} onChange={e => setReportDraft({ ...reportDraft, summary: e.target.value })} className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text" />
              <input placeholder="Key deliverables / experiments completed" value={reportDraft.deliverables} onChange={e => setReportDraft({ ...reportDraft, deliverables: e.target.value })} className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text" />
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={reportBusy}>Submit to PI</Button>
                <Button type="button" size="sm" variant="ghost" disabled={reportBusy} onClick={e => void handleSaveAndSubmitReport(e as unknown as FormEvent, false)}>Save draft</Button>
              </div>
            </form>
          )}
          {workReports.length === 0 ? (
            <p className="text-xs text-text-muted">No work reports submitted yet for this engagement.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {workReports.slice(0, 5).map(rep => (
                <li key={rep.id} className="py-2 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-text">{rep.period_label} <span className="font-mono text-xs text-text-muted">({rep.period_from} → {rep.period_to})</span></p>
                    <p className="text-xs text-text-muted line-clamp-2">{rep.summary}</p>
                    {rep.pi_remarks && <p className="text-xs text-terracotta mt-0.5">PI: {rep.pi_remarks}</p>}
                  </div>
                  <Badge variant={rep.status === 'REVIEWED' ? 'success' : rep.status === 'REVISION_REQUESTED' ? 'warning' : 'info'}>
                    {rep.status}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {/* Need something */}
      <Card className="p-4 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Need something?</h2>
        <div className="flex flex-wrap gap-2">
          <Link to="/helpdesk/new?key=leave" className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover">
            Ask leave
          </Link>
          <Link to="/helpdesk/new?key=letter" className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover">
            Experience / pay letter
          </Link>
          <Link to="/me" className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover">
            My profile
          </Link>
        </div>
      </Card>
    </div>
  );
}
