import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Link } from 'react-router-dom';
import { Newspaper } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { useHome } from '../../../contexts/HomeContext';
import { fetchBriefing, type BriefingRow } from '../../../lib/home/leadersApi';
import { addDaysIso } from '../../../lib/home/roleHomesApi';
import { Pager, usePager } from '../../ui/Pager';

type Range = 'last' | '7' | '14';

/** What changed since the Director last looked (or in the last 7 / 14 days). */
export function BriefingBlock() {
  const { user } = useAuth();
  const { todayIso } = useHome();
  const key = `surya.briefing.lastSeen.${user?.id ?? 'anon'}`;
  // ponytail: "last looked" is a UI bookmark in localStorage, not an access decision.
  const [lastSeen] = useState(() => {
    try { return window.localStorage.getItem(key); } catch { return null; }
  });
  const [range, setRange] = useState<Range>('last');
  const [rows, setRows] = useState<BriefingRow[]>([]);

  const since = range === 'last' ? (lastSeen ?? addDaysIso(todayIso, -7)) : addDaysIso(todayIso, -Number(range));
  useEffect(() => {
    fetchBriefing(since).then(setRows, () => setRows([]));
  }, [since]);
  useEffect(() => {
    try { window.localStorage.setItem(key, todayIso); } catch { /* ignore */ }
  }, [key, todayIso]);

  const { rows: page, pager } = usePager(rows, 6, range);

  return (
    <section aria-label="Briefing" className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <Newspaper size={13} /> Briefing
        </h2>
        <div className="flex gap-1 text-xs">
          {([['last', 'Since I last looked'], ['7', '7 days'], ['14', '14 days']] as const).map(([r, l]) => (
            <button key={r} type="button" onClick={() => setRange(r)}
              className={clsx('px-2 py-0.5 rounded border border-border', range === r ? 'bg-surface-hover text-text' : 'text-text-muted')}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-text-muted">Nothing new since {since}.</p>
      ) : (
        <ul className="space-y-1.5 text-xs">
          {page.map((r, i) => (
            <li key={`${r.kind}-${i}`} className="flex items-baseline justify-between gap-2">
              <Link to={r.link} className="text-text hover:underline truncate">{r.title}</Link>
              <span className="font-mono text-[11px] text-text-muted shrink-0">{r.at.slice(0, 10)}</span>
            </li>
          ))}
        </ul>
      )}
      <Pager pager={pager} label="briefing" />
    </section>
  );
}
