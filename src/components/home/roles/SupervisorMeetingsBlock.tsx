import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { CheckCircle2, MessagesSquare } from 'lucide-react';
import { useHome } from '../../../contexts/HomeContext';
import {
  daysBetween, fetchSupervisorMeetings, gapTone, logSupervisorMeeting, type SupervisorMeetingRow,
} from '../../../lib/home/roleHomesApi';

export function SupervisorMeetingsBlock({ linked }: { linked: boolean }) {
  const { todayIso } = useHome();
  const [rows, setRows] = useState<SupervisorMeetingRow[]>([]);
  const [notes, setNotes] = useState('');
  const [goal, setGoal] = useState('');
  const [metOn, setMetOn] = useState(todayIso);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => fetchSupervisorMeetings().then(setRows, () => setRows([]));
  useEffect(() => { if (linked) void load(); }, [linked]);

  const gap = useMemo(() => (rows[0] ? daysBetween(rows[0].met_on, todayIso) : null), [rows, todayIso]);

  const submit = async () => {
    setBusy(true); setError('');
    try {
      await logSupervisorMeeting(metOn, notes, goal);
      setNotes(''); setGoal('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the meeting');
    } finally { setBusy(false); }
  };

  return (
    <section aria-label="Supervisor meetings" className="rounded-xl border border-border bg-surface p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <MessagesSquare size={13} /> Supervisor meetings
        </h2>
        {linked && (
          <span className={clsx('text-xs font-mono tabular-nums', gapTone(gap))}>
            {gap === null ? 'No meeting logged' : `${gap} day${gap === 1 ? '' : 's'} since last`}
          </span>
        )}
      </div>
      {!linked ? (
        <p className="text-xs text-text-muted">Your PhD record is not linked to your login yet. Ask HR to link it.</p>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-2">
            <input type="date" value={metOn} max={todayIso} onChange={(e) => setMetOn(e.target.value)}
              aria-label="Meeting date" className="px-2 py-1.5 rounded-lg border border-border bg-surface text-xs text-text" />
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What did you discuss?"
              aria-label="Meeting notes" className="px-2 py-1.5 rounded-lg border border-border bg-surface text-xs text-text" />
            <input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Next goal (optional)"
              aria-label="Next goal" className="sm:col-span-2 px-2 py-1.5 rounded-lg border border-border bg-surface text-xs text-text" />
          </div>
          <div className="flex items-center gap-3">
            <button type="button" disabled={busy || !notes.trim()} onClick={() => void submit()}
              className="px-3 py-1.5 rounded-lg bg-terracotta hover:bg-terracotta-hover text-ivory text-xs font-semibold disabled:opacity-50">
              Log meeting
            </button>
            {error && <p className="text-xs text-danger">{error}</p>}
          </div>
          <ul className="divide-y divide-border">
            {rows.slice(0, 5).map((m) => (
              <li key={m.id} className="py-1.5 text-xs flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="font-mono text-text-muted mr-2">{m.met_on}</span>
                  <span className="text-text">{m.notes}</span>
                  {m.next_goal && <span className="text-text-muted"> · next: {m.next_goal}</span>}
                </span>
                <span className={clsx('shrink-0 inline-flex items-center gap-1', m.confirmed_at ? 'text-archive-green' : 'text-text-muted')}>
                  <CheckCircle2 size={12} /> {m.confirmed_at ? 'Confirmed' : 'Waiting'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
