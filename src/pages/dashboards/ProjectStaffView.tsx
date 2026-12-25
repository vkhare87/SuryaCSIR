import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Briefcase, Clock, FileText } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useHome } from '../../contexts/HomeContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { DoFirstStrip } from '../../components/home/common/DoFirstStrip';
import { requestOfficialLetter } from '../../lib/home/stage5Api';
import { downloadLetter } from '../../lib/pdf/downloadLetter';
import { timeOfDayGreeting } from '../../lib/home/greeting';
import {
  fetchExtensionAnswers, fetchMyEngagement, fetchMyLetters, fetchMyProjectLeave, yearsMonths,
  type EngagementSummary, type ExtensionAnswerRow, type MyLeaveRow, type MyLetterRow,
} from '../../lib/home/roleHomesApi';
import {
  loadWorkReports, saveWorkReport, submitWorkReport,
  type ProjectStaffWorkReport,
} from '../../lib/people/api';
import { friendlyError } from '../../lib/errors';

const LETTERS = [
  { kind: 'BONAFIDE', label: 'Bonafide' },
  { kind: 'EXPERIENCE', label: 'Experience' },
  { kind: 'NOC', label: 'NOC' },
] as const;

export function ProjectStaffView() {
  const { user } = useAuth();
  const { ownStaff, greeting, doNext, registerClaimedKeys, todayIso } = useHome();
  const { push } = useToast();
  const [engagement, setEngagement] = useState<EngagementSummary | null>(null);
  const [leave, setLeave] = useState<MyLeaveRow[]>([]);
  const [letters, setLetters] = useState<MyLetterRow[]>([]);
  const [answer, setAnswer] = useState<ExtensionAnswerRow | null>(null);
  const [msg, setMsg] = useState('');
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

  const yearStart = `${todayIso.slice(0, 4)}-01-01`;
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    fetchMyEngagement().then(async (e) => {
      if (cancelled) return;
      setEngagement(e);
      if (e) {
        refreshReports(e.engagement_id);
        const a = await fetchExtensionAnswers([e.engagement_id]);
        if (!cancelled) setAnswer(a.find((x) => x.for_to_on === e.to_on) ?? null);
      }
    }).catch(() => undefined);
    fetchMyProjectLeave(user.id, yearStart).then((r) => { if (!cancelled) setLeave(r); }, () => undefined);
    fetchMyLetters(user.id).then((r) => { if (!cancelled) setLetters(r); }, () => undefined);
    return () => { cancelled = true; };
  }, [user?.id, yearStart, refreshReports]);

  const leaveTaken = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of leave) if (l.status === 'APPROVED') m.set(l.leave_type, (m.get(l.leave_type) ?? 0) + l.days_count);
    return [...m.entries()];
  }, [leave]);
  const pendingLeave = useMemo(() => leave.filter((l) => l.status === 'PENDING').length, [leave]);

  const ask = async (kind: (typeof LETTERS)[number]['kind'], label: string) => {
    setMsg('');
    try {
      await requestOfficialLetter(kind, `${label} certificate`);
      if (user?.id) setLetters(await fetchMyLetters(user.id));
      setMsg(`${label} letter requested. You get a notice when it is issued.`);
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not request the letter'); }
  };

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
        <h1 className="text-xl sm:text-2xl font-[500] font-serif text-text leading-snug">{ownStaff ? greeting : `${timeOfDayGreeting()}.`}</h1>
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
                {yearsMonths(engagement.tenure_cap_days - engagement.tenure_days_used)} left under the CSIR cap
              </p>
            </>
          ) : (
            <p className="text-xs text-text-muted">Cap calculation activates once your engagement is linked.</p>
          )}
        </Card>
      </div>

      {engagement && answer && (
        <Card className="p-4 text-xs text-text">
          {answer.answer === 'EXTEND'
            ? 'Your PI has said your engagement will be extended.'
            : `Your PI has said your engagement ends on ${engagement.to_on}.`}
          {answer.note && <span className="text-text-muted"> {answer.note}</span>}
        </Card>
      )}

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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Leave this year</h2>
          {leaveTaken.length === 0 ? (
            <p className="text-xs text-text-muted">No approved leave this year.</p>
          ) : (
            <ul className="text-xs font-mono tabular-nums text-text space-y-0.5">
              {leaveTaken.map(([type, days]) => <li key={type}>{type}: {days} day{days === 1 ? '' : 's'}</li>)}
            </ul>
          )}
          {pendingLeave > 0 && <p className="text-xs text-text-muted">{pendingLeave} request{pendingLeave === 1 ? '' : 's'} waiting for your PI</p>}
        </Card>

        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <FileText size={13} /> My letters
          </h2>
          <div className="flex flex-wrap gap-2">
            {LETTERS.map((l) => (
              <button key={l.kind} type="button" onClick={() => void ask(l.kind, l.label)}
                className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover">
                Ask {l.label}
              </button>
            ))}
          </div>
          {msg && <p className="text-xs text-text-muted">{msg}</p>}
          <ul className="divide-y divide-border">
            {letters.map((lt) => (
              <li key={lt.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-text">{lt.subject}</span>
                {lt.status === 'ISSUED' ? (
                  <button type="button" onClick={() => void downloadLetter({
                    recordNo: lt.letter_no, date: (lt.issued_at ?? '').slice(0, 10), title: lt.subject,
                    to: lt.recipient_name, body: lt.body_markdown || lt.subject, verifyCode: lt.verification_code,
                  })} className="px-2 py-0.5 rounded border border-border text-text shrink-0">PDF</button>
                ) : (
                  <span className="font-mono text-text-muted shrink-0">{lt.status.toLowerCase()}</span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {/* Need something */}
      <Card className="p-4 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Need something?</h2>
        <div className="flex flex-wrap gap-2">
          <Link to="/helpdesk/new?key=leave" className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover">
            Ask leave
          </Link>
          <Link to="/me" className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover">
            My profile
          </Link>
        </div>
      </Card>
    </div>
  );
}
