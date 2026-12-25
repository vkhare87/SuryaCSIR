import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, Badge } from '../ui/Cards';
import {
  changeMembers, dissolveCommittee, fetchConstitution, upsertExternalMember,
  type CommitteeEventRow, type ExternalMemberRow, type MembershipRow, type Seat, type TermRow,
} from '../../lib/committees/constitutionApi';
import type { StaffMember } from '../../types';

const SEATS: Seat[] = ['CHAIRPERSON', 'MEMBER_SECRETARY', 'CONVENER', 'MEMBER', 'EXTERNAL_EXPERT', 'NOMINEE', 'INVITEE'];
const btn = 'px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover disabled:opacity-50';
const input = 'px-2 py-1.5 rounded-lg border border-border bg-background text-xs text-text';

function useConstitution(committeeId: string) {
  const [data, setData] = useState<{ terms: TermRow[]; memberships: MembershipRow[]; externals: ExternalMemberRow[]; events: CommitteeEventRow[] }>(
    { terms: [], memberships: [], externals: [], events: [] });
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setData(await fetchConstitution(committeeId)); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to load'); }
  }, [committeeId]);
  useEffect(() => { void load(); }, [load]);
  return { ...data, err, setErr, load };
}

interface MembersProps {
  committeeId: string;
  active: boolean;
  staff: StaffMember[];
  canManage: boolean;
  onReconstitute: () => void;
  onChanged: () => Promise<void>;
}

export function CommitteeMembersTab({ committeeId, active, staff, canManage, onReconstitute, onChanged }: MembersProps) {
  const { terms, memberships, externals, err, setErr, load } = useConstitution(committeeId);
  const [ending, setEnding] = useState<string[]>([]);
  const [addWho, setAddWho] = useState('');
  const [addSeat, setAddSeat] = useState<Seat>('MEMBER');
  const [reason, setReason] = useState('');
  const [ext, setExt] = useState({ name: '', organisation: '', designation: '', email: '' });
  const [orderRef, setOrderRef] = useState('');
  const [busy, setBusy] = useState(false);

  const current = terms.find((t) => t.status === 'ACTIVE') ?? null;
  const nameOf = useCallback((m: MembershipRow) => m.staff_id
    ? staff.find((s) => s.ID === m.staff_id)?.Name ?? m.staff_id
    : externals.find((x) => x.id === m.external_member_id)?.name ?? 'External member', [staff, externals]);
  const seats = useMemo(() => memberships.filter((m) => current && m.term_id === current.id && !m.to_on), [memberships, current]);
  const sortedStaff = useMemo(() => [...staff].sort((a, b) => a.Name.localeCompare(b.Name)), [staff]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try { await fn(); await load(); await onChanged(); } catch (e) { setErr(e instanceof Error ? e.message : 'Action failed'); } finally { setBusy(false); }
  };

  const applyChange = () => run(async () => {
    const add = addWho ? [addWho.startsWith('ext:')
      ? { external_member_id: addWho.slice(4), seat: addSeat }
      : { staff_id: addWho, seat: addSeat }] : [];
    await changeMembers(committeeId, add, ending, reason.trim());
    setEnding([]); setAddWho(''); setReason('');
  });

  return (
    <div className="space-y-4">
      {err && <p className="text-xs text-error-crimson">{err}</p>}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-text">Current seats</h3>
          {current && <Badge variant="info">Term {current.term_no} from {current.from_on}</Badge>}
          {current?.order_ref && <span className="text-xs text-text-muted">Order {current.order_ref}</span>}
          <div className="flex-1" />
          {canManage && active && <button type="button" className={btn} onClick={onReconstitute}>Reconstitute</button>}
        </div>
        {seats.length === 0 && <p className="text-xs text-text-muted">No current seats.</p>}
        <ul className="divide-y divide-border">
          {seats.map((m) => (
            <li key={m.id} className="py-2 flex items-center justify-between gap-2 text-xs">
              <span className="text-text">{nameOf(m)} <span className="ml-2 font-mono text-[11px] text-text-muted">{m.seat}</span></span>
              {canManage && active && (
                <label className="flex items-center gap-1 text-text-muted">
                  <input type="checkbox" checked={ending.includes(m.id)}
                    onChange={(e) => setEnding((cur) => e.target.checked ? [...cur, m.id] : cur.filter((x) => x !== m.id))} />
                  End seat
                </label>
              )}
            </li>
          ))}
        </ul>
        {canManage && active && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <select aria-label="Add person" value={addWho} onChange={(e) => setAddWho(e.target.value)} className={input}>
              <option value="">Add nobody</option>
              {sortedStaff.map((s) => <option key={s.ID} value={s.ID}>{s.Name}</option>)}
              {externals.map((x) => <option key={x.id} value={`ext:${x.id}`}>{x.name} (external)</option>)}
            </select>
            <select aria-label="Seat" value={addSeat} onChange={(e) => setAddSeat(e.target.value as Seat)} className={input}>
              {SEATS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <input aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason / order ref." className={`${input} flex-1`} />
            <button type="button" className={btn} disabled={busy || !reason.trim() || (!addWho && ending.length === 0)} onClick={applyChange}>
              Apply change
            </button>
          </div>
        )}
      </Card>

      <Card className="p-4 space-y-2">
        <h3 className="text-sm font-medium text-text">Terms</h3>
        <ul className="text-xs space-y-2">
          {terms.map((t) => (
            <li key={t.id}>
              <span className="font-medium text-text">Term {t.term_no}</span>
              <span className="text-text-muted"> · {t.from_on} – {t.to_on ?? 'open'} · {t.status}{t.order_ref ? ` · ${t.order_ref}` : ''}</span>
              {t.status !== 'ACTIVE' && (
                <span className="block text-text-muted">
                  {memberships.filter((m) => m.term_id === t.id).map((m) => `${nameOf(m)} (${m.seat})`).join(', ') || 'No seats recorded'}
                </span>
              )}
            </li>
          ))}
        </ul>
      </Card>

      {canManage && (
        <Card className="p-4 space-y-2">
          <h3 className="text-sm font-medium text-text">External members</h3>
          <ul className="text-xs text-text-muted">
            {externals.map((x) => <li key={x.id}>{x.name}{x.designation ? `, ${x.designation}` : ''}{x.organisation ? `, ${x.organisation}` : ''}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            {(['name', 'designation', 'organisation', 'email'] as const).map((k) => (
              <input key={k} aria-label={`External ${k}`} placeholder={k[0].toUpperCase() + k.slice(1)} value={ext[k]}
                onChange={(e) => setExt({ ...ext, [k]: e.target.value })} className={input} />
            ))}
            <button type="button" className={btn} disabled={busy || !ext.name.trim()}
              onClick={() => run(async () => { await upsertExternalMember(ext); setExt({ name: '', organisation: '', designation: '', email: '' }); })}>
              Add external member
            </button>
          </div>
        </Card>
      )}

      {canManage && active && (
        <Card className="p-4 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-text mr-2">Dissolve committee</h3>
          <input aria-label="Dissolution order" value={orderRef} onChange={(e) => setOrderRef(e.target.value)} placeholder="Office order ref." className={input} />
          <button type="button" disabled={busy || !orderRef.trim()}
            onClick={() => window.confirm('Dissolve this committee? All seats end today.') && run(() => dissolveCommittee(committeeId, orderRef.trim()))}
            className="px-3 py-1.5 rounded-lg border border-danger/30 text-xs font-medium text-error-crimson hover:bg-badge-danger-bg disabled:opacity-50">
            Dissolve
          </button>
        </Card>
      )}
    </div>
  );
}

const EVENT_LABEL: Record<string, string> = {
  CONSTITUTED: 'Constituted', RECONSTITUTED: 'Reconstituted', MEMBERS_CHANGED: 'Members changed',
  DISSOLVED: 'Dissolved', MEETING_SCHEDULED: 'Meeting scheduled',
};

export function CommitteeTimelineTab({ committeeId }: { committeeId: string }) {
  const { events, err } = useConstitution(committeeId);
  return (
    <Card className="p-4 space-y-2">
      {err && <p className="text-xs text-error-crimson">{err}</p>}
      {events.length === 0 && <p className="text-xs text-text-muted">No events yet.</p>}
      <ol className="text-xs space-y-2">
        {events.map((e) => (
          <li key={e.id} className="flex gap-3">
            <span className="font-mono tabular-nums text-text-muted shrink-0">{new Date(e.created_at).toLocaleDateString('en-IN')}</span>
            <span className="text-text">{EVENT_LABEL[e.event_type] ?? e.event_type}{e.summary ? ` — ${e.summary}` : ''}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
