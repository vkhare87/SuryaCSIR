import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { listRubricScores, scoreProposal, isRubricScore, RUBRIC_ROLES, type RubricScore } from '../../lib/proposals/rubricApi';
import { friendlyError } from '../../lib/errors';
import type { Proposal, ProposalStatus } from '../../types/proposal';

const CRITERIA = [
  { key: 'novelty', label: 'Novelty' },
  { key: 'feasibility', label: 'Feasibility' },
  { key: 'impact', label: 'Impact' },
] as const;

const SCORABLE: ProposalStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'RECOMMENDED'];

const mean =(xs: number[]) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : '—');

export function RubricPanel({ proposal }: { proposal: Pick<Proposal, 'id' | 'status' | 'piUserId' | 'createdBy' | 'coPIs'> }) {
  const proposalId = proposal.id;
  const { user } = useAuth();
  const { staff } = useData();
  const [scores, setScores] = useState<RubricScore[]>([]);
  const [form, setForm] = useState({ novelty: '', feasibility: '', impact: '', notes: '' });
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);

  const nameOf = useMemo(() => new Map(staff.filter((s) => s.user_id).map((s) => [s.user_id as string, s.Name])), [staff]);
  // Mirrors proposal_rubric_score; the RPC is the real gate.
  const canScore = useMemo(() => {
    if (!user || !user.roles.some((r) => RUBRIC_ROLES.includes(r))) return false;
    if (!SCORABLE.includes(proposal.status)) return false;
    const myStaffId = staff.find((s) => s.user_id === user.id)?.ID;
    return user.id !== proposal.piUserId && user.id !== proposal.createdBy
      && !(proposal.coPIs ?? []).some((c) => c.staffId === myStaffId);
  }, [user, staff, proposal]);

  const load = useCallback(async () => {
    try { setScores(await listRubricScores(proposalId)); setLoadError(''); }
    catch (e) { setLoadError(friendlyError(e, 'Could not load the scores')); }
  }, [proposalId]);
  useEffect(() => { void load(); }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = { novelty: Number(form.novelty), feasibility: Number(form.feasibility), impact: Number(form.impact) };
    if (![n.novelty, n.feasibility, n.impact].every(isRubricScore)) {
      setError('Scores are whole numbers from 1 to 10.');
      return;
    }
    setBusy(true); setError('');
    try {
      await scoreProposal(proposalId, { ...n, notes: form.notes.trim() });
      await load();
    } catch (err) {
      setError(friendlyError(err, 'Could not save the score'));
    } finally {
      setBusy(false);
    }
  }

  if (!canScore && scores.length === 0 && !loadError) return null;

  return (
    <Card className="p-4 space-y-3">
      <h2 className="text-sm font-medium text-text">Evaluation rubric</h2>
      {loadError ? (
        <p role="alert" className="text-sm text-danger">{loadError}</p>
      ) : scores.length === 0 ? (
        <p className="text-sm text-text-muted">No scores yet.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-text-muted">
            <tr><th className="py-1">Evaluator</th>{CRITERIA.map((c) => <th key={c.key} className="py-1 text-right">{c.label}</th>)}<th className="py-1 pl-3">Notes</th></tr>
          </thead>
          <tbody>
            {scores.map((s) => (
              <tr key={s.evaluatorUserId} className="border-t border-border">
                <td className="py-1 text-text">{nameOf.get(s.evaluatorUserId) ?? 'Evaluator'}</td>
                {CRITERIA.map((c) => <td key={c.key} className="py-1 text-right font-mono tabular-nums">{s[c.key]}</td>)}
                <td className="py-1 pl-3 text-text-muted">{s.notes}</td>
              </tr>
            ))}
            <tr className="border-t border-border font-medium">
              <td className="py-1 text-text">Mean</td>
              {CRITERIA.map((c) => <td key={c.key} className="py-1 text-right font-mono tabular-nums">{mean(scores.map((s) => s[c.key]))}</td>)}
              <td />
            </tr>
          </tbody>
        </table>
      )}
      {canScore && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          {CRITERIA.map((c) => (
            <label key={c.key} className="text-xs text-text-muted">
              {c.label}
              <input type="number" min={1} max={10} step={1} required value={form[c.key]}
                onChange={(e) => setForm({ ...form, [c.key]: e.target.value })}
                className="block w-20 px-2 py-1 rounded border border-border bg-background text-sm text-text" />
            </label>
          ))}
          <label className="flex-1 min-w-40 text-xs text-text-muted">
            Notes
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="block w-full px-2 py-1 rounded border border-border bg-background text-sm text-text" />
          </label>
          <Button size="sm" type="submit" disabled={busy}>Save my score</Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </Card>
  );
}
