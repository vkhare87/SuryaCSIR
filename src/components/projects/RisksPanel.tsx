import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import {
  fetchProjectRisks,
  saveProjectRisk,
  setProjectRiskStatus,
  type ProjectRisk,
} from '../../lib/projects/workbenchApi';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';

interface Props {
  projectId: string;
  canEdit: boolean;
}

export function RisksPanel({ projectId, canEdit }: Props) {
  const { push } = useToast();
  const [risks, setRisks] = useState<ProjectRisk[]>([]);
  const [busy, setBusy] = useState(false);

  const [kind, setKind] = useState<'RISK' | 'ISSUE'>('RISK');
  const [category, setCategory] = useState('TECHNICAL');
  const [title, setTitle] = useState('');
  const [likelihood, setLikelihood] = useState('3');
  const [impact, setImpact] = useState('3');
  const [mitigation, setMitigation] = useState('');

  const load = useCallback(async () => {
    try {
      const list = await fetchProjectRisks(projectId);
      setRisks(list.sort((a, b) => (b.likelihood * b.impact) - (a.likelihood * a.impact)));
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [projectId, push]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveProjectRisk({
        project_id: projectId,
        kind,
        title,
        category,
        likelihood: Number(likelihood),
        impact: Number(impact),
        mitigation_plan: mitigation,
      });
      setTitle('');
      setMitigation('');
      push('Risk/issue logged', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (id: string, status: string) => {
    setBusy(true);
    try {
      await setProjectRiskStatus(id, status);
      push('Status updated', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <h3 className="text-base font-[500] font-serif text-text flex items-center gap-2">
        <AlertTriangle size={16} className="text-terracotta" /> Risks &amp; Issues Register ({risks.length})
      </h3>

      {risks.length === 0 ? (
        <p className="text-xs text-text-muted">No project risks or issues logged.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {risks.map((r) => {
            const score = r.likelihood * r.impact;
            const variant = score >= 15 ? 'danger' : score >= 8 ? 'warning' : 'neutral';
            return (
              <li key={r.id} className="py-2.5 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-text">{r.title}</span>
                    <Badge variant={variant}>Score {score} ({r.likelihood}×{r.impact})</Badge>
                    <Badge variant="neutral">{r.kind}</Badge>
                    <span className="text-xs text-text-muted">{r.category}</span>
                  </div>
                  {r.mitigation_plan && <p className="text-xs text-text-muted mt-1">{r.mitigation_plan}</p>}
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant={r.status === 'CLOSED' ? 'success' : r.status === 'ESCALATED' ? 'danger' : 'info'}>{r.status}</Badge>
                  {canEdit && r.status !== 'CLOSED' && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setStatus(r.id, 'CLOSED')}>Close</Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && (
        <form onSubmit={(e) => void add(e)} className="grid grid-cols-1 sm:grid-cols-6 gap-2 pt-3 border-t border-border">
          <select value={kind} onChange={(e) => setKind(e.target.value as 'RISK' | 'ISSUE')} className={inputCls}>
            <option value="RISK">Risk</option>
            <option value="ISSUE">Issue</option>
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
            {['TECHNICAL', 'FINANCIAL', 'PROCUREMENT', 'MANPOWER', 'REGULATORY', 'CLIENT'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Describe risk / issue" className={`${inputCls} sm:col-span-2`} />
          <div className="flex gap-1.5">
            <select aria-label="Likelihood" value={likelihood} onChange={(e) => setLikelihood(e.target.value)} className={`${inputCls} font-mono`}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>L{n}</option>)}
            </select>
            <select aria-label="Impact" value={impact} onChange={(e) => setImpact(e.target.value)} className={`${inputCls} font-mono`}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>I{n}</option>)}
            </select>
          </div>
          <Button size="sm" type="submit" disabled={busy}><Plus size={14} className="mr-1" /> Log</Button>
          <input value={mitigation} onChange={(e) => setMitigation(e.target.value)} placeholder="Mitigation plan (optional)" className={`${inputCls} sm:col-span-6`} />
        </form>
      )}
    </Card>
  );
}
