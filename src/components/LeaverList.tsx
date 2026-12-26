import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Card, Badge } from './ui/Cards';
import { GroupChips, Pager, usePager } from './ui/Pager';
import { loadHandover, loadLeavers, type HandoverItem, type HandoverKind, type LeaverRow } from '../lib/people/api';
import { friendlyError } from '../lib/errors';

const KIND_LABEL: Record<HandoverKind, string> = {
  INSTRUMENT: 'Instrument',
  PROJECT: 'Project as PI',
  STUDENT: 'PhD student',
  ACTION_ITEM: 'Action item',
  COMMITTEE: 'Committee seat',
  PROPOSAL: 'Proposal',
  TICKET: 'Helpdesk ticket',
  STEWARD: 'Data steward',
};

const NO_DUES: Record<LeaverRow['no_dues'], { label: string; variant: 'success' | 'warning' | 'neutral' }> = {
  CLEARED: { label: 'No-dues cleared', variant: 'success' },
  IN_PROGRESS: { label: 'No-dues in progress', variant: 'warning' },
  NOT_STARTED: { label: 'No-dues not started', variant: 'warning' },
  NO_LOGIN: { label: 'No-dues on paper', variant: 'neutral' },
};

function noDuesLine(r: LeaverRow): string {
  switch (r.no_dues) {
    case 'CLEARED': return 'All six desks have signed.';
    case 'IN_PROGRESS': return `Still to sign: ${r.desks_pending.join(', ')}.`;
    case 'NOT_STARTED': return 'The person starts it on the Desk page, under Services.';
    case 'NO_LOGIN': return 'No login is linked to this person, so SURYA cannot track it. Use the paper form.';
  }
}

function Handover({ staffId }: { staffId: string }) {
  const [items, setItems] = useState<HandoverItem[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    loadHandover(staffId).then(r => { if (live) setItems(r); }, e => { if (live) setError(friendlyError(e)); });
    return () => { live = false; };
  }, [staffId]);

  if (error) return <p role="alert" className="text-sm text-danger px-5 py-3">{error}</p>;
  if (!items) return <p className="text-sm text-text-muted px-5 py-3">Loading…</p>;
  if (items.length === 0) return <p className="text-sm text-text-muted px-5 py-3">Nothing on record to hand over.</p>;
  return (
    <ul className="px-5 pb-3 space-y-1 text-sm">
      {items.map(i => (
        <li key={i.kind + i.ref} className="flex items-center gap-2 flex-wrap">
          <Badge variant="neutral">{KIND_LABEL[i.kind] ?? i.kind}</Badge>
          <Link to={i.link} className="text-text hover:text-terracotta">{i.label}</Link>
          {i.due && <span className="text-xs text-text-muted font-mono">{i.due}</span>}
        </li>
      ))}
    </ul>
  );
}

/** People leaving within the window and, on click, what each one holds. */
export function LeaverList() {
  const [months, setMonths] = useState(12);
  const [rows, setRows] = useState<LeaverRow[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    let live = true;
    setRows(null);
    loadLeavers(months).then(r => { if (live) { setRows(r); setError(''); } }, e => { if (live) setError(friendlyError(e)); });
    return () => { live = false; };
  }, [months]);

  const reasons = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) m.set(r.reason, (m.get(r.reason) ?? 0) + 1);
    return [...m.entries()].map(([id, count]) => ({ id, label: id, count }));
  }, [rows]);
  // A shorter window may not hold the chosen reason.
  const picked = reasons.some(r => r.id === reason) ? reason : '';
  const shown = useMemo(() => (rows ?? []).filter(r => !picked || r.reason === picked), [rows, picked]);
  const { rows: page, pager } = usePager(shown, 10, `${months}|${picked}`);

  return (
    <Card className="p-0 overflow-hidden">
      <div className="px-5 py-3 border-b border-border flex items-center gap-3">
        <div className="flex-1">
          <h2 className="text-base font-[500] text-text font-serif">Leaving soon — checklist</h2>
          <p className="text-xs text-text-muted">Retirements, dated transfers and contract ends. Open a row to see what is left to do.</p>
        </div>
        <select aria-label="Months ahead" value={months} onChange={e => setMonths(Number(e.target.value))}
          className="rounded-lg border border-border bg-surface px-2 py-1 text-sm text-text">
          {[6, 12, 24].map(m => <option key={m} value={m}>Next {m} months</option>)}
        </select>
      </div>
      {error && <p role="alert" className="px-5 py-3 text-sm text-danger">{error}</p>}
      {!error && !rows && <p className="px-5 py-3 text-sm text-text-muted">Loading…</p>}
      {rows?.length === 0 && <p className="px-5 py-3 text-sm text-text-muted">Nobody leaves in this window.</p>}
      {reasons.length > 1 && (
        <GroupChips label="Reason" className="px-5 py-2.5 border-b border-border" value={picked} onChange={setReason}
          chips={[{ id: '', label: 'All', count: rows?.length }, ...reasons]} />
      )}
      <ul className="divide-y divide-border">
        {page.map(r => {
          const isOpen = open === r.ref;
          return (
            <li key={r.ref}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.ref)}
                className="w-full px-5 py-2.5 flex flex-wrap items-center gap-3 text-left hover:bg-surface-hover transition-colors">
                {isOpen ? <ChevronDown size={14} className="text-text-muted" /> : <ChevronRight size={14} className="text-text-muted" />}
                <span className="flex-1 min-w-0 text-sm text-text truncate">
                  {r.name}<span className="text-text-muted">{r.designation ? ` · ${r.designation}` : ''}{r.division ? ` · ${r.division}` : ''}</span>
                </span>
                <span className="text-xs text-text-muted">{r.reason}</span>
                <span className="text-xs font-mono tabular-nums text-text">{r.leaving_on}</span>
                <Badge variant={r.items === 0 ? 'success' : r.items ? 'warning' : 'neutral'}>
                  {r.items === null ? 'Check by hand' : `${r.items} to hand over`}
                </Badge>
                <Badge variant={NO_DUES[r.no_dues].variant}>{NO_DUES[r.no_dues].label}</Badge>
              </button>
              {isOpen && (
                <>
                  <p className="px-5 pb-1 text-sm text-text-muted">{noDuesLine(r)}</p>
                  {r.staff_id ? (
                    <>
                      <p className="px-5 pb-1 text-xs"><Link to={`/staff/${encodeURIComponent(r.staff_id)}`} className="text-iron-gall hover:underline">Open profile</Link></p>
                      <Handover staffId={r.staff_id} />
                    </>
                  ) : (
                    <p className="px-5 pb-3 text-sm text-text-muted">Contract and project staff have no staff record here. Ask the division what the person holds.</p>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      <Pager pager={pager} label="leaving soon" className="px-5 py-2 border-t border-border" />
    </Card>
  );
}
