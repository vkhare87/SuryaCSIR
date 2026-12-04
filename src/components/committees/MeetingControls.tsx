import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { useData } from '../../contexts/DataContext';
import { Card, Badge } from '../ui/Cards';
import { MEETING_STAGES, STAGE_LABELS, stageIndex } from '../../lib/committees/stage';
import {
  fetchTranscript, listRsvps, postponeMeeting, saveTranscript, sendRsvp,
  type RsvpReply, type RsvpRow,
} from '../../lib/committees/meetingsApi';
import { noticeHash } from '../../lib/committees/noticeHash';
import type { AgendaItem, Meeting } from '../../types';

interface MeetingControlsProps {
  meeting: Meeting;
  committeeName: string;
  items: AgendaItem[];
  canRun: boolean;
  isMember: boolean;
  myUserId: string | null;
}

const REPLIES: RsvpReply[] = ['YES', 'MAYBE', 'NO'];
const btn = 'px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover disabled:opacity-50';

export function MeetingControls({ meeting, committeeName, items, canRun, isMember, myUserId }: MeetingControlsProps) {
  const { refreshSlice } = useData();
  const [rsvps, setRsvps] = useState<RsvpRow[]>([]);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [newDate, setNewDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRsvps(await listRsvps(meeting.id));
      if (isMember || canRun) {
        const t = await fetchTranscript(meeting.id);
        setTranscript(t);
        setDraft(t ?? '');
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load meeting details');
    }
  }, [meeting.id, isMember, canRun]);

  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try { await fn(); await load(); } catch (e) { setErr(e instanceof Error ? e.message : 'Action failed'); } finally { setBusy(false); }
  };

  const at = stageIndex(meeting.stage);
  const mine = rsvps.find((r) => r.user_id === myUserId)?.reply;
  const count = (r: RsvpReply) => rsvps.filter((x) => x.reply === r).length;
  const startTime = meeting.starts_at ? new Date(meeting.starts_at).toTimeString().slice(0, 5) : '10:00';
  const endTime = meeting.ends_at ? new Date(meeting.ends_at).toTimeString().slice(0, 5) : '12:00';
  const open = at >= 0 && at < stageIndex('HELD');

  const downloadNotice = () => run(async () => {
    const [{ pdf }, { NoticePdf }] = await Promise.all([import('@react-pdf/renderer'), import('../../lib/committees/noticePdf')]);
    const hash = await noticeHash(committeeName, meeting, items);
    const when = meeting.starts_at ? new Date(meeting.starts_at).toLocaleString('en-IN') : meeting.meeting_date;
    const url = URL.createObjectURL(await pdf(
      <NoticePdf committee={committeeName} meetingNo={meeting.meeting_no ?? null} title={meeting.title}
        when={when} venue={meeting.venue} items={items} hash={hash} />).toBlob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `notice_${meeting.meeting_no ?? meeting.meeting_date}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  });

  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {meeting.meeting_no != null && <Badge variant="neutral">Meeting no. {meeting.meeting_no}</Badge>}
        {at < 0 && meeting.stage && <Badge variant="warning">{meeting.stage}</Badge>}
        <div className="flex-1" />
        <button type="button" className={btn} disabled={busy} onClick={downloadNotice}>Download notice</button>
      </div>
      <ol className="flex flex-wrap gap-1" aria-label="Meeting progress">
        {MEETING_STAGES.map((s, i) => (
          <li key={s} aria-current={i === at ? 'step' : undefined}
            className={clsx('px-2 py-0.5 rounded text-[11px] font-mono border',
              i < at && 'border-border bg-surface-hover text-text',
              i === at && 'border-terracotta bg-terracotta text-ivory font-semibold',
              i > at && 'border-border text-text-muted')}>
            {STAGE_LABELS[s]}
          </li>
        ))}
      </ol>

      {err && <p className="text-xs text-error-crimson">{err}</p>}

      {isMember && open && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-text-muted">Will you attend?</span>
          {REPLIES.map((r) => (
            <button key={r} type="button" disabled={busy} onClick={() => run(() => sendRsvp(meeting.id, r))}
              className={clsx(btn, mine === r && 'border-terracotta bg-terracotta text-ivory')}>
              {r === 'YES' ? 'Yes' : r === 'NO' ? 'No' : 'Maybe'}
            </button>
          ))}
        </div>
      )}

      {canRun && (
        <p className="text-xs text-text-muted font-mono tabular-nums">
          Replies: {count('YES')} yes · {count('MAYBE')} maybe · {count('NO')} no
        </p>
      )}

      {canRun && open && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} aria-label="New date"
            className="px-2 py-1 rounded border border-border bg-background text-xs font-mono text-text" />
          <button type="button" className={btn} disabled={busy || !newDate}
            onClick={() => run(async () => {
              await postponeMeeting(meeting.id,
                new Date(`${newDate}T${startTime}`).toISOString(), new Date(`${newDate}T${endTime}`).toISOString());
              await refreshSlice('committees');
              setNewDate('');
            })}>
            Postpone
          </button>
        </div>
      )}

      {(isMember || canRun) && at >= stageIndex('HELD') && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-text-muted">Raw transcript (members only)</h4>
          {canRun ? (
            <>
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={5}
                placeholder="Paste the meeting transcript…"
                className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs text-text" />
              <button type="button" className={btn} disabled={busy || draft === (transcript ?? '')}
                onClick={() => run(() => saveTranscript(meeting.id, draft))}>
                Save transcript
              </button>
            </>
          ) : (
            <p className="text-xs text-text whitespace-pre-wrap">{transcript ?? 'No transcript yet.'}</p>
          )}
        </div>
      )}
    </Card>
  );
}
