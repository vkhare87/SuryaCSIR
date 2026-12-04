import { useMemo, useState } from 'react';
import { Card } from '../ui/Cards';
import { StaffPicker } from '../ui/StaffPicker';
import {
  fetchDakTrail,
  forwardDakLetter,
  logDakLetter,
  type DakEventRow,
  type DakLetterRow,
} from '../../lib/home/stage5Api';

const input = 'px-2 py-1 rounded border border-border bg-background text-xs text-text';

interface Props {
  dak: DakLetterRow[];
  canLog: boolean;
  userId: string | undefined;
  divisionCode: string | null;
  run: (fn: () => Promise<void>) => Promise<void>;
  busy: boolean;
}

export function DakPanel({ dak, canLog, userId, divisionCode, run, busy }: Props) {
  const [hqOnly, setHqOnly] = useState(false);
  const [dakNo, setDakNo] = useState('');
  const [dir, setDir] = useState<'INWARD' | 'OUTWARD'>('INWARD');
  const [party, setParty] = useState('');
  const [subj, setSubj] = useState('');
  const [hq, setHq] = useState(false);
  const [dueOn, setDueOn] = useState('');
  const [replyTo, setReplyTo] = useState<DakLetterRow | null>(null);
  const [forwardId, setForwardId] = useState<string | null>(null);
  const [fwdNote, setFwdNote] = useState('');
  const [trail, setTrail] = useState<{ id: string; rows: DakEventRow[] } | null>(null);

  const shown = useMemo(() => (hqOnly ? dak.filter((d) => d.is_hq) : dak), [dak, hqOnly]);
  const holds = (d: DakLetterRow) => d.assigned_to === userId || d.created_by === userId;

  const toggleTrail = async (id: string) => {
    if (trail?.id === id) return setTrail(null);
    setTrail({ id, rows: await fetchDakTrail(id) });
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Dak Register &amp; HQ Desk</h2>
        <label className="inline-flex items-center gap-1.5 text-xs text-text-muted">
          <input type="checkbox" checked={hqOnly} onChange={(e) => setHqOnly(e.target.checked)} />
          CSIR HQ only
        </label>
      </div>
      {(canLog || replyTo) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await logDakLetter({
                dakNo, direction: replyTo ? 'OUTWARD' : dir, fromOrTo: party, subject: subj, isHq: hq,
                divisionCode, dueOn: dueOn || null, replyTo: replyTo?.id ?? null,
              });
              setDakNo(''); setParty(''); setSubj(''); setDueOn(''); setReplyTo(null);
            });
          }}
          className="space-y-2 print:hidden"
        >
          {replyTo && (
            <p className="text-[11px] text-text-muted">
              Reply to {replyTo.diary_no}: {replyTo.subject}{' '}
              <button type="button" onClick={() => setReplyTo(null)} className="underline">cancel</button>
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
            <input type="text" value={dakNo} onChange={(e) => setDakNo(e.target.value)} placeholder="Their ref. (optional)" className={`${input} font-mono`} />
            <select value={replyTo ? 'OUTWARD' : dir} disabled={Boolean(replyTo)} onChange={(e) => setDir(e.target.value as 'INWARD' | 'OUTWARD')} className={input}>
              <option value="INWARD">Inward</option>
              <option value="OUTWARD">Outward</option>
            </select>
            <input type="text" value={party} onChange={(e) => setParty(e.target.value)} placeholder="From / To" required className={input} />
            <input type="text" value={subj} onChange={(e) => setSubj(e.target.value)} placeholder="Subject" required className={input} />
            <input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} title="Reply due by" className={`${input} font-mono`} />
            <div className="flex items-center gap-2">
              <label className="text-[11px] text-text-muted inline-flex items-center gap-1">
                <input type="checkbox" checked={hq} onChange={(e) => setHq(e.target.checked)} /> HQ
              </label>
              <button type="submit" disabled={busy} className="px-3 py-1 rounded bg-terracotta text-ivory text-xs font-semibold">Log</button>
            </div>
          </div>
        </form>
      )}
      {shown.length === 0 ? <p className="text-xs text-text-muted">No letters in the register.</p> : (
        <ul className="divide-y divide-border text-xs">
          {shown.map((d) => (
            <li key={d.id} className="py-2 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-mono text-text-muted mr-2">{d.diary_no ?? d.dak_no}</span>
                  {d.direction} · {d.from_or_to} — {d.subject}
                </span>
                <span className="font-mono text-text-muted">
                  {d.due_on ? `due ${d.due_on} · ` : ''}{d.is_hq ? 'HQ · ' : ''}{d.status}
                </span>
              </div>
              <div className="flex gap-3 text-[11px] text-text-muted print:hidden">
                <button type="button" onClick={() => void toggleTrail(d.id)} className="hover:text-text hover:underline">Trail</button>
                {d.status !== 'CLOSED' && holds(d) && (
                  <button type="button" onClick={() => setForwardId(forwardId === d.id ? null : d.id)} className="hover:text-text hover:underline">Forward</button>
                )}
                {d.status !== 'CLOSED' && d.direction === 'INWARD' && holds(d) && (
                  <button type="button" onClick={() => { setReplyTo(d); setParty(d.from_or_to); setSubj(`Re: ${d.subject}`); }} className="hover:text-text hover:underline">Reply</button>
                )}
              </div>
              {forwardId === d.id && (
                <div className="space-y-1.5">
                  <input type="text" value={fwdNote} onChange={(e) => setFwdNote(e.target.value)} placeholder="Note for the next person" className={`${input} w-full`} />
                  <StaffPicker
                    placeholder="Forward to…"
                    filter={(s) => Boolean(s.user_id)}
                    onSelect={(s) => void run(async () => {
                      await forwardDakLetter(d.id, s.user_id ?? '', fwdNote);
                      setForwardId(null); setFwdNote('');
                    })}
                  />
                </div>
              )}
              {trail?.id === d.id && (
                <ol className="pl-3 border-l border-border space-y-0.5 text-[11px] text-text-muted">
                  {trail.rows.map((ev) => (
                    <li key={ev.id} className="font-mono">{ev.at.slice(0, 16).replace('T', ' ')} · {ev.action}{ev.note ? ` · ${ev.note}` : ''}</li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
