import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Download } from 'lucide-react';
import { useData } from '../../../contexts/DataContext';
import { useHome } from '../../../contexts/HomeContext';
import { deriveUpcomingWeekEvents } from '../../../lib/dashboard/scientistData';
import { fetchMyDay } from '../../../lib/desk/deskApi';
import { toIcs } from '../../../lib/desk/ics';

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function MyDayBlock() {
  const { calendarEvents, holidays } = useData();
  const { todayIso, myDayItems } = useHome();
  const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);

  const upcoming = useMemo(() => {
    if (myDayItems && myDayItems.length > 0) {
      return myDayItems.map((item) => ({
        id: `${item.subjectType}-${item.subjectId}`,
        label: item.title,
        date: item.at,
        link: item.link,
        time: item.startsAt
          ? new Date(item.startsAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
          : null,
      }));
    }
    const [y, m, d] = todayIso.split('-').map(Number);
    const start = new Date(Date.UTC(y, m - 1, d));
    return deriveUpcomingWeekEvents(calendarEvents, holidays, start).map((e) => ({
      id: e.id,
      label: e.label,
      date: e.date,
      link: '/calendar',
      time: null as string | null,
    }));
  }, [myDayItems, calendarEvents, holidays, todayIso]);

  const todayAndTomorrow = useMemo(
    () => upcoming.filter((e) => e.date === todayIso || e.date === tomorrowIso).slice(0, 5),
    [upcoming, todayIso, tomorrowIso],
  );

  const sevenDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => {
      const iso = addDaysIso(todayIso, i);
      const count = upcoming.filter((e) => e.date === iso).length;
      const [yy, mm, dd] = iso.split('-').map(Number);
      const label = new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString('en-IN', { weekday: 'narrow', timeZone: 'UTC' });
      return { iso, label, count };
    }),
    [upcoming, todayIso],
  );

  const [icsErr, setIcsErr] = useState<string | null>(null);
  const downloadIcs = async () => {
    setIcsErr(null);
    try {
      const rows = await fetchMyDay(todayIso, addDaysIso(todayIso, 30));
      const url = URL.createObjectURL(new Blob([toIcs(rows, new Date())], { type: 'text/calendar' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'my-day.ics';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setIcsErr(e instanceof Error ? e.message : 'Could not make the calendar file');
    }
  };

  return (
    <section aria-label="My day" className="rounded-xl border border-border bg-surface p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <CalendarDays size={13} /> My day
        </h2>
        <div className="flex items-center gap-2">
          <button type="button" onClick={downloadIcs} title="Next 30 days as a calendar file"
            className="text-xs text-text-muted hover:text-text hover:underline flex items-center gap-1">
            <Download size={11} /> .ics
          </button>
          <Link to="/calendar" className="text-xs text-text-muted hover:text-text hover:underline">
            See all
          </Link>
        </div>
      </div>
      {icsErr && <p className="text-[11px] text-error-crimson">{icsErr}</p>}

      <div className="grid grid-cols-7 gap-1 text-center">
        {sevenDays.map((d) => (
          <div
            key={d.iso}
            className={`rounded-md py-1 text-[11px] font-mono tabular-nums ${
              d.iso === todayIso ? 'bg-surface-hover font-semibold text-text' : 'text-text-muted'
            }`}
            title={`${d.iso}: ${d.count} item(s)`}
          >
            <div>{d.label}</div>
            <div className="text-[10px]">{d.count > 0 ? d.count : '·'}</div>
          </div>
        ))}
      </div>

      {todayAndTomorrow.length === 0 ? (
        <p className="text-xs text-text-muted">No scheduled events today or tomorrow.</p>
      ) : (
        <ul className="space-y-1.5">
          {todayAndTomorrow.map((ev) => (
            <li key={ev.id} className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-text truncate">{ev.label}</span>
              <span className="font-mono tabular-nums text-[11px] text-text-muted shrink-0">
                {ev.date === todayIso ? 'Today' : 'Tomorrow'}{ev.time ? ` ${ev.time}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
