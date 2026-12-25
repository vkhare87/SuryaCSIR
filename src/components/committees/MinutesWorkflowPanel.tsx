import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileCheck2, ShieldCheck } from 'lucide-react';
import { Card, Badge } from '../ui/Cards';
import {
  addMinutesComment, approveMinutesVersion, circulateMinutes, confirmMinutes, correctMinutes,
  createMinutesDraft, fetchMinutesComments, fetchMinutesVersions, fetchSignatures, issueMinutes,
  resolveMinutesComment, signMinutes, updateMinutesDraft,
  type MinutesCommentRow, type MinutesVersionRow, type SignatureRow,
} from '../../lib/committees/minutesApi';
import { sha256Hex } from '../../lib/committees/noticeHash';
import type { Meeting } from '../../types';

interface MinutesWorkflowPanelProps {
  meeting: Meeting;
  committeeName: string;
  canRun: boolean;
  canApprove: boolean;
  isMember: boolean;
  myUserId: string | null;
  nextMeeting: Meeting | null;
}

const btn = 'px-2.5 py-1 rounded border border-border text-xs text-text hover:bg-surface-hover disabled:opacity-50';
const input = 'px-2 py-1 rounded border border-border bg-background text-xs text-text';
const PUBLISHED = ['SIGNED', 'ISSUED', 'CONFIRMED'];

export function MinutesWorkflowPanel({ meeting, committeeName, canRun, canApprove, isMember, myUserId, nextMeeting }: MinutesWorkflowPanelProps) {
  const [versions, setVersions] = useState<MinutesVersionRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [comments, setComments] = useState<MinutesCommentRow[]>([]);
  const [signatures, setSignatures] = useState<SignatureRow[]>([]);
  const [body, setBody] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const v = versions.find((x) => x.id === selectedId) ?? versions[0] ?? null;

  const load = useCallback(async () => {
    try {
      const list = await fetchMinutesVersions(meeting.id);
      setVersions(list);
      const cur = list.find((x) => x.id === selectedId) ?? list[0];
      if (cur) {
        setBody(cur.body_markdown);
        const [c, s] = await Promise.all([fetchMinutesComments(cur.id), fetchSignatures(cur.id)]);
        setComments(c);
        setSignatures(s);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load minutes');
    }
  }, [meeting.id, selectedId]);

  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try { await fn(); setText(''); await load(); } catch (e) { setErr(e instanceof Error ? e.message : 'Action failed'); } finally { setBusy(false); }
  };

  const downloadPdf = (ver: MinutesVersionRow) => run(async () => {
    const [{ pdf }, { MinutesPdf, verifyUrl }, QR] = await Promise.all([
      import('@react-pdf/renderer'), import('../../lib/committees/minutesPdf'), import('qrcode'),
    ]);
    const qrDataUrl = ver.verification_code ? await QR.toDataURL(verifyUrl(ver.verification_code), { margin: 1 }) : '';
    const url = URL.createObjectURL(await pdf(
      <MinutesPdf committee={committeeName} meeting={meeting} version={ver} signatures={signatures} qrDataUrl={qrDataUrl} />).toBlob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `minutes_${meeting.meeting_no ?? meeting.meeting_date}_v${ver.version_no}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  });

  const canSee = (ver: MinutesVersionRow) => PUBLISHED.includes(ver.status) || isMember || canRun;
  const signedByMe = signatures.some((s) => s.signer_user_id === myUserId);

  return (
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <FileCheck2 size={16} className="text-terracotta" />
        <h3 className="text-sm font-medium text-text">Formal Minutes &amp; Attested Sign-off</h3>
        {v && <Badge variant={PUBLISHED.includes(v.status) ? 'success' : 'info'}>{v.status} v{v.version_no}</Badge>}
        <div className="flex-1" />
        {versions.length > 1 && (
          <select aria-label="Minutes version" value={v?.id ?? ''} onChange={(e) => setSelectedId(e.target.value)} className={input}>
            {versions.map((x) => <option key={x.id} value={x.id}>v{x.version_no} · {x.status}</option>)}
          </select>
        )}
        {canRun && versions.length === 0 && (
          <button type="button" className={btn} disabled={busy} onClick={() => run(() => createMinutesDraft(meeting.id))}>Draft version</button>
        )}
      </div>

      {err && <p className="text-xs text-error-crimson">{err}</p>}
      {!v && <p className="text-xs text-text-muted">No minutes yet.</p>}

      {v && canSee(v) && (
        <>
          {v.corrigendum_reason && <p className="text-xs text-text-muted">Corrigendum: {v.corrigendum_reason}</p>}
          {v.status === 'DRAFT' && canRun ? (
            <>
              <textarea aria-label="Minutes text" value={body} onChange={(e) => setBody(e.target.value)} rows={10}
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-mono text-text" />
              <div className="flex gap-2">
                <button type="button" className={btn} disabled={busy || body === v.body_markdown}
                  onClick={() => run(() => updateMinutesDraft(v.id, body))}>Save draft</button>
                <button type="button" className={btn} disabled={busy || body !== v.body_markdown}
                  onClick={() => run(() => circulateMinutes(v.id))}>Circulate</button>
              </div>
            </>
          ) : (
            <pre className="whitespace-pre-wrap text-xs text-text font-sans">{v.body_markdown}</pre>
          )}

          {(v.status === 'DRAFT' || v.status === 'CIRCULATED') && (
            <div className="space-y-2 border-t border-border pt-2">
              <h4 className="text-xs font-semibold text-text-muted">Comments ({comments.length})</h4>
              {comments.map((c) => (
                <div key={c.id} className="text-xs flex flex-wrap items-center gap-2">
                  <span className="text-text">{c.comment}</span>
                  {c.resolution ? <Badge variant="success">Resolved: {c.resolution}</Badge> : canRun && (
                    <button type="button" className={btn} disabled={busy || !text.trim()}
                      onClick={() => run(() => resolveMinutesComment(c.id, text.trim()))}>Resolve with note</button>
                  )}
                </div>
              ))}
              {(isMember || canRun) && (
                <div className="flex gap-2">
                  <input aria-label="Comment or resolution" value={text} onChange={(e) => setText(e.target.value)}
                    placeholder="Comment, or the resolution note…" className={`${input} flex-1`} />
                  <button type="button" className={btn} disabled={busy || !text.trim()}
                    onClick={() => run(() => addMinutesComment(v.id, text.trim()))}>Comment</button>
                </div>
              )}
              {canApprove && (
                <button type="button" className={`${btn} text-archive-green`} disabled={busy}
                  onClick={() => run(() => approveMinutesVersion(v.id))}>Approve</button>
              )}
            </div>
          )}

          {signatures.length > 0 && (
            <ul className="text-xs text-text-muted space-y-0.5 border-t border-border pt-2" aria-label="Signatures">
              {signatures.map((s) => (
                <li key={s.verification_code}>Signed by {s.signer_name}{s.seat ? ` (${s.seat})` : ''} · {new Date(s.signed_at).toLocaleString('en-IN')}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {v.status === 'APPROVED' && isMember && !signedByMe && (
              <button type="button" disabled={busy}
                onClick={() => run(async () => signMinutes(v.id, await sha256Hex(v.body_markdown || v.id)))}
                className="inline-flex items-center gap-1 px-3 py-1 rounded bg-terracotta text-ivory text-xs font-semibold disabled:opacity-50">
                <ShieldCheck size={13} /> Attest &amp; sign
              </button>
            )}
            {v.status === 'SIGNED' && canRun && (
              <button type="button" className={btn} disabled={busy} onClick={() => run(() => issueMinutes(v.id))}>Issue</button>
            )}
            {v.status === 'ISSUED' && canRun && (
              nextMeeting
                ? <button type="button" className={btn} disabled={busy}
                    onClick={() => run(() => confirmMinutes(v.id, nextMeeting.id))}>
                    Confirm at meeting no. {nextMeeting.meeting_no}
                  </button>
                : <span className="text-xs text-text-muted">Confirm at the next meeting, once it is held.</span>
            )}
            {(v.status === 'ISSUED' || v.status === 'CONFIRMED') && canRun && (
              <>
                <input aria-label="Corrigendum reason" value={text} onChange={(e) => setText(e.target.value)}
                  placeholder="Reason for corrigendum…" className={input} />
                <button type="button" className={btn} disabled={busy || !text.trim()}
                  onClick={() => run(async () => setSelectedId(await correctMinutes(v.id, text.trim())))}>Corrigendum</button>
              </>
            )}
            {PUBLISHED.includes(v.status) && (
              <button type="button" className={btn} disabled={busy} onClick={() => downloadPdf(v)}>Download signed PDF</button>
            )}
          </div>

          {v.verification_code && (
            <p className="text-xs text-text-muted font-mono">
              Verification:{' '}
              <Link to={`/verify/${v.verification_code}`} className="text-terracotta hover:underline">{v.verification_code}</Link>
            </p>
          )}
        </>
      )}
    </Card>
  );
}
