import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { CalendarClock, Wrench } from 'lucide-react';
import { useHome } from '../../../contexts/HomeContext';
import { decideInstrumentBooking } from '../../../lib/home/stage5Api';
import {
  addDaysIso, completeBooking, fetchInstrumentQueue, fetchOpenFaults, recordCalibration, reportFault, resolveFault,
  type CalibrationRow, type OpenFault, type QueueBooking,
} from '../../../lib/home/roleHomesApi';
import type { Equipment } from '../../../types';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata',
});

interface InstrumentQueueBlockProps {
  instruments: Equipment[];
  /** Ids of the pending bookings on screen, so that the page can claim them. */
  onPending?: (ids: string[]) => void;
}

export function InstrumentQueueBlock({ instruments, onPending }: InstrumentQueueBlockProps) {
  const { todayIso, refreshHome } = useHome();
  const [bookings, setBookings] = useState<QueueBooking[]>([]);
  const [calibrations, setCalibrations] = useState<CalibrationRow[]>([]);
  const [faultEq, setFaultEq] = useState('');
  const [faultText, setFaultText] = useState('');
  // Unticked by default: a DOWN fault marks the instrument down and tells everyone with a booking.
  const [faultDown, setFaultDown] = useState(false);
  const [openFaults, setOpenFaults] = useState<OpenFault[]>([]);
  const [calDue, setCalDue] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');

  const ids = useMemo(() => instruments.map((i) => i.UInsID), [instruments]);
  const idsKey = ids.join(',');
  const load = () => Promise.all([
    fetchInstrumentQueue(idsKey ? idsKey.split(',') : [])
      .then((r) => { setBookings(r.bookings); setCalibrations(r.calibrations); }, () => undefined),
    fetchOpenFaults(idsKey ? idsKey.split(',') : []).then(setOpenFaults, () => undefined),
  ]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the instrument list changes
  useEffect(() => { void load(); }, [idsKey]);

  useEffect(() => {
    onPending?.(bookings.filter((b) => b.status === 'PENDING').map((b) => b.id));
  }, [bookings, onPending]);

  const nextDue = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of calibrations) if (!m.has(c.equipment_id)) m.set(c.equipment_id, c.due_on);
    return m;
  }, [calibrations]);
  const soon = addDaysIso(todayIso, 30);

  const act = async (fn: () => Promise<void>, done: string) => {
    setMsg('');
    try { await fn(); setMsg(done); await Promise.all([load(), refreshHome()]); } catch (e) { setMsg(e instanceof Error ? e.message : 'Action failed'); }
  };

  if (instruments.length === 0) return null;
  return (
    <section aria-label="Today's queue" className="rounded-xl border border-border bg-surface p-4 space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <CalendarClock size={13} /> Queue · next 7 days
      </h2>
      {msg && <p className="text-xs text-text-muted">{msg}</p>}
      {bookings.length === 0 ? (
        <p className="text-xs text-text-muted">No bookings on your instruments this week.</p>
      ) : (
        <ul className="divide-y divide-border">
          {bookings.map((b) => (
            <li key={b.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate text-text">
                <span className="font-mono text-text-muted mr-1.5">{b.equipment_id}</span>
                {when(b.starts_at)} · {b.purpose}
              </span>
              <span className="flex gap-1.5 shrink-0">
                {b.status === 'PENDING' ? (
                  <>
                    <button type="button" onClick={() => void act(() => decideInstrumentBooking(b.id, 'APPROVED'), 'Approved')}
                      className="px-2 py-0.5 rounded border border-border text-archive-green">Approve</button>
                    <button type="button" onClick={() => void act(() => decideInstrumentBooking(b.id, 'REJECTED'), 'Rejected')}
                      className="px-2 py-0.5 rounded border border-border text-danger">Reject</button>
                  </>
                ) : (
                  <button type="button" onClick={() => void act(() => completeBooking(b.id, null), 'Done and logged')}
                    className="px-2 py-0.5 rounded border border-border text-text">Done &amp; log</button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="border-t border-border pt-3 space-y-2">
        <p className="text-xs font-semibold text-text-muted">Calibration</p>
        <ul className="space-y-1.5">
          {instruments.map((i) => {
            const due = nextDue.get(i.UInsID);
            return (
              <li key={i.UInsID} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="truncate text-text"><span className="font-mono text-text-muted mr-1.5">{i.UInsID}</span>{i.Name}</span>
                <span className="flex items-center gap-1.5">
                  <span className={clsx('font-mono', !due ? 'text-text-muted' : due < todayIso ? 'text-danger' : due <= soon ? 'text-turmeric' : 'text-archive-green')}>
                    {due ? `due ${due}` : 'not recorded'}
                  </span>
                  <input type="date" min={addDaysIso(todayIso, 1)} value={calDue[i.UInsID] ?? ''} aria-label={`Next calibration for ${i.UInsID}`}
                    onChange={(e) => setCalDue({ ...calDue, [i.UInsID]: e.target.value })}
                    className="px-1.5 py-0.5 rounded border border-border bg-surface text-text" />
                  <button type="button" disabled={!calDue[i.UInsID]}
                    onClick={() => void act(() => recordCalibration(i.UInsID, calDue[i.UInsID]), 'Calibration recorded')}
                    className="px-2 py-0.5 rounded border border-border text-text disabled:opacity-50">Done today</button>
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="border-t border-border pt-3 space-y-2">
        <p className="text-xs font-semibold text-text-muted flex items-center gap-1.5"><Wrench size={12} /> Faults</p>
        {openFaults.length > 0 && (
          <ul className="space-y-1.5">
            {openFaults.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate text-text">
                  <span className="font-mono text-text-muted mr-1.5">{f.equipment_id}</span>
                  <span className={clsx('font-mono mr-1.5', f.severity === 'DOWN' ? 'text-danger' : 'text-turmeric')}>{f.severity}</span>
                  {f.fault_summary}
                </span>
                <button type="button" onClick={() => void act(() => resolveFault(f.id), 'Marked fixed')}
                  className="px-2 py-0.5 rounded border border-border text-archive-green shrink-0">Fixed</button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <select value={faultEq} onChange={(e) => setFaultEq(e.target.value)} aria-label="Instrument"
            className="px-2 py-1 rounded-lg border border-border bg-surface text-xs text-text">
            <option value="">Instrument…</option>
            {instruments.map((i) => <option key={i.UInsID} value={i.UInsID}>{i.UInsID}</option>)}
          </select>
          <input value={faultText} onChange={(e) => setFaultText(e.target.value)} placeholder="What is wrong?" aria-label="Fault"
            className="flex-1 min-w-40 px-2 py-1 rounded-lg border border-border bg-surface text-xs text-text" />
          <label className="flex items-center gap-1 text-xs text-text">
            <input type="checkbox" checked={faultDown} onChange={(e) => setFaultDown(e.target.checked)} /> Down
          </label>
          <button type="button" disabled={!faultEq || !faultText.trim()}
            onClick={() => void act(async () => { await reportFault(faultEq, faultText, faultDown ? 'DOWN' : 'MINOR'); setFaultText(''); },
              faultDown ? 'Fault saved. People with bookings were told.' : 'Fault saved')}
            className="px-3 py-1 rounded-lg bg-terracotta hover:bg-terracotta-hover text-ivory text-xs font-semibold disabled:opacity-50">
            Save
          </button>
        </div>
      </div>
    </section>
  );
}
