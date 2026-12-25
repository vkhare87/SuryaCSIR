import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../ui/Cards';
import { downloadLetter } from '../../lib/pdf/downloadLetter';
import {
  NO_DUES_DESKS,
  createCampusRequest,
  decideCampusRequest,
  deskDone,
  fetchCampusRequests,
  fetchClearances,
  fetchVisitors,
  moveVisitor,
  registerVisitor,
  requestNoDues,
  signNoDues,
  submitPrivateGrievance,
  type CampusRequest,
  type NoDuesClearance,
  type NoDuesDesk,
  type Visitor,
} from '../../lib/desk/servicesApi';

const input = 'px-2 py-1 rounded border border-border bg-background text-xs text-text';
const btn = 'px-2 py-0.5 rounded border border-border text-xs';
const h2 = 'text-xs font-semibold uppercase tracking-wider text-text-muted';

interface Props {
  userId: string | undefined;
  userName: string;
  myDesks: string[];
  isHod: boolean;
  todayIso: string;
}

export function ServicesPanel({ userId, userName, myDesks, isHod, todayIso }: Props) {
  const [clearances, setClearances] = useState<NoDuesClearance[]>([]);
  const [campus, setCampus] = useState<CampusRequest[]>([]);
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cKind, setCKind] = useState<CampusRequest['kind']>('VEHICLE');
  const [griev, setGriev] = useState('');
  const [grievDone, setGrievDone] = useState(false);
  const [cOn, setCOn] = useState('');
  const [cDetails, setCDetails] = useState('');
  const [note, setNote] = useState<Record<string, string>>({});
  const [vName, setVName] = useState('');
  const [vOrg, setVOrg] = useState('');
  const [vPurpose, setVPurpose] = useState('');
  const [vOn, setVOn] = useState('');

  const load = useCallback(async () => {
    const [c, r, v] = await Promise.all([
      fetchClearances().catch(() => []), fetchCampusRequests().catch(() => []), fetchVisitors(todayIso).catch(() => []),
    ]);
    setClearances(c);
    setCampus(r);
    setVisitors(v);
  }, [todayIso]);

  useEffect(() => { void load(); }, [load]);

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

  const signable = useMemo(() => {
    const desks = new Set<NoDuesDesk>(NO_DUES_DESKS.filter((d) => d !== 'DIVISION' && myDesks.includes(d.toLowerCase())));
    if (isHod) desks.add('DIVISION');
    return desks;
  }, [myDesks, isHod]);

  const mine = clearances.filter((c) => c.applicant_user_id === userId);
  const queue = clearances.filter((c) => c.applicant_user_id !== userId && c.status === 'IN_PROGRESS'
    && NO_DUES_DESKS.some((d) => signable.has(d) && !deskDone(c, d)));
  const isCampusDesk = myDesks.includes('campus');
  const isGate = myDesks.includes('gate');
  const myCampus = campus.filter((r) => r.requested_by === userId);
  const campusQueue = campus.filter((r) => r.status === 'PENDING' && r.requested_by !== userId);
  const myVisitors = visitors.filter((v) => v.host_user_id === userId && v.status !== 'CANCELLED');
  const gateToday = visitors.filter((v) => v.expected_on === todayIso && (v.status === 'EXPECTED' || v.status === 'IN'));

  const certificate = (c: NoDuesClearance) => downloadLetter({
    recordNo: `NODUES/${(c.cleared_at ?? '').slice(0, 4)}/${c.id.slice(0, 8).toUpperCase()}`,
    date: (c.cleared_at ?? '').slice(0, 10),
    title: 'No-Dues Certificate',
    to: userName,
    body: `This is to certify that ${userName} has no dues outstanding with the Library, Stores, Accounts, IT, Hostel and Division desks of this institute. Each desk has signed off in SURYA.`,
    signer: 'Administrative Officer',
    verifyCode: c.certificate_code,
  });

  return (
    <div className="space-y-4">
      {err && <p className="text-xs text-error-crimson">{err}</p>}

      <Card className="p-4 space-y-2">
        <h2 className={h2}>Raise a private grievance</h2>
        <p className="text-xs text-text-muted">Only the grievance desk and the Director see it. Anyone you name never sees it.</p>
        {grievDone ? (
          <p className="text-xs text-archive-green">Sent. You get a notice when a reviewer picks it up.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <input value={griev} onChange={(e) => setGriev(e.target.value)} placeholder="What is wrong? (at least 10 characters)"
              aria-label="Grievance" className={`${input} flex-1 min-w-48`} />
            <button type="button" disabled={busy || griev.trim().length < 10}
              onClick={() => void run(async () => { await submitPrivateGrievance('General', griev.trim()); setGriev(''); setGrievDone(true); })}
              className={`${btn} text-text hover:bg-surface-hover disabled:opacity-50`}>Send privately</button>
          </div>
        )}
      </Card>

      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className={h2}>No-dues clearance (on leaving)</h2>
          {!mine.some((c) => c.status === 'IN_PROGRESS') && (
            <button type="button" disabled={busy} onClick={() => { if (window.confirm('Start your no-dues clearance?')) void run(requestNoDues); }}
              className={`${btn} text-text hover:bg-surface-hover`}>Start clearance</button>
          )}
        </div>
        {mine.length === 0 && <p className="text-xs text-text-muted">You have no clearance in progress.</p>}
        {mine.map((c) => (
          <div key={c.id} className="space-y-1.5">
            <div className="flex flex-wrap gap-1.5">
              {NO_DUES_DESKS.map((d) => (
                <span key={d} className={`px-2 py-0.5 rounded font-mono text-[11px] border border-border ${deskDone(c, d) ? 'text-archive-green' : 'text-text-muted'}`}>
                  {deskDone(c, d) ? '✓' : '·'} {d}
                </span>
              ))}
            </div>
            {c.status === 'CLEARED' && (
              <button type="button" disabled={busy} onClick={() => void run(() => certificate(c))} className={`${btn} text-terracotta`}>Download certificate</button>
            )}
          </div>
        ))}
        {signable.size > 0 && (
          <div className="pt-2 border-t border-border space-y-1.5">
            <p className={h2}>Waiting for your sign-off</p>
            {queue.length === 0 ? <p className="text-xs text-text-muted">Nothing to sign.</p> : queue.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-mono text-text-muted">{c.id.slice(0, 8)} · started {c.created_at.slice(0, 10)}</span>
                <span className="flex gap-1.5">
                  {NO_DUES_DESKS.filter((d) => signable.has(d) && !deskDone(c, d)).map((d) => (
                    <button key={d} type="button" disabled={busy}
                      onClick={() => { if (window.confirm(`Sign off ${d} for this clearance?`)) void run(() => signNoDues(c.id, d)); }}
                      className={`${btn} text-archive-green`}>Sign {d}</button>
                  ))}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-4 space-y-3">
        <h2 className={h2}>Vehicle, guest room and campus services</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => { await createCampusRequest(cKind, cOn, cDetails); setCOn(''); setCDetails(''); });
          }}
          className="grid grid-cols-1 sm:grid-cols-4 gap-2"
        >
          <select value={cKind} onChange={(e) => setCKind(e.target.value as CampusRequest['kind'])} className={input}>
            <option value="VEHICLE">Vehicle</option>
            <option value="GUEST_ROOM">Guest house room</option>
            <option value="CAMPUS_UTILITY">Campus utility</option>
          </select>
          <input type="date" value={cOn} min={todayIso} onChange={(e) => setCOn(e.target.value)} required className={`${input} font-mono`} />
          <input type="text" value={cDetails} onChange={(e) => setCDetails(e.target.value)} placeholder="Details (where, how many, time)" required className={input} />
          <button type="submit" disabled={busy} className="px-3 py-1 rounded bg-terracotta text-ivory text-xs font-semibold">Request</button>
        </form>
        {myCampus.length > 0 && (
          <ul className="divide-y divide-border text-xs">
            {myCampus.map((r) => (
              <li key={r.id} className="py-1.5 flex justify-between gap-2">
                <span>{r.kind.replace('_', ' ').toLowerCase()} · {r.needed_on} · {r.details}</span>
                <span className="font-mono text-text-muted">{r.status}{r.decision_note ? ` · ${r.decision_note}` : ''}</span>
              </li>
            ))}
          </ul>
        )}
        {isCampusDesk && (
          <div className="pt-2 border-t border-border space-y-1.5">
            <p className={h2}>Campus desk queue</p>
            {campusQueue.length === 0 ? <p className="text-xs text-text-muted">No pending requests.</p> : campusQueue.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="flex-1">{r.kind.replace('_', ' ').toLowerCase()} · {r.needed_on} · {r.details}</span>
                <input type="text" value={note[r.id] ?? ''} onChange={(e) => setNote((m) => ({ ...m, [r.id]: e.target.value }))} placeholder="Note" className={input} />
                <button type="button" disabled={busy} onClick={() => void run(() => decideCampusRequest(r.id, 'APPROVED', note[r.id] ?? ''))} className={`${btn} text-archive-green`}>Approve</button>
                <button type="button" disabled={busy} onClick={() => void run(() => decideCampusRequest(r.id, 'REJECTED', note[r.id] ?? ''))} className={`${btn} text-error-crimson`}>Reject</button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-4 space-y-3">
        <h2 className={h2}>Visitors</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => { await registerVisitor(vName, vOrg, vPurpose, vOn); setVName(''); setVOrg(''); setVPurpose(''); setVOn(''); });
          }}
          className="grid grid-cols-1 sm:grid-cols-5 gap-2"
        >
          <input type="text" value={vName} onChange={(e) => setVName(e.target.value)} placeholder="Visitor name" required className={input} />
          <input type="text" value={vOrg} onChange={(e) => setVOrg(e.target.value)} placeholder="Organisation" className={input} />
          <input type="text" value={vPurpose} onChange={(e) => setVPurpose(e.target.value)} placeholder="Purpose" className={input} />
          <input type="date" value={vOn} min={todayIso} onChange={(e) => setVOn(e.target.value)} required className={`${input} font-mono`} />
          <button type="submit" disabled={busy} className="px-3 py-1 rounded bg-terracotta text-ivory text-xs font-semibold">Expect visitor</button>
        </form>
        {myVisitors.length > 0 && (
          <ul className="divide-y divide-border text-xs">
            {myVisitors.map((v) => (
              <li key={v.id} className="py-1.5 flex items-center justify-between gap-2">
                <span>{v.name}{v.organisation ? ` (${v.organisation})` : ''} · {v.expected_on}</span>
                <span className="flex items-center gap-2">
                  <span className="font-mono text-text-muted">{v.status}</span>
                  {v.status === 'EXPECTED' && (
                    <button type="button" disabled={busy} onClick={() => void run(() => moveVisitor(v.id, 'CANCELLED'))} className={`${btn} text-text-muted`}>Cancel</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {isGate && (
          <div className="pt-2 border-t border-border space-y-1.5">
            <p className={h2}>Gate: today</p>
            {gateToday.length === 0 ? <p className="text-xs text-text-muted">No visitors expected today.</p> : gateToday.map((v) => (
              <div key={v.id} className="flex items-center justify-between gap-2 text-xs">
                <span>{v.name}{v.organisation ? ` (${v.organisation})` : ''} · {v.purpose}</span>
                {v.status === 'EXPECTED'
                  ? <button type="button" disabled={busy} onClick={() => void run(() => moveVisitor(v.id, 'IN'))} className={`${btn} text-archive-green`}>In</button>
                  : <button type="button" disabled={busy} onClick={() => void run(() => moveVisitor(v.id, 'OUT'))} className={`${btn} text-text`}>Out</button>}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
