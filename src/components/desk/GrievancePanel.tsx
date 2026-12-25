import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { fetchGrievances, updateGrievance, type GrievanceRow } from '../../lib/home/roleHomesApi';

/** Grievance desk inbox. The database hides any grievance that names the reviewer. */
export function GrievancePanel() {
  const [rows, setRows] = useState<GrievanceRow[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  const load = () => fetchGrievances().then(setRows, () => setRows([]));
  useEffect(() => { void load(); }, []);

  const act = async (id: string, status: 'IN_REVIEW' | 'RESOLVED') => {
    setError('');
    try { await updateGrievance(id, status, notes[id] ?? ''); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
  };

  return (
    <section aria-label="Grievance desk" className="rounded-xl border border-border bg-surface p-4 space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <ShieldCheck size={13} /> Grievance desk
      </h2>
      {error && <p className="text-xs text-danger">{error}</p>}
      {rows.length === 0 ? (
        <p className="text-xs text-text-muted">No grievances for you to review.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((g) => (
            <li key={g.id} className="py-2 space-y-1.5 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-text">{g.summary}</span>
                <span className="font-mono text-text-muted shrink-0">{g.category} · {g.status.toLowerCase().replace('_', ' ')}</span>
              </div>
              {g.status === 'RESOLVED' ? (
                <p className="text-text-muted">Resolved: {g.resolution}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <input value={notes[g.id] ?? ''} onChange={(e) => setNotes({ ...notes, [g.id]: e.target.value })}
                    placeholder="How was it resolved?" aria-label="Resolution"
                    className="flex-1 min-w-40 px-2 py-1 rounded-lg border border-border bg-surface text-text" />
                  {g.status === 'OPEN' && (
                    <button type="button" onClick={() => void act(g.id, 'IN_REVIEW')}
                      className="px-2 py-0.5 rounded border border-border text-text">Take up</button>
                  )}
                  <button type="button" disabled={!(notes[g.id] ?? '').trim()} onClick={() => void act(g.id, 'RESOLVED')}
                    className="px-2 py-0.5 rounded border border-border text-archive-green disabled:opacity-50">Resolve</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
