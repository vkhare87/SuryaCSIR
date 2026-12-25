import { useEffect, useState } from 'react';
import { Handshake } from 'lucide-react';
import { isThreadIdle } from '../../../lib/home/stage6';
import {
  THREAD_STAGES, createThread, fetchThreads, logContact, updateThreadStage, type OutsideThread,
} from '../../../lib/home/leadersApi';

const CONTACT_KINDS = ['MEETING', 'CALL', 'EMAIL', 'VISIT_IN', 'VISIT_OUT', 'LETTER'] as const;

export function OutsideThreadsBlock({ divisions, todayIso }: { divisions: string[]; todayIso: string }) {
  const [rows, setRows] = useState<OutsideThread[]>([]);
  const [partner, setPartner] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [kind, setKind] = useState<string>('MEETING');
  const [summary, setSummary] = useState('');
  const [msg, setMsg] = useState('');

  const key = divisions.join(',');
  const load = () => (key ? fetchThreads(key.split(',')) : Promise.resolve([])).then(setRows, () => setRows([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the divisions change
  useEffect(() => { void load(); }, [key]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMsg('');
    try { await fn(); setMsg(done); await load(); } catch (e) { setMsg(e instanceof Error ? e.message : 'Action failed'); }
  };

  if (divisions.length === 0) return null;
  return (
    <section aria-label="Outside threads" className="rounded-xl border border-border bg-surface p-4 space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <Handshake size={13} /> Outside collaboration threads
      </h2>
      {msg && <p className="text-xs text-text-muted">{msg}</p>}
      <ul className="divide-y divide-border">
        {rows.map((t) => (
          <li key={t.id} className="py-1.5 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 truncate text-text">
                {t.partner_name}
                {t.next_step && <span className="text-text-muted"> · next ({t.next_step_by.toLowerCase()}): {t.next_step}</span>}
              </span>
              <span className="flex items-center gap-2 shrink-0">
                <span className={isThreadIdle(t.last_contact_on, todayIso) ? 'font-mono text-danger' : 'font-mono text-text-muted'}>
                  {isThreadIdle(t.last_contact_on, todayIso) ? 'idle 21d+' : t.last_contact_on}
                </span>
                <select value={t.stage} aria-label={`Stage of ${t.partner_name}`}
                  onChange={(e) => void act(() => updateThreadStage(t, e.target.value), 'Stage updated')}
                  className="px-1.5 py-0.5 rounded border border-border bg-surface text-text">
                  {THREAD_STAGES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ').toLowerCase()}</option>)}
                </select>
                <button type="button" onClick={() => setOpenId(openId === t.id ? null : t.id)}
                  className="px-2 py-0.5 rounded border border-border text-text">Log contact</button>
              </span>
            </div>
            {openId === t.id && (
              <div className="flex flex-wrap gap-2">
                <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Contact kind"
                  className="px-2 py-1 rounded border border-border bg-surface text-text">
                  {CONTACT_KINDS.map((k) => <option key={k} value={k}>{k.replace('_', ' ').toLowerCase()}</option>)}
                </select>
                <input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What happened?" aria-label="Summary"
                  className="flex-1 min-w-32 px-2 py-1 rounded border border-border bg-surface text-text" />
                <button type="button" disabled={!summary.trim()}
                  onClick={() => void act(async () => { await logContact(t.id, kind, summary); setSummary(''); setOpenId(null); }, 'Contact logged')}
                  className="px-2 py-0.5 rounded bg-terracotta text-ivory font-semibold disabled:opacity-50">Save</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2 border-t border-border pt-2">
        <input value={partner} onChange={(e) => setPartner(e.target.value)} placeholder="Partner (industry, lab, university)" aria-label="Partner"
          className="flex-1 min-w-40 px-2 py-1 rounded-lg border border-border bg-surface text-xs text-text" />
        <input value={nextStep} onChange={(e) => setNextStep(e.target.value)} placeholder="Next step" aria-label="Next step"
          className="flex-1 min-w-32 px-2 py-1 rounded-lg border border-border bg-surface text-xs text-text" />
        <button type="button" disabled={!partner.trim()}
          onClick={() => void act(async () => { await createThread(partner, 'Industry', divisions[0], nextStep); setPartner(''); setNextStep(''); }, 'Thread opened')}
          className="px-3 py-1 rounded-lg border border-border text-xs text-text disabled:opacity-50">Open thread</button>
      </div>
    </section>
  );
}
