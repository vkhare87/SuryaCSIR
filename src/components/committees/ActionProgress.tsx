import { useCallback, useEffect, useState } from 'react';
import { addActionUpdate, listActionUpdates, verifyAction, type ActionUpdateRow } from '../../lib/committees/actionsApi';
import type { ActionItem } from '../../types';

interface ActionProgressProps {
  action: ActionItem;
  canUpdate: boolean;
  canVerify: boolean;
  onChanged: () => Promise<void> | void;
}

const btn = 'px-2.5 py-1 rounded border border-border text-xs text-text hover:bg-surface-hover disabled:opacity-50';

/** Progress log for one action; the assignee adds notes or marks it done, runners verify. */
export function ActionProgress({ action, canUpdate, canVerify, onChanged }: ActionProgressProps) {
  const [log, setLog] = useState<ActionUpdateRow[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setLog(await listActionUpdates(action.id)); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to load'); }
  }, [action.id]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try { await fn(); setNote(''); await load(); await onChanged(); } catch (e) { setErr(e instanceof Error ? e.message : 'Action failed'); } finally { setBusy(false); }
  };

  const open = !['Verified', 'Dropped'].includes(action.status);
  return (
    <div className="mt-2 space-y-2 text-xs">
      {err && <p className="text-error-crimson">{err}</p>}
      {log.length === 0 ? <p className="text-text-muted">No progress logged.</p> : (
        <ul className="space-y-1">
          {log.map((u) => (
            <li key={u.id}><span className="font-mono text-text-muted">{new Date(u.created_at).toLocaleDateString('en-IN')}</span> {u.note}</li>
          ))}
        </ul>
      )}
      {canUpdate && open && (
        <div className="flex flex-wrap gap-2">
          <input aria-label="Progress note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Progress note…"
            className="flex-1 px-2 py-1 rounded border border-border bg-background text-xs text-text" />
          <button type="button" className={btn} disabled={busy || !note.trim()} onClick={() => run(() => addActionUpdate(action.id, note.trim()))}>Log</button>
          <button type="button" className={btn} disabled={busy || !note.trim() || action.status === 'Completed'}
            onClick={() => run(() => addActionUpdate(action.id, note.trim(), true))}>Mark done</button>
        </div>
      )}
      {canVerify && action.status === 'Completed' && (
        <button type="button" className={btn} disabled={busy} onClick={() => run(() => verifyAction(action.id))}>Verify</button>
      )}
    </div>
  );
}
