import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import { useToast } from '../contexts/ToastContext';
import { Card, Badge } from '../components/ui/Cards';
import { GroupChips, Pager, usePager } from '../components/ui/Pager';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/Tabs';
import { LeaverList } from '../components/LeaverList';
import { loadOutlook, loadWorkload, type OutlookRow, type WorkloadRow } from '../lib/people/api';
import { friendlyError } from '../lib/errors';

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function WorkforcePlanning() {
  const { push } = useToast();
  const [workload, setWorkload] = useState<WorkloadRow[]>([]);
  const [outlook, setOutlook] = useState<OutlookRow[] | 'failed' | null>(null);
  const [years, setYears] = useState(5);
  const [year, setYear] = useState('');
  const [load, setLoad] = useState('');

  useEffect(() => { loadWorkload().then(setWorkload).catch(e => push(friendlyError(e), 'error')); }, [push]);
  useEffect(() => {
    let live = true;
    loadOutlook(years).then(r => { if (live) setOutlook(r); }).catch(e => { if (live) { setOutlook('failed'); push(friendlyError(e), 'error'); } });
    return () => { live = false; };
  }, [years, push]);

  // --- 1. Outlook by year: retirements (flag the only holder of an area) and vacancies ---
  const byYear = useMemo(() => {
    const m = new Map<number, OutlookRow[]>();
    for (const r of Array.isArray(outlook) ? outlook : []) m.set(r.year, [...(m.get(r.year) ?? []), r]);
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [outlook]);
  const [shownYear, yearRows] = byYear.find(([y]) => String(y) === year) ?? byYear[0] ?? [0, []];
  const outlookPage = usePager(yearRows, 10, `${years}|${shownYear}`);
  const overloaded = useMemo(() => workload.filter(w => w.overload), [workload]);
  const idle = useMemo(() => workload.filter(w => w.active_projects === 0), [workload]);
  const people = usePager(load === 'over' ? overloaded : load === 'idle' ? idle : workload, 10, load);

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-3xl font-[500] text-text uppercase tracking-tight font-serif flex items-center gap-3">
          <Users size={26} className="text-terracotta" /> Workforce Planning
        </h1>
        <p className="text-text-muted mt-1 text-sm">Who retires, which posts are empty, and who carries how much — from the records you may see.</p>
      </div>

      <Tabs defaultValue="leaving" className="space-y-4">
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="leaving">Leaving soon</TabsTrigger>
        <TabsTrigger value="outlook">Retirements and vacancies</TabsTrigger>
        <TabsTrigger value="workload">Workload</TabsTrigger>
      </TabsList>

      <TabsContent value="leaving" keepMounted><LeaverList /></TabsContent>

      <TabsContent value="outlook" keepMounted><Card className="p-0 overflow-hidden">
        <div className="px-5 py-3 border-b border-border flex items-center gap-3">
          <h2 className="text-base font-[500] text-text font-serif flex-1">Retirements and vacancies</h2>
          <select aria-label="Years ahead" value={years} onChange={e => setYears(Number(e.target.value))}
            className="rounded-lg border border-border bg-surface px-2 py-1 text-sm text-text">
            {[3, 5, 10].map(y => <option key={y} value={y}>Next {y} years</option>)}
          </select>
        </div>
        {byYear.length === 0 && <p className="px-5 py-4 text-sm text-text-muted">
          {outlook === null ? 'Loading…' : outlook === 'failed' ? 'This list did not load. Reload the page.' : 'Nothing in this window.'}
        </p>}
        <GroupChips label="Year" className="px-5 py-2.5 border-b border-border" value={String(shownYear)} onChange={setYear}
          chips={byYear.map(([y, rs]) => ({ id: String(y), label: String(y), count: rs.length }))} />
        {byYear.length > 0 && (
          <div className="px-5 py-3">
            {byYear.length === 1 && <p className="text-[10px] uppercase tracking-wider text-text-muted mb-1">{shownYear}</p>}
            <ul className="space-y-2 text-sm">
              {outlookPage.rows.map(r => (
                <li key={r.kind + r.ref} className="flex items-center gap-2 flex-wrap">
                  <Badge variant={r.kind === 'VACANCY' ? 'info' : 'neutral'}>{r.kind === 'VACANCY' ? 'Vacant post' : 'Retires'}</Badge>
                  {r.kind === 'RETIREMENT' ? <Link to={`/staff/${encodeURIComponent(r.ref)}`} className="text-text hover:text-terracotta">{r.label}</Link>
                    : <span className="text-text">{r.ref} · {r.label}</span>}
                  {r.discipline && <span className="text-xs text-text-muted">{r.discipline}</span>}
                  {r.single_holder && <Badge variant="warning">Only holder of this area</Badge>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <Pager pager={outlookPage.pager} label="retirements and vacancies" className="px-5 py-2 border-t border-border" />
      </Card></TabsContent>

      <TabsContent value="workload" keepMounted><Card className="p-0 overflow-hidden">
        <div className="px-5 py-3 border-b border-border">
          <h2 className="text-base font-[500] text-text font-serif">Deployment and workload</h2>
          <p className="text-xs text-text-muted">Overload is more than four running projects. Time split from the latest work plan.</p>
        </div>
        <GroupChips label="Workload" className="px-5 py-2.5 border-b border-border" value={load} onChange={setLoad} chips={[
          { id: '', label: 'Everyone', count: workload.length },
          { id: 'over', label: 'Overload', count: overloaded.length },
          { id: 'idle', label: 'No running project', count: idle.length },
        ]} />
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-xs text-text-muted"><tr>
            <th className="text-left px-5 py-2">Person</th><th className="text-right">Running projects</th><th className="text-right">As PI</th>
            <th className="text-right">Value led</th><th className="text-left px-5">Work plan time split</th>
          </tr></thead>
          <tbody className="divide-y divide-border">
            {people.rows.map(w => (
              <tr key={w.staff_id}>
                <td className="px-5 py-2"><Link to={`/staff/${encodeURIComponent(w.staff_id)}`} className="text-text hover:text-terracotta">{w.name}</Link>
                  <span className="text-xs text-text-muted"> · {w.division ?? '—'}</span></td>
                <td className="text-right font-mono tabular-nums">{w.active_projects}{w.overload && <Badge variant="warning" className="ml-2">Overload</Badge>}</td>
                <td className="text-right font-mono tabular-nums">{w.as_pi}</td>
                <td className="text-right font-mono tabular-nums text-text-muted">{w.sanctioned_value ? inr(w.sanctioned_value) : '—'}</td>
                <td className="px-5 text-xs text-text-muted">
                  {w.awp_time_pct.length ? w.awp_time_pct.filter(a => a.timePct > 0).map(a => `${a.label} ${a.timePct}%`).join(' · ') : 'No work plan'}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <Pager pager={people.pager} label="workload" className="px-5 py-2 border-t border-border" />
      </Card></TabsContent>
      </Tabs>
    </div>
  );
}
