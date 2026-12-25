import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { Card } from './ui/Cards';
import { useData } from '../contexts/DataContext';
import { listConfirmedTags, loadTerms, type ExpertiseTerm, type StaffTag } from '../lib/expertise/api';
import { expertiseCoverage } from '../lib/home/stage6';
import { rowsToCsv, downloadCsv } from '../utils/csv';

const SHADES = ['', 'bg-terracotta/10', 'bg-terracotta/25', 'bg-terracotta/45', 'bg-terracotta/70'];

/** Divisions × the most-tagged expertise terms; the number is in each cell, the shade only repeats it. */
export function ExpertiseHeatmap() {
  const { staff } = useData();
  const [tags, setTags] = useState<StaffTag[]>([]);
  const [terms, setTerms] = useState<ExpertiseTerm[]>([]);

  useEffect(() => {
    let live = true;
    Promise.all([listConfirmedTags(), loadTerms()])
      .then(([t, x]) => { if (live) { setTags(t); setTerms(x); } })
      .catch((e) => console.error('Expertise heatmap failed', e));
    return () => { live = false; };
  }, []);

  const cov = useMemo(() => expertiseCoverage(staff, tags, terms), [staff, tags, terms]);
  const max = useMemo(() => Math.max(1, ...cov.rows.flatMap((r) => r.counts)), [cov]);

  const exportCsv = () => downloadCsv(
    `expertise-by-division-${new Date().toISOString().slice(0, 10)}.csv`,
    rowsToCsv(['Division', ...cov.terms], cov.rows.map((r) => [r.division, ...r.counts])),
  );

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">Expertise by division</h2>
        {cov.rows.length > 0 && (
          <button type="button" onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface text-xs text-text hover:bg-surface-hover">
            <Download size={13} /> Export CSV
          </button>
        )}
      </div>
      {cov.rows.length === 0 ? (
        <p className="text-sm text-text-muted">No confirmed expertise tags yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="text-xs">
            <thead>
              <tr>
                <th className="p-1 text-left text-text-muted">Division</th>
                {cov.terms.map((t) => <th key={t} className="p-1 text-text-muted font-medium max-w-24 truncate" title={t}>{t}</th>)}
              </tr>
            </thead>
            <tbody>
              {cov.rows.map((r) => (
                <tr key={r.division}>
                  <th scope="row" className="p-1 text-left font-medium text-text">{r.division}</th>
                  {r.counts.map((n, i) => (
                    <td key={cov.terms[i]} className={`p-1 w-12 text-center font-mono tabular-nums text-text border border-border ${SHADES[n === 0 ? 0 : Math.ceil((4 * n) / max)]}`}>
                      {n || ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
