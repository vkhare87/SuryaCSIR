import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Microscope, Wrench, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useHome } from '../../contexts/HomeContext';
import { useToast } from '../../contexts/ToastContext';
import { Card } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { DoFirstStrip } from '../../components/home/common/DoFirstStrip';
import { decisionKey } from '../../lib/home/claimedKeys';
import { InstrumentQueueBlock } from '../../components/home/roles/InstrumentQueueBlock';
import { logUsage } from '../../lib/compliance/api';
import { addDaysIso, fetchInChargeIds, recordCalibration, reportFault } from '../../lib/home/roleHomesApi';
import { friendlyError } from '../../lib/errors';

type BenchDrawer = 'use' | 'fault' | 'calibration' | null;
const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

export function TechnicianView() {
  const { user } = useAuth();
  const { equipment, refreshSlice } = useData();
  const { ownStaffId, greeting, doNext, todayIso, registerClaimedKeys } = useHome();
  const [pendingBookings, setPendingBookings] = useState<string[]>([]);
  const { push } = useToast();

  const [inChargeIds, setInChargeIds] = useState<Set<string>>(new Set());
  const [activeDrawer, setActiveDrawer] = useState<BenchDrawer>(null);
  const [busy, setBusy] = useState(false);

  const [useForm, setUseForm] = useState({ equipmentId: '', usedOn: todayIso, hours: '1', purpose: '' });
  const [faultForm, setFaultForm] = useState({ equipmentId: '', summary: '', down: false });
  const [calForm, setCalForm] = useState({ equipmentId: '', nextDue: addDaysIso(todayIso, 180) });

  useEffect(() => {
    registerClaimedKeys([
      ...(doNext ? [doNext.id] : []),
      ...pendingBookings.map((id) => decisionKey({ subject_type: 'instrument_booking', subject_id: id })),
    ]);
  }, [doNext, pendingBookings, registerClaimedKeys]);

  useEffect(() => {
    let cancelled = false;
    if (!ownStaffId) return;
    fetchInChargeIds(ownStaffId).then((ids) => { if (!cancelled) setInChargeIds(new Set(ids)); }, () => undefined);
    return () => { cancelled = true; };
  }, [ownStaffId]);

  const myInstruments = useMemo(() => {
    if (inChargeIds.size > 0) {
      return equipment.filter((e) => inChargeIds.has(e.UInsID));
    }
    return user?.divisionCode ? equipment.filter((e) => e.Division === user.divisionCode) : equipment;
  }, [equipment, inChargeIds, user?.divisionCode]);

  const inChargeOf = useMemo(() => equipment.filter((e) => inChargeIds.has(e.UInsID)), [equipment, inChargeIds]);

  const defaultEquipId = myInstruments[0]?.UInsID ?? '';
  const activeUseEquipId = useForm.equipmentId || defaultEquipId;
  const activeFaultEquipId = faultForm.equipmentId || defaultEquipId;
  const activeCalEquipId = calForm.equipmentId || defaultEquipId;

  const openDrawer = (kind: BenchDrawer) => {
    setActiveDrawer((prev) => (prev === kind ? null : kind));
    if (kind === 'use') setUseForm((f) => ({ ...f, equipmentId: f.equipmentId || defaultEquipId, usedOn: todayIso }));
    if (kind === 'fault') setFaultForm((f) => ({ ...f, equipmentId: f.equipmentId || defaultEquipId }));
    if (kind === 'calibration') setCalForm((f) => ({ ...f, equipmentId: f.equipmentId || defaultEquipId }));
  };

  const downList = useMemo(
    () => myInstruments.filter((e) => /down|fault|non/i.test(e.WorkingStatus)),
    [myInstruments],
  );
  const amcSoon = useMemo(() => {
    const [y, m, d] = todayIso.split('-').map(Number);
    const horizon = new Date(Date.UTC(y, m - 1, d + 60)).toISOString().slice(0, 10);
    return myInstruments.filter((e) => e.amc_end_date && e.amc_end_date >= todayIso && e.amc_end_date <= horizon);
  }, [myInstruments, todayIso]);

  const submitUse = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeUseEquipId) return;
    setBusy(true);
    try {
      await logUsage(activeUseEquipId, useForm.usedOn, Number(useForm.hours), ownStaffId, useForm.purpose.trim());
      push('Usage log entry recorded', 'success');
      setUseForm({ equipmentId: defaultEquipId, usedOn: todayIso, hours: '1', purpose: '' });
      setActiveDrawer(null);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitFault = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeFaultEquipId || !faultForm.summary.trim()) return;
    setBusy(true);
    try {
      await reportFault(activeFaultEquipId, faultForm.summary.trim(), faultForm.down ? 'DOWN' : 'MINOR');
      push(
        faultForm.down ? 'Fault logged. People with bookings were notified.' : 'Fault logged.',
        'success',
      );
      setFaultForm({ equipmentId: defaultEquipId, summary: '', down: false });
      setActiveDrawer(null);
      await refreshSlice?.('facilities');
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitCalibration = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCalEquipId || !calForm.nextDue) return;
    setBusy(true);
    try {
      await recordCalibration(activeCalEquipId, calForm.nextDue);
      push('Calibration recorded', 'success');
      setCalForm({ equipmentId: defaultEquipId, nextDue: addDaysIso(todayIso, 180) });
      setActiveDrawer(null);
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <section aria-label="Technician greeting" className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-[500] font-serif text-text leading-snug">{greeting}</h1>
        <p className="text-xs text-text-muted font-mono tabular-nums">
          {myInstruments.length} instruments · {downList.length} down · {amcSoon.length} AMC due within 60d
        </p>
      </section>

      <DoFirstStrip />

      {doNext && (
        <Card className="p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-text-muted font-semibold">Do this next</p>
            <p className="text-base font-medium text-text truncate">{doNext.label}</p>
            <p className="text-xs text-text-muted truncate">{doNext.detail}</p>
          </div>
          <Link
            to={doNext.link}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-terracotta hover:bg-terracotta-hover text-ivory text-sm font-semibold shrink-0"
          >
            Open <ArrowRight size={15} />
          </Link>
        </Card>
      )}

      {inChargeOf.length === 0 && myInstruments.length > 0 && (
        <div className="rounded-xl border border-badge-warning-fg/30 bg-badge-warning-bg px-4 py-2.5 text-xs text-badge-warning-fg">
          No instruments currently list you as in-charge — showing division instruments. Ask your HoD or admin to assign{' '}
          <Link to="/facilities" className="underline font-medium">instrument in-charge</Link> so bookings route to you.
        </div>
      )}

      <InstrumentQueueBlock instruments={inChargeOf} onPending={setPendingBookings} />

      {/* Phone-first inline bench quick entry */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <Wrench size={13} /> Quick entry
          </h2>
          <Link to="/helpdesk/new" className="text-[11px] text-text-muted hover:text-text hover:underline">
            Helpdesk
          </Link>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => openDrawer('use')}
            className={`px-3 py-2.5 rounded-lg border text-xs font-medium text-center transition-colors ${
              activeDrawer === 'use' ? 'border-terracotta bg-terracotta/10 text-terracotta' : 'border-border text-text hover:bg-surface-hover'
            }`}
          >
            Log instrument use
          </button>
          <button
            type="button"
            onClick={() => openDrawer('fault')}
            className={`px-3 py-2.5 rounded-lg border text-xs font-medium text-center transition-colors ${
              activeDrawer === 'fault' ? 'border-terracotta bg-terracotta/10 text-terracotta' : 'border-border text-text hover:bg-surface-hover'
            }`}
          >
            Report a fault
          </button>
          <button
            type="button"
            onClick={() => openDrawer('calibration')}
            className={`px-3 py-2.5 rounded-lg border text-xs font-medium text-center transition-colors ${
              activeDrawer === 'calibration' ? 'border-terracotta bg-terracotta/10 text-terracotta' : 'border-border text-text hover:bg-surface-hover'
            }`}
          >
            Record calibration
          </button>
          <Link to="/apar" className="px-3 py-2.5 rounded-lg border border-terracotta/40 bg-terracotta/5 text-xs font-medium text-terracotta hover:bg-terracotta/10 text-center">
            Fill / Download APAR
          </Link>
        </div>

        {activeDrawer === 'use' && (
          <form onSubmit={(e) => void submitUse(e)} className="rounded-lg border border-border bg-surface-hover/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-text">Log Instrument Use</p>
              <button type="button" aria-label="Close drawer" onClick={() => setActiveDrawer(null)} className="text-text-muted hover:text-text"><X size={14} /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select required aria-label="Instrument" value={activeUseEquipId} onChange={(e) => setUseForm((f) => ({ ...f, equipmentId: e.target.value }))} className={inputCls}>
                <option value="">Select instrument…</option>
                {myInstruments.map((i) => <option key={i.UInsID} value={i.UInsID}>{i.UInsID} — {i.Name}</option>)}
              </select>
              <input required type="date" aria-label="Date used" max={todayIso} value={useForm.usedOn} onChange={(e) => setUseForm((f) => ({ ...f, usedOn: e.target.value }))} className={inputCls} />
              <input required type="number" aria-label="Hours used" min="0.25" max="24" step="0.25" placeholder="Hours" value={useForm.hours} onChange={(e) => setUseForm((f) => ({ ...f, hours: e.target.value }))} className={inputCls} />
            </div>
            <input required aria-label="Purpose" placeholder="Sample / experiment / purpose" value={useForm.purpose} onChange={(e) => setUseForm((f) => ({ ...f, purpose: e.target.value }))} className={inputCls} />
            <div className="flex justify-end">
              <Button size="sm" type="submit" disabled={busy || !activeUseEquipId}>Save Log Entry</Button>
            </div>
          </form>
        )}

        {activeDrawer === 'fault' && (
          <form onSubmit={(e) => void submitFault(e)} className="rounded-lg border border-border bg-surface-hover/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-text">Report Instrument Fault</p>
              <button type="button" aria-label="Close drawer" onClick={() => setActiveDrawer(null)} className="text-text-muted hover:text-text"><X size={14} /></button>
            </div>
            <select required aria-label="Fault instrument" value={activeFaultEquipId} onChange={(e) => setFaultForm((f) => ({ ...f, equipmentId: e.target.value }))} className={inputCls}>
              <option value="">Select instrument…</option>
              {myInstruments.map((i) => <option key={i.UInsID} value={i.UInsID}>{i.UInsID} — {i.Name}</option>)}
            </select>
            <input required aria-label="Fault summary" placeholder="What went wrong?" value={faultForm.summary} onChange={(e) => setFaultForm((f) => ({ ...f, summary: e.target.value }))} className={inputCls} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-text">
                <input type="checkbox" checked={faultForm.down} onChange={(e) => setFaultForm((f) => ({ ...f, down: e.target.checked }))} />
                Mark instrument DOWN (notifies booked users)
              </label>
              <Button size="sm" type="submit" disabled={busy || !activeFaultEquipId}>Report Fault</Button>
            </div>
          </form>
        )}

        {activeDrawer === 'calibration' && (
          <form onSubmit={(e) => void submitCalibration(e)} className="rounded-lg border border-border bg-surface-hover/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-text">Record Calibration Done Today</p>
              <button type="button" aria-label="Close drawer" onClick={() => setActiveDrawer(null)} className="text-text-muted hover:text-text"><X size={14} /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select required aria-label="Calibration instrument" value={activeCalEquipId} onChange={(e) => setCalForm((f) => ({ ...f, equipmentId: e.target.value }))} className={inputCls}>
                <option value="">Select instrument…</option>
                {myInstruments.map((i) => <option key={i.UInsID} value={i.UInsID}>{i.UInsID} — {i.Name}</option>)}
              </select>
              <input required type="date" aria-label="Next calibration due date" min={addDaysIso(todayIso, 1)} value={calForm.nextDue} onChange={(e) => setCalForm((f) => ({ ...f, nextDue: e.target.value }))} className={inputCls} />
            </div>
            <div className="flex justify-end">
              <Button size="sm" type="submit" disabled={busy || !activeCalEquipId}>Save Calibration</Button>
            </div>
          </form>
        )}
      </Card>

      {/* My instruments */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <Microscope size={13} /> My instruments
          </h2>
          <Link to="/facilities" className="text-xs text-text-muted hover:text-text hover:underline">
            See all ({myInstruments.length})
          </Link>
        </div>
        {myInstruments.length === 0 ? (
          <p className="text-xs text-text-muted">No instruments assigned to you or your division yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {myInstruments.slice(0, 6).map((inst) => {
              const isDown = /down|fault|non/i.test(inst.WorkingStatus);
              return (
                <li key={inst.UInsID} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs">
                  <Link to={`/facilities/${encodeURIComponent(inst.UInsID)}`} className="font-medium text-text hover:underline truncate">
                    <span className="font-mono text-text-muted mr-1.5">{inst.UInsID}</span>
                    {inst.Name}
                  </Link>
                  <span className={`font-mono shrink-0 inline-flex items-center gap-1 ${isDown ? 'text-danger' : 'text-archive-green'}`}>
                    {isDown && <AlertTriangle size={12} />}
                    {inst.WorkingStatus || 'Operational'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
