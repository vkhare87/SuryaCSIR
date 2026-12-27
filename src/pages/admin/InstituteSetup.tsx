import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Card } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { ProjectSchemesPanel } from '../../components/admin/ProjectSchemesPanel';
import { useUserDirectory } from '../../hooks/useUserDirectory';
import { friendlyError } from '../../lib/errors';
import {
  DESKS, addDeskOfficer, addLab, addRoom, fetchAllDeskOfficers, fetchSchemes, fetchSetupRooms,
  removeDeskOfficer, setRoomActive, setSchemeLeader, type DeskOfficer, type SchemeRow, type SetupRoom,
} from '../../lib/admin/setupApi';

const input = 'px-3 py-2 rounded-lg border border-border bg-surface text-sm text-text';
const h2 = 'text-xs font-semibold uppercase tracking-wider text-text-muted';

/** The small lists other pages depend on: without them nobody can book a room, sign no-dues or lead a scheme. */
export default function InstituteSetup() {
  const { user } = useAuth();
  const { labs, divisions, refreshSlice } = useData();
  const { users } = useUserDirectory();
  const { push } = useToast();
  const [officers, setOfficers] = useState<DeskOfficer[]>([]);
  const [rooms, setRooms] = useState<SetupRoom[]>([]);
  const [schemes, setSchemes] = useState<SchemeRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [room, setRoom] = useState({ name: '', kind: 'room', building: '', capacity: '' });
  const [lab, setLab] = useState({ code: '', name: '', division: '' });

  const role = user?.activeRole;
  const canLabs = role === 'SystemAdmin' || role === 'MasterAdmin';
  const canSchemes = role === 'MasterAdmin';

  const people = useMemo(
    () => users.map((u) => ({ id: u.userId, label: u.name ?? u.email ?? u.userId })).sort((a, b) => a.label.localeCompare(b.label)),
    [users],
  );
  const personName = (id: string) => people.find((p) => p.id === id)?.label ?? 'Unknown login';

  const load = useCallback(async () => {
    setError('');
    try {
      const [o, r, s] = await Promise.all([fetchAllDeskOfficers(), fetchSetupRooms(), fetchSchemes()]);
      setOfficers(o); setRooms(r); setSchemes(s);
    } catch (e) {
      setError(friendlyError(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (done: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await load();
      push(done, 'success');
    } catch (e) {
      push(friendlyError(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const personOptions = people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>);

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="text-2xl font-[500] font-serif text-text">Desks &amp; Setup</h1>
        <p className="text-sm text-text-muted mt-1">Name the desk officers and add rooms, labs and scheme leaders.</p>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <Card className="p-5 space-y-3">
        <h2 className={h2}>Desk officers</h2>
        <ul className="divide-y divide-border">
          {DESKS.map((d) => {
            const named = officers.filter((o) => o.desk === d.key);
            return (
              <li key={d.key} className="py-3 flex flex-wrap items-center gap-3">
                <div className="w-56">
                  <p className="text-sm font-medium text-text">{d.label}</p>
                  <p className="text-xs text-text-muted">{d.does}</p>
                </div>
                <div className="flex-1 flex flex-wrap gap-2 min-w-48">
                  {named.length === 0 && <span className="text-xs text-danger">Nobody named</span>}
                  {named.map((o) => (
                    <span key={o.id} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border text-xs text-text">
                      {personName(o.user_id)}
                      <button type="button" disabled={busy} aria-label={`Remove ${personName(o.user_id)} from ${d.label}`}
                        onClick={() => { if (window.confirm(`Remove ${personName(o.user_id)} from the ${d.label} desk?`)) void run('Officer removed', () => removeDeskOfficer(o.id)); }}
                        className="p-0.5 text-text-muted hover:text-danger"><X size={12} /></button>
                    </span>
                  ))}
                </div>
                <select value="" disabled={busy} aria-label={`Add officer to ${d.label}`} className={`${input} max-w-56`}
                  onChange={(e) => { const id = e.target.value; if (id) void run('Officer added', () => addDeskOfficer(d.key, id)); }}>
                  <option value="">Add officer…</option>
                  {personOptions}
                </select>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="p-5 space-y-3">
        <h2 className={h2}>Rooms, vehicles and guest house</h2>
        <form className="grid grid-cols-1 sm:grid-cols-5 gap-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void run('Added', async () => {
              await addRoom({ name: room.name.trim(), kind: room.kind, building: room.building.trim(), capacity: room.capacity ? Number(room.capacity) : null });
              setRoom({ name: '', kind: 'room', building: '', capacity: '' });
            });
          }}>
          <input required aria-label="Room name" placeholder="Name" value={room.name} onChange={(e) => setRoom({ ...room, name: e.target.value })} className={input} />
          <select aria-label="Kind" value={room.kind} onChange={(e) => setRoom({ ...room, kind: e.target.value })} className={input}>
            <option value="room">Meeting room</option>
            <option value="vehicle">Vehicle</option>
            <option value="guest house">Guest house</option>
          </select>
          <input aria-label="Building" placeholder="Building" value={room.building} onChange={(e) => setRoom({ ...room, building: e.target.value })} className={input} />
          <input type="number" min={1} aria-label="Seats" placeholder="Seats" value={room.capacity} onChange={(e) => setRoom({ ...room, capacity: e.target.value })} className={input} />
          <Button type="submit" disabled={busy}>Add</Button>
        </form>
        {rooms.length === 0 ? <p className="text-xs text-text-muted">No rooms yet. Nobody can book until you add one.</p> : (
          <ul className="divide-y divide-border text-sm">
            {rooms.map((r) => (
              <li key={r.id} className="py-2 flex items-center justify-between gap-3">
                <span className={r.active ? 'text-text' : 'text-text-muted line-through'}>
                  {r.name} <span className="text-xs text-text-muted">{[r.kind, r.building, r.capacity && `${r.capacity} seats`].filter(Boolean).join(' · ')}</span>
                </span>
                <Button size="sm" variant="secondary" disabled={busy}
                  onClick={() => void run('Saved', () => setRoomActive(r.id, !r.active))}>{r.active ? 'Stop bookings' : 'Open again'}</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canLabs && (
        <Card className="p-5 space-y-3">
          <h2 className={h2}>Labs</h2>
          <form className="grid grid-cols-1 sm:grid-cols-4 gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void run('Lab added', async () => {
                await addLab(lab.code.trim(), lab.name.trim(), lab.division);
                setLab({ code: '', name: '', division: '' });
                await refreshSlice('facilities');
              });
            }}>
            <input required aria-label="Lab code" placeholder="Code" value={lab.code} onChange={(e) => setLab({ ...lab, code: e.target.value })} className={input} />
            <input required aria-label="Lab name" placeholder="Name" value={lab.name} onChange={(e) => setLab({ ...lab, name: e.target.value })} className={input} />
            <select aria-label="Lab division" value={lab.division} onChange={(e) => setLab({ ...lab, division: e.target.value })} className={input}>
              <option value="">Division…</option>
              {divisions.map((d) => <option key={d.divCode} value={d.divCode}>{d.divName}</option>)}
            </select>
            <Button type="submit" disabled={busy}>Add</Button>
          </form>
          <p className="text-xs text-text-muted">{labs.length === 0 ? 'No labs yet.' : labs.map((l) => `${l.lab_name} (${l.lab_code})`).join(' · ')}</p>
        </Card>
      )}

      {canSchemes && (
        <>
          <Card className="p-5 space-y-3">
            <h2 className={h2}>Scheme leaders</h2>
            <ul className="divide-y divide-border">
              {schemes.map((s) => (
                <li key={s.code} className="py-2 flex flex-wrap items-center justify-between gap-3 text-sm text-text">
                  <span>{s.name} <span className="font-mono text-xs text-text-muted">{s.code}</span></span>
                  <select value={s.leader_user_id ?? ''} disabled={busy} aria-label={`Leader of ${s.name}`} className={`${input} max-w-56`}
                    onChange={(e) => { const id = e.target.value || null; void run('Leader saved', () => setSchemeLeader(s.code, id)); }}>
                    <option value="">No leader</option>
                    {personOptions}
                  </select>
                </li>
              ))}
            </ul>
          </Card>
          <ProjectSchemesPanel />
        </>
      )}
    </div>
  );
}
