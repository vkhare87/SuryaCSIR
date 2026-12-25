import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useData } from '../../contexts/DataContext';
import { useCommitteePeople } from '../../hooks/useCommitteePeople';
import { useAuth } from '../../contexts/AuthContext';
import { Card, Badge } from '../../components/ui/Cards';
import { EmptyState } from '../../components/ui/EmptyState';

const CLOSED = ['Completed', 'Verified', 'Dropped'];

export default function CommitteeTasks() {
  const { actionItems, meetings, committees } = useData();
  const staff = useCommitteePeople();
  const { user } = useAuth();
  const [filter, setFilter] = useState<'all' | 'mine' | 'overdue'>('all');
  const today = new Date().toISOString().slice(0, 10);

  const myStaffId = useMemo(() => staff.find((s) => s.user_id === user?.id)?.ID ?? null, [staff, user?.id]);

  const rows = useMemo(() => actionItems
    .filter((a) => !CLOSED.includes(a.status))
    .filter((a) => filter !== 'mine' || (myStaffId !== null && a.assigned_staff_id === myStaffId))
    .filter((a) => filter !== 'overdue' || a.deadline < today)
    .map((a) => {
      const m = meetings.find((x) => x.id === a.meeting_id);
      const c = m ? committees.find((x) => x.id === m.committee_id) : undefined;
      return { a, m, c, owner: staff.find((s) => s.ID === a.assigned_staff_id)?.Name ?? a.assigned_to };
    })
    .sort((x, y) => x.a.deadline.localeCompare(y.a.deadline)), [actionItems, meetings, committees, staff, filter, myStaffId, today]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-[500] text-text font-serif">Committee tasks</h1>
        <p className="text-text-muted text-sm">Open actions from every committee you can see.</p>
      </div>
      <div className="flex gap-2" role="group" aria-label="Filter">
        {(['all', 'mine', 'overdue'] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
            className={clsx('px-3 py-1.5 rounded-lg border text-xs font-medium',
              filter === f ? 'border-terracotta bg-terracotta text-ivory' : 'border-border text-text hover:bg-surface-hover')}>
            {f === 'all' ? 'All' : f === 'mine' ? 'Mine' : 'Overdue'}
          </button>
        ))}
      </div>
      {rows.length === 0 ? <EmptyState title="No open actions." /> : (
        <Card className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-text-muted text-left border-b border-border">
              <tr><th className="p-3">Committee</th><th className="p-3">Task</th><th className="p-3">Owner</th><th className="p-3">Due</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody>
              {rows.map(({ a, m, c, owner }) => (
                <tr key={a.id} className="border-b border-border last:border-0">
                  <td className="p-3">{c ? <Link to={`/committees/${c.id}`} className="text-terracotta hover:underline">{c.name}</Link> : '—'}</td>
                  <td className="p-3">{m && c ? <Link to={`/committees/${c.id}/meetings/${m.id}`} className="hover:underline">{a.task}</Link> : a.task}</td>
                  <td className="p-3">{owner}</td>
                  <td className={clsx('p-3 font-mono tabular-nums', a.deadline < today && 'text-error-crimson')}>{a.deadline}</td>
                  <td className="p-3"><Badge variant={a.status === 'InProgress' ? 'info' : 'warning'}>{a.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
