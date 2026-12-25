import { useEffect, useState } from 'react';
import { Cpu } from 'lucide-react';
import { uploadDocument } from '../../../lib/documents/registry';
import {
  TECH_STEPS, createTechnology, fetchTechnologies, logTechnologyStep, type Technology,
} from '../../../lib/home/leadersApi';

const label = (k: string) => k.replace(/_/g, ' ').toLowerCase();

export function TechnologiesBlock({ divisions }: { divisions: string[] }) {
  const [rows, setRows] = useState<Technology[]>([]);
  const [title, setTitle] = useState('');
  const [trl, setTrl] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [kind, setKind] = useState<string>('TRL_STEP');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState('');

  const key = divisions.join(',');
  const load = () => (key ? fetchTechnologies(key.split(',')) : Promise.resolve([])).then(setRows, () => setRows([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the divisions change
  useEffect(() => { void load(); }, [key]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMsg('');
    try { await fn(); setMsg(done); await load(); } catch (e) { setMsg(e instanceof Error ? e.message : 'Action failed'); }
  };

  const logStep = (t: Technology) => act(async () => {
    let evidence: string | null = null;
    if (file) {
      const up = await uploadDocument(file, { entityType: 'technology', entityId: t.id, docType: 'evidence', accessTier: 'division', divisionCode: t.division_code });
      if (!up.ok) throw new Error(up.error);
      evidence = up.id;
    }
    await logTechnologyStep(t.id, kind, note, kind === 'TRL_STEP' ? Math.min(9, t.trl + 1) : null, evidence);
    setNote(''); setFile(null); setOpenId(null);
  }, 'Step logged');

  if (divisions.length === 0) return null;
  return (
    <section aria-label="Technologies" className="rounded-xl border border-border bg-surface p-4 space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <Cpu size={13} /> Technologies · TRL
      </h2>
      {msg && <p className="text-xs text-text-muted">{msg}</p>}
      <ul className="divide-y divide-border">
        {rows.map((t) => (
          <li key={t.id} className="py-1.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-text">{t.title}</span>
              <span className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-text-muted">TRL {t.trl} · {t.status.toLowerCase()}</span>
                <button type="button" onClick={() => setOpenId(openId === t.id ? null : t.id)}
                  className="px-2 py-0.5 rounded border border-border text-text">Log step</button>
              </span>
            </div>
            {openId === t.id && (
              <div className="flex flex-wrap gap-2">
                <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Step"
                  className="px-2 py-1 rounded border border-border bg-surface text-text">
                  {TECH_STEPS.map((k) => <option key={k} value={k}>{k === 'TRL_STEP' ? `TRL ${t.trl} → ${Math.min(9, t.trl + 1)}` : label(k)}</option>)}
                </select>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note" aria-label="Note"
                  className="flex-1 min-w-32 px-2 py-1 rounded border border-border bg-surface text-text" />
                <input type="file" aria-label="Evidence" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-text-muted" />
                <button type="button" disabled={kind === 'TRL_STEP' && !file} onClick={() => void logStep(t)}
                  className="px-2 py-0.5 rounded bg-terracotta text-ivory font-semibold disabled:opacity-50">Save</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2 border-t border-border pt-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New technology" aria-label="New technology"
          className="flex-1 min-w-40 px-2 py-1 rounded-lg border border-border bg-surface text-xs text-text" />
        <select value={trl} onChange={(e) => setTrl(Number(e.target.value))} aria-label="Starting TRL"
          className="px-2 py-1 rounded-lg border border-border bg-surface text-xs text-text">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>TRL {n}</option>)}
        </select>
        <button type="button" disabled={!title.trim()}
          onClick={() => void act(async () => { await createTechnology(title, divisions[0], trl); setTitle(''); }, 'Technology added')}
          className="px-3 py-1 rounded-lg border border-border text-xs text-text disabled:opacity-50">Add</button>
      </div>
    </section>
  );
}
