import { useCallback, useEffect, useState } from 'react';
import { Card } from '../ui/Cards';
import {
  fetchProceedings, saveProceeding,
  type DecisionKind, type ProceedingFields,
} from '../../lib/committees/meetingLiveApi';
import type { AgendaItem } from '../../types';

interface ProceedingsEditorProps {
  meetingId: string;
  items: AgendaItem[];
  canEdit: boolean;
  locked: boolean;
}

const KINDS: DecisionKind[] = ['APPROVED', 'DEFERRED', 'NOTED', 'REJECTED', 'ACTION'];
const EMPTY: ProceedingFields = { discussionNotes: '', decisionText: '', decisionKind: 'NOTED', dissentNote: '' };
const field = 'w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs text-text disabled:opacity-70';

export function ProceedingsEditor({ meetingId, items, canEdit, locked }: ProceedingsEditorProps) {
  const [rows, setRows] = useState<Record<string, ProceedingFields>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await fetchProceedings(meetingId);
      setRows(Object.fromEntries(list.map((p) => [p.agenda_item_id, {
        discussionNotes: p.discussion_notes, decisionText: p.decision_text,
        decisionKind: p.decision_kind, dissentNote: p.dissent_note,
      }])));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load proceedings');
    }
  }, [meetingId]);

  useEffect(() => { void load(); }, [load]);

  if (items.length === 0) return null;
  const readOnly = !canEdit || locked;
  const set = (id: string, patch: Partial<ProceedingFields>) =>
    setRows((r) => ({ ...r, [id]: { ...(r[id] ?? EMPTY), ...patch } }));

  return (
    <Card className="p-4 space-y-4">
      <h3 className="text-sm font-medium text-text">Proceedings</h3>
      {locked && <p className="text-xs text-text-muted">Minutes are signed. Proceedings are read-only.</p>}
      {err && <p className="text-xs text-error-crimson">{err}</p>}
      {items.map((item) => {
        const f = rows[item.id] ?? EMPTY;
        return (
          <div key={item.id} className="space-y-2 border-t border-border pt-3 first:border-0 first:pt-0">
            <p className="text-xs font-semibold text-text">{item.sequence}. {item.title || item.description}</p>
            <textarea aria-label={`Discussion for item ${item.sequence}`} disabled={readOnly} rows={2}
              value={f.discussionNotes} onChange={(e) => set(item.id, { discussionNotes: e.target.value })}
              placeholder="Discussion" className={field} />
            <div className="flex flex-col sm:flex-row gap-2">
              <input aria-label={`Decision for item ${item.sequence}`} disabled={readOnly}
                value={f.decisionText} onChange={(e) => set(item.id, { decisionText: e.target.value })}
                placeholder="Decision" className={field} />
              <select aria-label={`Decision kind for item ${item.sequence}`} disabled={readOnly}
                value={f.decisionKind} onChange={(e) => set(item.id, { decisionKind: e.target.value as DecisionKind })}
                className="px-2 py-1.5 rounded-lg border border-border bg-background text-xs text-text">
                {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            </div>
            <input aria-label={`Dissent for item ${item.sequence}`} disabled={readOnly}
              value={f.dissentNote} onChange={(e) => set(item.id, { dissentNote: e.target.value })}
              placeholder="Dissent (optional)" className={field} />
            {!readOnly && (
              <button type="button" disabled={busy === item.id}
                onClick={async () => {
                  setBusy(item.id);
                  setErr(null);
                  try { await saveProceeding(meetingId, item.id, f); } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Failed to save');
                  } finally { setBusy(null); }
                }}
                className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-text hover:bg-surface-hover disabled:opacity-50">
                Save item {item.sequence}
              </button>
            )}
          </div>
        );
      })}
    </Card>
  );
}
