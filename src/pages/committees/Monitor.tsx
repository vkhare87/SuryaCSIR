import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../../contexts/DataContext';
import { Card, Badge } from '../../components/ui/Cards';
import { EmptyState } from '../../components/ui/EmptyState';
import { fetchMonitorData, type MonitorData } from '../../lib/committees/constitutionApi';
import { cadenceStatus, median, minutesTurnaroundDays, type CadenceStatus } from '../../lib/committees/monitor';
import { stageIndex } from '../../lib/committees/stage';

const VARIANT: Record<CadenceStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  'in-order': 'success', watch: 'warning', lapsing: 'danger', 'no-cadence': 'neutral',
};
const CLOSED = ['Completed', 'Verified', 'Dropped'];

// ponytail: no quorum-met rate yet; it needs attendance for every meeting. Add when the Director asks for it.
export default function CommitteeMonitor() {
  const { committees, meetings, actionItems, staff } = useData();
  const [data, setData] = useState<MonitorData>({ terms: [], seats: [], signed: [] });
  const [err, setErr] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    fetchMonitorData().then(setData, (e) => setErr(e instanceof Error ? e.message : 'Failed to load'));
  }, []);

  const rows = useMemo(() => committees.filter((c) => c.status === 'Active').map((c) => {
    const held = meetings
      .filter((m) => m.committee_id === c.id && stageIndex(m.stage) >= stageIndex('HELD'))
      .sort((a, b) => b.meeting_date.localeCompare(a.meeting_date));
    const last = held[0]?.meeting_date ?? null;
    const cadence = data.terms.find((t) => t.committee_id === c.id)?.cadence_months ?? null;
    const turnaround = median(held.flatMap((m) => {
      const signedAt = data.signed.filter((s) => s.meeting_id === m.id).map((s) => s.signed_at).sort()[0] ?? null;
      const d = minutesTurnaroundDays(m.meeting_date, signedAt);
      return d === null ? [] : [d];
    }));
    const ids = new Set(meetings.filter((m) => m.committee_id === c.id).map((m) => m.id));
    const open = actionItems.filter((a) => a.meeting_id && ids.has(a.meeting_id) && !CLOSED.includes(a.status)).length;
    return { c, last, cadence, status: cadenceStatus(last, cadence, today), turnaround, open };
  }), [committees, meetings, actionItems, data, today]);

  const load = useMemo(() => {
    const n = new Map<string, number>();
    for (const s of data.seats) if (s.staff_id) n.set(s.staff_id, (n.get(s.staff_id) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)
      .map(([id, count]) => ({ name: staff.find((s) => s.ID === id)?.Name ?? id, count }));
  }, [data.seats, staff]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-[500] text-text font-serif">Committee monitor</h1>
        <p className="text-text-muted text-sm">Is each committee meeting on time, and are minutes signed quickly?</p>
      </div>
      {err && <p className="text-xs text-error-crimson">{err}</p>}
      {rows.length === 0 ? <EmptyState title="No active committees." /> : (
        <Card className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-text-muted text-left border-b border-border">
              <tr><th className="p-3">Committee</th><th className="p-3">Cadence</th><th className="p-3">Last meeting</th>
                <th className="p-3">Minutes signed in (median days)</th><th className="p-3">Open actions</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.c.id} className="border-b border-border last:border-0">
                  <td className="p-3"><Link to={`/committees/${r.c.id}`} className="text-terracotta hover:underline">{r.c.name}</Link></td>
                  <td className="p-3"><Badge variant={VARIANT[r.status]}>{r.status}</Badge>
                    {r.cadence && <span className="ml-2 text-xs text-text-muted">every {r.cadence} mo</span>}</td>
                  <td className="p-3 font-mono tabular-nums">{r.last ?? '—'}</td>
                  <td className="p-3 font-mono tabular-nums">{r.turnaround ?? '—'}</td>
                  <td className="p-3 font-mono tabular-nums">{r.open}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <Card className="p-4 space-y-2">
        <h3 className="text-sm font-medium text-text">Seat load (current seats per person)</h3>
        {load.length === 0 ? <p className="text-xs text-text-muted">No seats.</p> : (
          <ul className="text-xs space-y-1">
            {load.map((p) => <li key={p.name} className="flex justify-between max-w-sm"><span>{p.name}</span><span className="font-mono tabular-nums">{p.count}</span></li>)}
          </ul>
        )}
      </Card>
    </div>
  );
}
