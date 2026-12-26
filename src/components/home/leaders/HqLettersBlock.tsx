import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Landmark } from 'lucide-react';
import { useData } from '../../../contexts/DataContext';
import { useHome } from '../../../contexts/HomeContext';
import { fetchHqLetters, type HqLetter } from '../../../lib/home/leadersApi';
import { addDaysIso, daysBetween } from '../../../lib/home/roleHomesApi';
import { priorityPin } from '../../../lib/home/stage3Api';
import { Pager, usePager } from '../../ui/Pager';

/** Open letters from CSIR HQ with days left; the Director passes one to a division head as a priority. */
export function HqLettersBlock() {
  const { divisions, staff } = useData();
  const { todayIso } = useHome();
  const [rows, setRows] = useState<HqLetter[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');

  useEffect(() => { fetchHqLetters().then(setRows, () => setRows([])); }, []);

  const heads = useMemo(() => divisions
    .map((d) => ({ div: d.divCode, user: staff.find((s) => s.ID === d.divHoDID)?.user_id ?? null }))
    .filter((h): h is { div: string; user: string } => Boolean(h.user)), [divisions, staff]);

  const assign = async (l: HqLetter) => {
    setMsg('');
    try {
      await priorityPin({
        assigneeUserId: pick[l.id], title: `HQ: ${l.subject}`,
        reason: `Letter from ${l.from_or_to}${l.diary_no ? ` (${l.diary_no})` : ''} needs your division's reply.`,
        wantedBy: l.due_on ?? addDaysIso(todayIso, 7), link: '/desk?tab=dak', subjectType: 'dak', subjectId: l.id,
      });
      setMsg('Passed to the division head as a priority.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not assign'); }
  };

  const { rows: page, pager } = usePager(rows, 5);

  return (
    <section aria-label="From CSIR HQ" className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <Landmark size={13} /> Do first · from CSIR HQ
      </h2>
      {msg && <p className="text-xs text-text-muted">{msg}</p>}
      {rows.length === 0 ? (
        <p className="text-xs text-text-muted">No open letters from CSIR HQ.</p>
      ) : (
        <ul className="divide-y divide-border">
          {page.map((l) => {
            const left = l.due_on ? daysBetween(todayIso, l.due_on) : null;
            return (
              <li key={l.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate text-text">
                  {l.subject} <span className="text-text-muted">· {l.from_or_to}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className={clsx('font-mono', left === null ? 'text-text-muted' : left < 0 ? 'text-danger' : left <= 7 ? 'text-turmeric' : 'text-text-muted')}>
                    {left === null ? 'no due date' : left < 0 ? `${-left}d late` : `${left}d left`}
                  </span>
                  <select value={pick[l.id] ?? ''} onChange={(e) => setPick({ ...pick, [l.id]: e.target.value })}
                    aria-label="Division head" className="px-1.5 py-0.5 rounded border border-border bg-surface text-text">
                    <option value="">Division…</option>
                    {heads.map((h) => <option key={h.div} value={h.user}>{h.div}</option>)}
                  </select>
                  <button type="button" disabled={!pick[l.id]} onClick={() => void assign(l)}
                    className="px-2 py-0.5 rounded border border-border text-text disabled:opacity-50">Assign</button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <Pager pager={pager} label="letters from CSIR HQ" />
    </section>
  );
}
