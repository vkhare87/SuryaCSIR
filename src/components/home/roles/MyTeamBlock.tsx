import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Users } from 'lucide-react';
import { useHome } from '../../../contexts/HomeContext';
import {
  addDaysIso, answerExtension, confirmSupervisorMeeting, countActiveEngagements, daysBetween, fetchEndingEngagements, fetchExtensionAnswers,
  fetchSupervisorMeetings, gapTone, type EndingEngagement, type ExtensionAnswerRow, type SupervisorMeetingRow,
} from '../../../lib/home/roleHomesApi';
import type { PhDStudent } from '../../../types';

interface Props { students: PhDStudent[]; projectIds: string[] }

export function MyTeamBlock({ students, projectIds }: Props) {
  const { todayIso } = useHome();
  const [meetings, setMeetings] = useState<SupervisorMeetingRow[]>([]);
  const [ending, setEnding] = useState<EndingEngagement[]>([]);
  const [answers, setAnswers] = useState<ExtensionAnswerRow[]>([]);
  const [projectStaffCount, setProjectStaffCount] = useState(0);
  const [error, setError] = useState('');

  const idsKey = projectIds.join(',');
  const load = async () => {
    const ids = idsKey ? idsKey.split(',') : [];
    const [m, e, n] = await Promise.all([
      students.length ? fetchSupervisorMeetings() : Promise.resolve([]),
      fetchEndingEngagements(ids, addDaysIso(todayIso, 90), todayIso),
      countActiveEngagements(ids, todayIso),
    ]);
    setMeetings(m); setEnding(e); setProjectStaffCount(n);
    setAnswers(await fetchExtensionAnswers(e.map((x) => x.id)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the inputs change
  useEffect(() => { load().catch(() => undefined); }, [students.length, idsKey, todayIso]);

  const lastByEnrollment = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of meetings) if (r.enrollment_no && !m.has(r.enrollment_no)) m.set(r.enrollment_no, r.met_on);
    return m;
  }, [meetings]);
  const toConfirm = useMemo(() => meetings.filter((m) => !m.confirmed_at), [meetings]);
  const answered = useMemo(() => new Set(answers.map((a) => `${a.engagement_id}:${a.for_to_on}`)), [answers]);
  const nameOf = useMemo(() => new Map(students.map((s) => [s.EnrollmentNo, s.StudentName])), [students]);

  const act = async (fn: () => Promise<void>) => {
    setError('');
    try { await fn(); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
  };

  return (
    <section aria-label="My team" className="rounded-xl border border-border bg-surface p-4 space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <Users size={13} /> My team
      </h2>
      <p className="text-xs text-text font-mono tabular-nums">
        {students.length} PhD scholar{students.length === 1 ? '' : 's'} · {projectStaffCount} project staff
      </p>
      {error && <p className="text-xs text-danger">{error}</p>}

      {students.length > 0 && (
        <ul className="divide-y divide-border">
          {students.map((s) => {
            const last = lastByEnrollment.get(s.EnrollmentNo) ?? null;
            const gap = last ? daysBetween(last, todayIso) : null;
            return (
              <li key={s.EnrollmentNo} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-text truncate">{s.StudentName}</span>
                <span className={clsx('font-mono tabular-nums shrink-0', gapTone(gap))}>
                  {gap === null ? 'no meeting' : `${gap}d since meeting`}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {toConfirm.map((m) => (
        <div key={m.id} className="flex items-center justify-between gap-2 text-xs border-t border-border pt-2">
          <span className="min-w-0 truncate text-text">
            <span className="font-mono text-text-muted mr-1.5">{m.met_on}</span>
            {(m.enrollment_no && nameOf.get(m.enrollment_no)) || 'Student'}: {m.notes}
          </span>
          <button type="button" onClick={() => void act(() => confirmSupervisorMeeting(m.id))}
            className="px-2 py-0.5 rounded border border-border text-archive-green shrink-0">Confirm</button>
        </div>
      ))}

      {ending.filter((e) => !answered.has(`${e.id}:${e.to_on}`)).map((e) => (
        <div key={e.id} className="flex items-center justify-between gap-2 text-xs border-t border-border pt-2">
          <span className="min-w-0 truncate text-text">
            {e.person?.name ?? 'Project staff'} ends <span className="font-mono">{e.to_on}</span>
            <span className="text-text-muted"> · {daysBetween(todayIso, e.to_on)}d</span>
          </span>
          <span className="flex gap-1.5 shrink-0">
            <button type="button" onClick={() => void act(() => answerExtension(e.id, 'EXTEND', ''))}
              className="px-2 py-0.5 rounded border border-border text-archive-green">Extend</button>
            <button type="button" onClick={() => void act(() => answerExtension(e.id, 'END', ''))}
              className="px-2 py-0.5 rounded border border-border text-danger">End</button>
          </span>
        </div>
      ))}
    </section>
  );
}
