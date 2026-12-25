import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../contexts/ToastContext';
import { useData } from '../contexts/DataContext';
import { Card, Badge } from './ui/Cards';
import { Button } from './ui/Button';
import { DataTable } from './ui/DataTable';
import { Modal } from './ui/Modal';
import {
  EXIT_REASONS, loadEarlier, saveExit,
  type EarlierPerson, type ExitDetails, type ExitReason, type ExitTable,
} from '../lib/people/api';
import { friendlyError } from '../lib/errors';

const input = 'w-full px-3 py-2 bg-surface border border-border rounded-lg text-sm text-text focus:ring-2 focus:ring-focus-blue outline-none';
const REASONS = Object.entries(EXIT_REASONS) as [ExitReason, string][];
const today = () => new Date().toLocaleDateString('en-CA');

interface ExitModalProps {
  table: ExitTable;
  person: { id: string; name: string } & Partial<ExitDetails> & { archived_on?: string };
  onClose: () => void;
  onSaved: () => void;
}

/** Why and when a person left. The record is kept; it only leaves the current list. */
export function ExitModal({ table, person, onClose, onSaved }: ExitModalProps) {
  const [reason, setReason] = useState<ExitReason | ''>(person.exit_reason ?? '');
  const [leftOn, setLeftOn] = useState(person.left_on ?? '');
  const [note, setNote] = useState(person.exit_note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (exit: Parameters<typeof saveExit>[2]) => {
    setBusy(true);
    setError('');
    try {
      await saveExit(table, person.id, exit);
      onSaved();
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={person.archived_on ? person.name : `Mark ${person.name} as left`}>
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        void save({
          archived_on: person.archived_on || today(), exit_reason: reason || null,
          left_on: leftOn || null, exit_note: note.trim() || null,
        });
      }}>
        <label className="block text-xs font-semibold text-text-muted">Reason
          <select value={reason} onChange={(e) => setReason(e.target.value as ExitReason | '')} className={`${input} mt-1`}>
            <option value="">Not known yet</option>
            {REASONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="block text-xs font-semibold text-text-muted">Last working day
          <input type="date" value={leftOn} max={today()} onChange={(e) => setLeftOn(e.target.value)} className={`${input} mt-1`} />
        </label>
        <label className="block text-xs font-semibold text-text-muted">Note
          <textarea rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={`${input} mt-1`} />
        </label>
        {!person.archived_on && (
          <p className="text-xs text-text-muted">The record moves to Earlier staff. It is not deleted. A login, if there is one, stays open until an administrator closes it.</p>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-between gap-2 pt-2">
          {person.archived_on
            ? <Button type="button" variant="ghost" disabled={busy} onClick={() => void save(null)}>Back to current list</Button>
            : <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>}
          <Button type="submit" variant="primary" isLoading={busy}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Everyone who has left, with why and when. Open a row to fill in or correct the details. */
export function EarlierStaffPanel({ table }: { table: ExitTable }) {
  const { push } = useToast();
  const { refreshSlice } = useData();
  const [people, setPeople] = useState<EarlierPerson[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [reason, setReason] = useState<'ALL' | 'NONE' | ExitReason>('ALL');
  const [editing, setEditing] = useState<EarlierPerson | null>(null);

  const reload = useCallback(() => {
    loadEarlier(table).then(r => { setPeople(r); setError(''); }, e => setError(friendlyError(e)));
  }, [table]);
  useEffect(() => { reload(); }, [reload]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (people ?? []).filter(p =>
      (reason === 'ALL' || (p.exit_reason ?? 'NONE') === reason)
      && (!q || [p.id, p.name, p.designation, p.division, p.project, p.pi].some(v => v.toLowerCase().includes(q))));
  }, [people, search, reason]);
  const open = useMemo(() => (people ?? []).filter(p => !p.exit_reason).length, [people]);

  const columns = [
    {
      header: 'Name & Designation', value: (p: EarlierPerson) => p.name,
      cell: (p: EarlierPerson) => (
        <div>
          {table === 'staff'
            ? <Link to={`/staff/${encodeURIComponent(p.id)}`} className="font-semibold text-text hover:text-terracotta">{p.name}</Link>
            : <div className="font-semibold text-text">{p.name}</div>}
          <div className="text-xs text-text-muted mt-0.5">{p.designation || '—'}</div>
        </div>
      ),
    },
    ...(table === 'project_staff'
      ? [
          { header: 'Project', value: (p: EarlierPerson) => p.project, cell: (p: EarlierPerson) => <span className="font-mono text-xs text-text-muted">{p.project || '—'}</span> },
          { header: 'Principal Investigator', value: (p: EarlierPerson) => p.pi, cell: (p: EarlierPerson) => <span className="text-sm">{p.pi || '—'}</span> },
        ]
      : [
          { header: 'Staff ID', value: (p: EarlierPerson) => p.id, cell: (p: EarlierPerson) => <span className="font-mono text-xs text-text-muted">{p.id}</span> },
          { header: 'Division', value: (p: EarlierPerson) => p.division, cell: (p: EarlierPerson) => <Badge variant="info">{p.division || '—'}</Badge> },
        ]),
    { header: 'Joined', value: (p: EarlierPerson) => p.joined_on ?? '', cell: (p: EarlierPerson) => <span className="text-sm text-text-muted">{p.joined_on ?? '—'}</span> },
    ...(table === 'project_staff'
      ? [{ header: 'Term end', value: (p: EarlierPerson) => p.ends_on ?? '', cell: (p: EarlierPerson) => <span className="text-sm text-text-muted">{p.ends_on ?? '—'}</span> }]
      : []),
    { header: 'Left on', value: (p: EarlierPerson) => p.left_on ?? '', cell: (p: EarlierPerson) => <span className="text-sm text-text-muted">{p.left_on ?? 'Not filled'}</span> },
    {
      header: 'Reason', value: (p: EarlierPerson) => (p.exit_reason ? EXIT_REASONS[p.exit_reason] : ''),
      cell: (p: EarlierPerson) => (
        <div>
          <Badge variant={p.exit_reason ? 'neutral' : 'warning'}>{p.exit_reason ? EXIT_REASONS[p.exit_reason] : 'Not filled'}</Badge>
          {p.exit_note && <div className="text-xs text-text-muted mt-0.5">{p.exit_note}</div>}
        </div>
      ),
    },
    {
      header: 'Action',
      cell: (p: EarlierPerson) => <Button variant="ghost" size="sm" aria-label={`Update ${p.name}`} onClick={() => setEditing(p)}>Update</Button>,
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <input aria-label="Search earlier staff" placeholder="Search name, project, PI..." value={search}
          onChange={(e) => setSearch(e.target.value)} className={`${input} sm:w-64`} />
        <select aria-label="Filter by reason" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)} className={`${input} sm:w-auto`}>
          <option value="ALL">All reasons</option>
          <option value="NONE">Not filled</option>
          {REASONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        {people && <p className="text-sm text-text-muted">{people.length} on record{open > 0 ? ` · ${open} without a reason` : ''}</p>}
      </div>
      <Card className="p-0 overflow-hidden">
        {error ? <p role="alert" className="px-5 py-4 text-sm text-danger">{error}</p>
          : !people ? <p className="px-5 py-4 text-sm text-text-muted">Loading…</p>
          : people.length === 0 ? <p className="px-5 py-4 text-sm text-text-muted">Nobody is on this list yet. Use &ldquo;Mark as left&rdquo; when a person leaves.</p>
          : (
            <DataTable data={shown} columns={columns} keyExtractor={(p) => p.id} itemsPerPage={12}
              exportFileName={table === 'staff' ? 'earlier-staff' : 'earlier-project-staff'}
              className="border-0 shadow-none bg-transparent" />
          )}
      </Card>
      {editing && (
        <ExitModal table={table} person={editing} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); push('Saved', 'success'); reload(); void refreshSlice(table === 'staff' ? 'hr' : 'projects'); }} />
      )}
    </div>
  );
}
