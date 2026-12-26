import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Card } from '../components/ui/Cards';
import { useAuth } from '../contexts/AuthContext';
import { useHome } from '../contexts/HomeContext';
import { listRooms, type RoomRow } from '../lib/committees/roomsApi';
import {
  cancelGeneralMeeting,
  fetchGeneralMeetings,
  fetchRsvps,
  rsvpGeneralMeeting,
  scheduleGeneralMeeting,
  type GeneralMeetingRow,
  type RsvpRow,
} from '../lib/desk/generalMeetingsApi';

const ORGANISERS = new Set(['Director', 'MasterAdmin', 'SystemAdmin', 'HOD', 'DivisionHead']);
const input = 'min-w-0 px-2.5 py-1.5 rounded border border-border bg-background text-xs text-text';

export default function GeneralMeetings() {
  const { user, activeRole } = useAuth();
  const { todayIso } = useHome();
  const [meetings, setMeetings] = useState<GeneralMeetingRow[]>([]);
  const [rsvps, setRsvps] = useState<RsvpRow[]>([]);
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [roomId, setRoomId] = useState('');
  const [venue, setVenue] = useState('');
  const [agenda, setAgenda] = useState('');
  const [divisionOnly, setDivisionOnly] = useState(activeRole === 'HOD' || activeRole === 'DivisionHead');

  const canOrganise = Boolean(activeRole && ORGANISERS.has(activeRole));

  const load = useCallback(async () => {
    try {
      const [m, r] = await Promise.all([fetchGeneralMeetings(), fetchRsvps()]);
      setMeetings(m);
      setRsvps(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load meetings');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (canOrganise) listRooms().then(setRooms, () => setRooms([])); }, [canOrganise]);

  const { upcoming, past } = useMemo(() => ({
    upcoming: meetings.filter((m) => m.meeting_date >= todayIso).reverse(),
    past: meetings.filter((m) => m.meeting_date < todayIso),
  }), [meetings, todayIso]);

  const replies = useMemo(() => {
    const mine = new Map<string, RsvpRow['reply']>();
    const counts = new Map<string, Record<RsvpRow['reply'], number>>();
    for (const r of rsvps) {
      if (r.user_id === user?.id) mine.set(r.meeting_id, r.reply);
      const c = counts.get(r.meeting_id) ?? { YES: 0, NO: 0, MAYBE: 0 };
      c[r.reply] += 1;
      counts.set(r.meeting_id, c);
    }
    return { mine, counts };
  }, [rsvps, user?.id]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const toIso = (time: string) => (date && time ? new Date(`${date}T${time}`).toISOString() : null);

  const row = (m: GeneralMeetingRow) => {
    const c = replies.counts.get(m.id);
    const mine = replies.mine.get(m.id);
    const organiser = m.created_by === user?.id;
    return (
      <li key={m.id} className="py-3 space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-medium text-text">{m.title}</p>
          <span className="font-mono text-[11px] text-text-muted">
            {m.meeting_date}
            {m.starts_at ? ` ${new Date(m.starts_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}` : ''}
            {m.venue ? ` · ${m.venue}` : ''} · {m.status}
          </span>
        </div>
        {m.agenda_summary && <p className="text-xs text-text-muted">{m.agenda_summary}</p>}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {m.status === 'SCHEDULED' && m.meeting_date >= todayIso && (['YES', 'MAYBE', 'NO'] as const).map((r) => (
            <button key={r} type="button" disabled={busy} onClick={() => void run(() => rsvpGeneralMeeting(m.id, r))}
              className={`px-2 py-0.5 rounded border border-border ${mine === r ? 'bg-terracotta text-ivory' : 'text-text hover:bg-surface-hover'}`}>
              {r === 'YES' ? 'Coming' : r === 'NO' ? 'Not coming' : 'Maybe'}
            </button>
          ))}
          {organiser && c && (
            <span className="font-mono text-[11px] text-text-muted">{c.YES} coming · {c.MAYBE} maybe · {c.NO} not coming</span>
          )}
          {organiser && m.status === 'SCHEDULED' && (
            <button type="button" disabled={busy} onClick={() => { if (window.confirm('Cancel this meeting?')) void run(() => cancelGeneralMeeting(m.id)); }}
              className="px-2 py-0.5 rounded border border-border text-error-crimson">Cancel meeting</button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-xl sm:text-2xl font-[500] font-serif text-text flex items-center gap-2"><CalendarDays size={20} /> Meetings</h1>
        <p className="text-xs text-text-muted">Institute and division meetings you are invited to. Reply so the organiser knows who is coming.</p>
      </div>
      {err && <p className="text-xs text-error-crimson">{err}</p>}

      {canOrganise && (
        <Card className="p-4 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Call a meeting</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await scheduleGeneralMeeting({
                  title, date, venue, agenda,
                  audience: divisionOnly && user?.divisionCode ? { scope: 'DIVISIONS', divisions: [user.divisionCode] } : { scope: 'ALL' },
                  startsAt: toIso(start), endsAt: toIso(end), roomId: roomId || null,
                });
                setTitle(''); setDate(''); setStart(''); setEnd(''); setRoomId(''); setVenue(''); setAgenda('');
              });
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2"
          >
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" required className={`${input} sm:col-span-2`} />
            <input type="date" value={date} min={todayIso} onChange={(e) => setDate(e.target.value)} required className={`${input} font-mono`} />
            <div className="flex gap-1">
              <input type="time" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Starts" className={`${input} font-mono flex-1`} />
              <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="Ends" className={`${input} font-mono flex-1`} />
            </div>
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className={input}>
              <option value="">No room booking</option>
              {rooms.filter((r) => r.kind === 'room' && r.active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <input type="text" value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Venue or link (if no room)" className={input} />
            <input type="text" value={agenda} onChange={(e) => setAgenda(e.target.value)} placeholder="Agenda in one line" className={input} />
            <div className="flex items-center gap-2">
              <label className="text-[11px] text-text-muted inline-flex items-center gap-1">
                <input type="checkbox" checked={divisionOnly} onChange={(e) => setDivisionOnly(e.target.checked)} /> My division only
              </label>
              <button type="submit" disabled={busy || (Boolean(roomId) && (!start || !end))} className="px-3 py-1.5 rounded bg-terracotta text-ivory text-xs font-semibold">Send invites</button>
            </div>
          </form>
          {roomId && (!start || !end) && <p className="text-[11px] text-text-muted">A room needs a start and end time. A clash with another booking is refused.</p>}
        </Card>
      )}

      <Card className="p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Upcoming</h2>
        {upcoming.length === 0 ? <p className="text-xs text-text-muted pt-2">No upcoming meetings.</p> : <ul className="divide-y divide-border">{upcoming.map(row)}</ul>}
      </Card>
      {past.length > 0 && (
        <Card className="p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Past</h2>
          <ul className="divide-y divide-border">{past.slice(0, 20).map(row)}</ul>
        </Card>
      )}
    </div>
  );
}
