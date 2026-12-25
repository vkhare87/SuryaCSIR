import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BadgeCheck, FileText, Mail, Microscope, ShieldAlert } from 'lucide-react';
import { Card } from '../../components/ui/Cards';
import { DakPanel } from '../../components/desk/DakPanel';
import { SafetyPanel } from '../../components/desk/SafetyPanel';
import { FormsShelfPanel } from '../../components/desk/FormsShelfPanel';
import { downloadLetter } from '../../lib/pdf/downloadLetter';
import { ServicesPanel } from '../../components/desk/ServicesPanel';
import { RefreshmentsPanel } from '../../components/desk/RefreshmentsPanel';
import { GrievancePanel } from '../../components/desk/GrievancePanel';
import { friendlyError } from '../../lib/errors';
import { useHome } from '../../contexts/HomeContext';
import { useAuth } from '../../contexts/AuthContext';
import {
  applyProjectLeave,
  bookInstrument,
  decideInstrumentBooking,
  decideProjectLeave,
  fetchMyDesks,
  fetchOperationsDeskData,
  issueOfficialLetter,
  requestOfficialLetter,
  fetchBookableInstruments,
  type BookableInstrument,
  type DakLetterRow,
  type FormShelfItem,
  type InstrumentBookingRow,
  type OfficialLetterRow,
  type ProjectLeaveRow,
  type SafetyIncidentRow,
} from '../../lib/home/stage5Api';

type Tab = 'shelf' | 'instruments' | 'leave' | 'dak' | 'safety' | 'services';
const TABS: Tab[] = ['shelf', 'instruments', 'leave', 'dak', 'safety', 'services'];

export default function OperationsDesk() {
  const { user, activeRole } = useAuth();
  const { todayIso, ownStaff } = useHome();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab') ?? '';
  const tab: Tab = (TABS as string[]).includes(tabParam) ? (tabParam as Tab) : 'shelf';
  const setTab = (t: Tab) => setParams((p) => { p.set('tab', t); return p; }, { replace: true });
  const [instruments, setInstruments] = useState<BookableInstrument[]>([]);
  const [bookings, setBookings] = useState<InstrumentBookingRow[]>([]);
  const [leaves, setLeaves] = useState<ProjectLeaveRow[]>([]);
  const [letters, setLetters] = useState<OfficialLetterRow[]>([]);
  const [dak, setDak] = useState<DakLetterRow[]>([]);
  const [forms, setForms] = useState<FormShelfItem[]>([]);
  const [safety, setSafety] = useState<SafetyIncidentRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [myDesks, setMyDesks] = useState<string[]>([]);
  const isAdmin = Boolean(activeRole && ['MasterAdmin', 'SystemAdmin'].includes(activeRole));

  // Forms state
  const [equipId, setEquipId] = useState('');
  const [bkStart, setBkStart] = useState('');
  const [bkEnd, setBkEnd] = useState('');
  const [bkPurpose, setBkPurpose] = useState('');
  const [leaveType, setLeaveType] = useState('CL');
  const [lvFrom, setLvFrom] = useState('');
  const [lvTo, setLvTo] = useState('');
  const [lvReason, setLvReason] = useState('');
  const [ltrKind, setLtrKind] = useState('BONAFIDE');
  const [ltrSubject, setLtrSubject] = useState('');

  const canDecide = Boolean(
    activeRole && ['Director', 'HOD', 'DivisionHead', 'MasterAdmin', 'SystemAdmin', 'HRAdmin', 'Technician', 'Scientist'].includes(activeRole),
  );

  const load = useCallback(async () => {
    try {
      const data = await fetchOperationsDeskData();
      setBookings(data.bookings);
      setLeaves(data.leaves);
      setLetters(data.letters);
      setDak(data.dak);
      setForms(data.forms);
      setSafety(data.safety);
      setReady(true);
    } catch {
      setErr('The desk did not load. Reload the page.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (user?.id) fetchMyDesks(user.id).then(setMyDesks, () => setMyDesks([]));
  }, [user?.id]);

  // The page reads names only: `equipment` itself is closed to most of the people who book.
  useEffect(() => {
    if (tab === 'instruments') fetchBookableInstruments().then(setInstruments, (e) => setErr(friendlyError(e)));
  }, [tab]);

  const runAction = async (fn: () => Promise<void>) => {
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

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-[500] font-serif text-text">Operations Desk</h1>
          <p className="text-xs text-text-muted">
            Self-service instrument slots, leave &amp; certificates, Dak register, forms shelf, and safety log.
          </p>
        </div>
      </div>

      <nav className="print:hidden flex flex-wrap gap-1.5 border-b border-border pb-2">
        {([
          ['shelf', 'Forms Shelf', FileText],
          ['instruments', 'Instrument Slots', Microscope],
          ['leave', 'Leave & Letters', FileText],
          ['dak', 'Dak & HQ Desk', Mail],
          ['safety', 'Safety Log', ShieldAlert],
          ['services', 'No-dues, Campus & Visitors', BadgeCheck],
        ] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              tab === key ? 'bg-terracotta text-ivory font-semibold' : 'bg-surface text-text-muted hover:text-text'
            }`}
          >
            <Icon size={13} /> {label}
          </button>
        ))}
      </nav>

      {err && <p role="alert" className="text-xs text-error-crimson">{err}</p>}
      {!ready && !err && <p className="text-xs text-text-muted">Loading…</p>}

      {tab === 'shelf' && ready && (
        <FormsShelfPanel
          forms={forms}
          isAdmin={isAdmin}
          run={runAction}
          busy={busy}
          onOpen={(key) => {
            if (key === 'LEAVE_APP' || key === 'LETTER_REQ') setTab('leave');
            else if (key === 'EQUIP_BOOK') setTab('instruments');
            else if (key === 'SAFETY_INC') setTab('safety');
            else if (key === 'CAMPUS_REQ' || key === 'VISITOR' || key === 'NO_DUES') setTab('services');
          }}
        />
      )}

      {tab === 'instruments' && (
        <div className="space-y-4">
          <Card className="p-4 print:hidden">
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void runAction(async () => {
                  await bookInstrument({
                    equipmentId: equipId,
                    startsAt: new Date(bkStart).toISOString(),
                    endsAt: new Date(bkEnd).toISOString(),
                    purpose: bkPurpose,
                  });
                  setBkPurpose('');
                });
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2"
            >
              <select value={equipId} onChange={(e) => setEquipId(e.target.value)} required className="px-2.5 py-1.5 rounded border border-border bg-background text-xs text-text">
                <option value="">Select instrument…</option>
                {instruments.map((i) => (
                  <option key={i.id} value={i.id}>{[i.name, i.location || i.division].filter(Boolean).join(' · ')}</option>
                ))}
              </select>
              <input type="datetime-local" value={bkStart} onChange={(e) => setBkStart(e.target.value)} required className="px-2.5 py-1.5 rounded border border-border bg-background text-xs font-mono text-text" />
              <input type="datetime-local" value={bkEnd} onChange={(e) => setBkEnd(e.target.value)} required className="px-2.5 py-1.5 rounded border border-border bg-background text-xs font-mono text-text" />
              <div className="flex gap-2">
                <input type="text" value={bkPurpose} onChange={(e) => setBkPurpose(e.target.value)} placeholder="Purpose" required className="flex-1 px-2.5 py-1.5 rounded border border-border bg-background text-xs text-text" />
                <button type="submit" disabled={busy} className="px-3 py-1.5 rounded bg-terracotta text-ivory text-xs font-semibold">Book</button>
              </div>
            </form>
          </Card>

          <Card className="p-4 space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Booking Queue</h2>
            {bookings.length === 0 ? ready && <p className="text-xs text-text-muted">No instrument bookings recorded.</p> : (
              <ul className="divide-y divide-border text-xs">
                {bookings.map((b) => (
                  <li key={b.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-text-muted mr-2">{instruments.find((i) => i.id === b.equipment_id)?.name ?? b.equipment_id}</span>
                      <span className="font-medium text-text">{b.purpose}</span>
                      <span className="ml-2 font-mono text-text-muted">{b.status}</span>
                    </div>
                    {canDecide && b.status === 'PENDING' && (
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => void runAction(() => decideInstrumentBooking(b.id, 'APPROVED'))} className="px-2 py-0.5 rounded border border-border text-archive-green">Approve</button>
                        <button type="button" onClick={() => void runAction(() => decideInstrumentBooking(b.id, 'REJECTED'))} className="px-2 py-0.5 rounded border border-border text-error-crimson">Reject</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'leave' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Leave Requests (PJ2)</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(async () => {
                  await applyProjectLeave(leaveType, lvFrom, lvTo, lvReason);
                  setLvReason('');
                });
              }}
              className="space-y-2 print:hidden"
            >
              <div className="flex gap-2">
                <select value={leaveType} onChange={(e) => setLeaveType(e.target.value)} className="px-2 py-1 rounded border border-border bg-background text-xs text-text">
                  <option value="CL">CL</option>
                  <option value="EL">EL</option>
                  <option value="MEDICAL">Medical</option>
                  <option value="DUTY">Duty</option>
                </select>
                <input type="date" value={lvFrom} onChange={(e) => setLvFrom(e.target.value)} required className="px-2 py-1 rounded border border-border bg-background text-xs font-mono text-text" />
                <input type="date" value={lvTo} onChange={(e) => setLvTo(e.target.value)} required className="px-2 py-1 rounded border border-border bg-background text-xs font-mono text-text" />
              </div>
              <div className="flex gap-2">
                <input type="text" value={lvReason} onChange={(e) => setLvReason(e.target.value)} placeholder="Reason…" className="flex-1 px-2 py-1 rounded border border-border bg-background text-xs text-text" />
                <button type="submit" disabled={busy} className="px-3 py-1 rounded bg-terracotta text-ivory text-xs font-semibold">Apply</button>
              </div>
            </form>
            <ul className="divide-y divide-border text-xs">
              {leaves.map((l) => (
                <li key={l.id} className="py-2 flex items-center justify-between gap-2">
                  <span><span className="font-mono">{l.leave_type}</span> · {l.from_on} → {l.to_on} ({l.days_count}d) · {l.status}</span>
                  {canDecide && l.status === 'PENDING' && (
                    <div className="flex gap-1">
                      <button type="button" onClick={() => void runAction(() => decideProjectLeave(l.id, 'APPROVED'))} className="px-2 py-0.5 rounded border border-border text-archive-green">Approve</button>
                      <button type="button" onClick={() => void runAction(() => decideProjectLeave(l.id, 'REJECTED'))} className="px-2 py-0.5 rounded border border-border text-error-crimson">Reject</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Official Letters &amp; Certificates (PJ3)</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(async () => {
                  await requestOfficialLetter(ltrKind, ltrSubject);
                  setLtrSubject('');
                });
              }}
              className="flex gap-2 print:hidden"
            >
              <select value={ltrKind} onChange={(e) => setLtrKind(e.target.value)} className="px-2 py-1 rounded border border-border bg-background text-xs text-text">
                <option value="BONAFIDE">Bonafide</option>
                <option value="EXPERIENCE">Experience</option>
                <option value="NOC">NOC</option>
                <option value="CLEARANCE">No-Dues</option>
              </select>
              <input type="text" value={ltrSubject} onChange={(e) => setLtrSubject(e.target.value)} placeholder="Purpose / subject" required className="flex-1 px-2 py-1 rounded border border-border bg-background text-xs text-text" />
              <button type="submit" disabled={busy} className="px-3 py-1 rounded bg-terracotta text-ivory text-xs font-semibold">Request</button>
            </form>
            <ul className="divide-y divide-border text-xs">
              {letters.map((lt) => (
                <li key={lt.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-text">{lt.subject}</p>
                    <p className="font-mono text-[11px] text-text-muted">{lt.letter_no} · {lt.template_kind} · {lt.status}</p>
                  </div>
                  {lt.verification_code ? (
                    <span className="flex items-center gap-2">
                      <Link to={`/verify/${lt.verification_code}`} className="font-mono text-terracotta hover:underline">{lt.verification_code}</Link>
                      <button type="button" disabled={busy} onClick={() => void runAction(() => downloadLetter({
                        recordNo: lt.letter_no, date: (lt.issued_at ?? '').slice(0, 10), title: `${lt.template_kind.charAt(0)}${lt.template_kind.slice(1).toLowerCase()} letter`,
                        to: lt.recipient_name, body: lt.body_markdown || lt.subject, verifyCode: lt.verification_code,
                      }))} className="px-2 py-0.5 rounded border border-border text-text">PDF</button>
                    </span>
                  ) : canDecide && lt.status === 'REQUESTED' ? (
                    <button type="button" onClick={() => void runAction(async () => { await issueOfficialLetter(lt.id); })} className="px-2 py-0.5 rounded border border-border text-archive-green">Issue &amp; Sign</button>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {tab === 'dak' && (
        <DakPanel dak={dak} canLog={canDecide} userId={user?.id} divisionCode={user?.divisionCode ?? null} run={runAction} busy={busy} />
      )}

      {tab === 'services' && (
        <ServicesPanel
          userId={user?.id}
          userName={ownStaff?.Name ?? user?.email ?? ''}
          myDesks={myDesks}
          isHod={Boolean(activeRole && ['HOD', 'DivisionHead'].includes(activeRole))}
          todayIso={todayIso}
        />
      )}
      {tab === 'services' && (isAdmin || activeRole === 'Director' || myDesks.includes('hospitality')) && <RefreshmentsPanel />}
      {tab === 'services' && (isAdmin || activeRole === 'Director' || myDesks.includes('grievance')) && <GrievancePanel />}

      {tab === 'safety' && (
        <SafetyPanel safety={safety} isOfficer={isAdmin || myDesks.includes('safety')} divisionCode={user?.divisionCode ?? null} run={runAction} busy={busy} />
      )}
    </div>
  );
}
