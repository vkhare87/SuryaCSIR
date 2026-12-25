import { useEffect, useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { Card } from '../ui/Cards';
import { canVerify, fetchTraceRows, promoteVerified, type TraceRow } from '../../lib/rag/trace';
import { friendlyError } from '../../lib/errors';

const plus90 = () => new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);

/** 7.2: how each recent answer was made (route, function, params, nodes read, refusal), and
 * "Verify" to serve a checked answer to the same question until a chosen date. */
export function AnswerTraceCard() {
  const [rows, setRows] = useState<TraceRow[] | null>(null);
  const [until, setUntil] = useState(plus90);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    fetchTraceRows().then(setRows, (e) => setMsg(friendlyError(e)));
  }, []);

  const verify = async (r: TraceRow) => {
    setMsg('');
    try {
      await promoteVerified(r.id, until);
      setMsg(`Verified until ${until}: "${r.question}"`);
      setRows((prev) => prev && prev.map((x) => (x.id === r.id ? { ...x, route: 'verified' } : x)));
    } catch (e) { setMsg(friendlyError(e)); }
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-medium text-text">Recent answers — how each was made</div>
          <div className="text-xs text-text-muted">Route, function and parameters, index nodes read, and why an answer was refused.</div>
        </div>
        <label className="text-xs text-text-muted flex items-center gap-1.5">
          Verified until
          <input type="date" value={until} onChange={(e) => setUntil(e.target.value)}
            className="px-1.5 py-0.5 rounded border border-border bg-surface text-text" />
        </label>
      </div>
      {msg && <p className="text-xs text-text-muted">{msg}</p>}
      {!rows ? !msg && <p className="text-xs text-text-muted">Loading…</p> : rows.length === 0 ? (
        <p className="text-xs text-text-muted">No answers logged yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="py-2 space-y-1 text-xs">
              <div className="flex items-start justify-between gap-2">
                <span className="text-text font-medium min-w-0">{r.question}</span>
                {r.route === 'verified' ? (
                  <span className="flex items-center gap-1 text-archive-green shrink-0"><BadgeCheck size={13} /> verified</span>
                ) : canVerify(r) && (
                  <button type="button" onClick={() => void verify(r)}
                    className="rounded border border-border px-2 py-0.5 text-text-muted hover:bg-surface-hover hover:text-text shrink-0">
                    Verify
                  </button>
                )}
              </div>
              <div className="font-mono text-text-muted break-words">
                {r.route ?? r.mode}
                {r.functionName && ` · ${r.functionName}(${r.functionParams ? JSON.stringify(r.functionParams) : ''})`}
                {r.docNodes.length > 0 && ` · nodes: ${r.docNodes.map((n) => `${n.node_title} p${n.page_start}`).join('; ')}`}
                {r.refusalReason && <span className="text-danger"> · refused: {r.refusalReason}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
