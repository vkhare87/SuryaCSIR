import { useCallback, useEffect, useState } from 'react';
import { Card } from '../ui/Cards';
import { decideRefreshments, fetchRefreshmentRequests, type RefreshmentRequest } from '../../lib/desk/servicesApi';
import { friendlyError } from '../../lib/errors';

const btn = 'px-2 py-0.5 rounded border border-border text-xs';

/** Refreshments desk: tea and meals asked for with a meeting. */
export function RefreshmentsPanel() {
  const [rows, setRows] = useState<RefreshmentRequest[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setRows(await fetchRefreshmentRequests()); } catch (e) { setErr(friendlyError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const decide = async (id: string, status: 'APPROVED' | 'SERVED' | 'CANCELLED') => {
    setBusy(true);
    setErr('');
    try { await decideRefreshments(id, status); await load(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <Card className="p-4 space-y-2">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Refreshments queue</h2>
      {err && <p role="alert" className="text-xs text-error-crimson">{err}</p>}
      {rows.length === 0 ? !err && <p className="text-xs text-text-muted">No open requests.</p> : rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 text-xs text-text">
          <span className="flex-1">
            {r.meetings ? `${r.meetings.meeting_date} · ${r.meetings.title}${r.meetings.venue ? ` · ${r.meetings.venue}` : ''}` : 'Meeting'}
            {' · '}{r.items} for {r.headcount}
          </span>
          {r.status === 'REQUESTED'
            ? <button type="button" disabled={busy} onClick={() => void decide(r.id, 'APPROVED')} className={`${btn} text-archive-green`}>Approve</button>
            : <button type="button" disabled={busy} onClick={() => void decide(r.id, 'SERVED')} className={`${btn} text-archive-green`}>Served</button>}
          <button type="button" disabled={busy} onClick={() => void decide(r.id, 'CANCELLED')} className={`${btn} text-error-crimson`}>{r.status === 'REQUESTED' ? 'Refuse' : 'Cancel'}</button>
        </div>
      ))}
    </Card>
  );
}
