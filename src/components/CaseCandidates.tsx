import { useMemo, useState, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { Button } from './ui/Button';
import { addCandidate, setCandidateStatus, type NewCandidate } from '../lib/recruitment/caseFile';
import { friendlyError } from '../lib/errors';
import type { VacancyApplication } from '../types';

const field = 'px-2 py-1 rounded-lg border border-border bg-surface text-text';
const STATUSES: VacancyApplication['status'][] = ['Received', 'Shortlisted', 'Interviewed', 'Selected', 'Rejected'];
const EMPTY: NewCandidate = { name: '', email: '', phone: '', qualifications: '' };

/** Everyone who applied to one drive: add a candidate, move a candidate on. */
export function CaseCandidates({ advtId, onChanged }: { advtId: string; onChanged: () => void }) {
  const { vacancyApplications, refreshSlice } = useData();
  const { hasPermission } = useAuth();
  const canEdit = hasPermission(['HRAdmin', 'SystemAdmin', 'MasterAdmin']);
  const [c, setC] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rows = useMemo(() => vacancyApplications.filter((a) => a.vacancyId === advtId), [vacancyApplications, advtId]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await refreshSlice('recruitment');
      onChanged();
    } catch (e) {
      setError(friendlyError(e, 'Not saved'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="md:col-span-2 border-t border-border pt-2 space-y-2">
      <p className="font-semibold text-text-muted uppercase tracking-wider">Candidates</p>
      {rows.length === 0 && <p className="text-text-muted">No candidates yet.</p>}
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 text-text">
          <span className="flex-1 min-w-40">{r.candidateName} <span className="text-text-muted">{[r.qualifications, r.email, r.phoneNumber].filter(Boolean).join(' · ')}</span></span>
          {canEdit ? (
            <select value={r.status} disabled={busy} aria-label={`Status of ${r.candidateName}`} className={field}
              onChange={(e) => { const s = e.target.value as VacancyApplication['status']; void run(() => setCandidateStatus(r.id, s)); }}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          ) : r.status}
        </div>
      ))}
      {canEdit && (
        <form className="flex flex-wrap gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); void run(async () => { await addCandidate(advtId, c); setC(EMPTY); }); }}>
          <input required aria-label="Candidate name" placeholder="Name" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} className={field} />
          <input type="email" aria-label="Candidate email" placeholder="Email" value={c.email} onChange={(e) => setC({ ...c, email: e.target.value })} className={field} />
          <input aria-label="Candidate phone" placeholder="Phone" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} className={field} />
          <input aria-label="Candidate qualifications" placeholder="Qualifications" value={c.qualifications} onChange={(e) => setC({ ...c, qualifications: e.target.value })} className={field} />
          <Button type="submit" size="sm" disabled={busy}>Add candidate</Button>
        </form>
      )}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </section>
  );
}
