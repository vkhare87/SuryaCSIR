import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange, FileDown } from 'lucide-react';
import { useData } from '../../../contexts/DataContext';
import { useHome } from '../../../contexts/HomeContext';
import {
  fetchActiveWatch, fetchHqLetters, fetchLookAhead, setSuccessor, type LookAheadRow,
} from '../../../lib/home/leadersApi';
import { downloadLetter } from '../../../lib/pdf/downloadLetter';
import { GroupChips, Pager, usePager } from '../../ui/Pager';

const KIND_LABEL: Record<LookAheadRow['kind'], string> = { PROJECT_CLOSE: 'Project', MEETING: 'Meeting', RETIREMENT: 'Retirement' };
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const FLAG_LABEL: Record<string, string> = { SOLE_EXPERT: 'sole expert', NO_SUCCESSOR: 'no successor' };

/** Next 12 months (DH9) and the hand-over pack built from it (DH8). */
export function LookAheadBlock() {
  const { staff } = useData();
  const { todayIso, decisions } = useHome();
  const [rows, setRows] = useState<LookAheadRow[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [month, setMonth] = useState('');

  const load = () => fetchLookAhead(12).then(setRows, () => setRows([]));
  useEffect(() => { void load(); }, []);

  const byMonth = useMemo(() => {
    const m = new Map<string, LookAheadRow[]>();
    for (const r of rows) m.set(r.on_date.slice(0, 7), [...(m.get(r.on_date.slice(0, 7)) ?? []), r]);
    return [...m.entries()];
  }, [rows]);
  const [shownMonth, monthRows] = byMonth.find(([m]) => m === month) ?? byMonth[0] ?? ['', []];
  const { rows: items, pager } = usePager(monthRows, 6, shownMonth);

  const saveSuccessor = async (r: LookAheadRow) => {
    setMsg('');
    try { await setSuccessor(r.ref, pick[r.ref], ''); await load(); setMsg('Successor noted.'); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Could not save'); }
  };

  const handover = async () => {
    setMsg('');
    try {
      const [hq, watch] = await Promise.all([fetchHqLetters(), fetchActiveWatch()]);
      const list = (title: string, items: string[]) => `## ${title}\n\n${items.length ? items.map((i) => `- ${i}`).join('\n') : '- None'}\n`;
      const body = [
        list('Waiting on the Director', decisions.map((d) => `${d.title} (${d.days_waiting} days)`)),
        list('Open letters from CSIR HQ', hq.map((l) => `${l.subject} — ${l.from_or_to}${l.due_on ? `, due ${l.due_on}` : ''}`)),
        list('Watch list', watch.map((w) => `${w.title} (${w.tag.toLowerCase()})`)),
        list('Next 12 months', rows.map((r) => `${r.on_date} · ${KIND_LABEL[r.kind]}: ${r.title}${r.flags.length ? ` [${r.flags.map((f) => FLAG_LABEL[f] ?? f).join(', ')}]` : ''}`)),
      ].join('\n');
      await downloadLetter({ recordNo: `HANDOVER-${todayIso}`, date: todayIso, title: 'Director hand-over pack', body, verifyCode: null });
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not build the pack'); }
  };

  return (
    <section aria-label="Next 12 months" className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <CalendarRange size={13} /> Next 12 months
        </h2>
        <button type="button" onClick={() => void handover()}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border text-xs text-text">
          <FileDown size={12} /> Hand-over pack
        </button>
      </div>
      {msg && <p className="text-xs text-text-muted">{msg}</p>}
      {byMonth.length === 0 ? (
        <p className="text-xs text-text-muted">No closures, meetings or retirements in the next 12 months.</p>
      ) : (
        <div className="space-y-2">
          <GroupChips label="Month" value={shownMonth} onChange={setMonth}
            chips={byMonth.map(([m, list]) => ({ id: m, label: monthName(m), count: list.length }))} />
          {byMonth.length === 1 && <p className="text-[11px] font-mono text-text-muted">{monthName(shownMonth)}</p>}
          <ul className="space-y-1.5 text-xs">
                {items.map((r) => (
                  <li key={`${r.kind}-${r.ref}`} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-text-muted mr-1.5">{r.on_date.slice(8)}</span>
                      <Link to={r.link} className="text-text hover:underline">{r.title}</Link>
                      {r.flags.map((f) => <span key={f} className="ml-1.5 text-danger">· {FLAG_LABEL[f] ?? f}</span>)}
                    </span>
                    {r.flags.includes('NO_SUCCESSOR') && (
                      <span className="flex items-center gap-1.5">
                        <select value={pick[r.ref] ?? ''} onChange={(e) => setPick({ ...pick, [r.ref]: e.target.value })}
                          aria-label="Successor" className="px-1.5 py-0.5 rounded border border-border bg-surface text-text max-w-40">
                          <option value="">Successor…</option>
                          {staff.filter((s) => s.ID !== r.ref).map((s) => <option key={s.ID} value={s.ID}>{s.Name}</option>)}
                        </select>
                        <button type="button" disabled={!pick[r.ref]} onClick={() => void saveSuccessor(r)}
                          className="px-2 py-0.5 rounded border border-border text-text disabled:opacity-50">Save</button>
                      </span>
                    )}
                  </li>
                ))}
          </ul>
          <Pager pager={pager} label="next 12 months" />
        </div>
      )}
    </section>
  );
}
