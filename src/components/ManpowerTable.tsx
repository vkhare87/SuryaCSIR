import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../contexts/DataContext';
import { useFeatureControls } from '../contexts/FeatureControlContext';
import { manpowerByDivision, type Manpower } from '../lib/divisions/manpower';
import { ChartCard } from './viz/ChartCard';

type Kind = 'people' | 'project' | 'phd' | 'contract' | 'total';

/** Everyone in every division, by kind of appointment. */
export function ManpowerTable() {
  const { divisions, staff, projectStaff, phDStudents, contractStaff } = useData();
  const { canAccess } = useFeatureControls();
  const columns: { id: Kind; label: string }[] = [
    { id: 'people', label: 'Regular staff' },
    ...(canAccess('/staff/project') ? [{ id: 'project' as const, label: 'Project staff' }] : []),
    ...(canAccess('/phd') ? [{ id: 'phd' as const, label: 'PhD scholars' }] : []),
    ...(canAccess('/staff/contract') ? [{ id: 'contract' as const, label: 'Contract staff' }] : []),
    { id: 'total', label: 'Total' },
  ];
  const rows = useMemo(() => {
    const known = new Set(divisions.map(d => d.divCode));
    return [...manpowerByDivision({ staff, projectStaff, phDStudents, contractStaff })]
      .map(([code, m]) => ({ code, known: known.has(code), m }))
      .sort((a, b) => Number(b.known) - Number(a.known) || b.m.total - a.m.total);
  }, [divisions, staff, projectStaff, phDStudents, contractStaff]);
  const sum = (k: keyof Manpower) => rows.reduce((n, r) => n + r.m[k], 0);
  const both = sum('both');
  const cell = 'px-3 py-2 text-right font-mono tabular-nums';

  return (
    <ChartCard title="Manpower" subtitle="everyone who works in each division now" className="lg:col-span-2" bodyClassName="min-h-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs font-semibold text-text-muted">
              <th className="px-3 py-2 text-left">Division</th>
              {columns.map(c => <th key={c.id} className="px-3 py-2 text-right">{c.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(({ code, known, m }) => (
              <tr key={code}>
                <td className="px-3 py-2 font-mono text-xs font-semibold text-text">
                  {known ? <Link to={`/divisions?div=${encodeURIComponent(code)}`} className="hover:text-terracotta hover:underline">{code}</Link> : code ? `${code} (not a division)` : 'Not set'}
                </td>
                {columns.map(c => <td key={c.id} className={`${cell} ${c.id === 'total' ? 'font-semibold text-text' : m[c.id] ? 'text-text' : 'text-text-muted'}`}>{m[c.id]}</td>)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border font-semibold text-text">
              <td className="px-3 py-2">All</td>
              {columns.map(c => <td key={c.id} className={cell}>{sum(c.id)}</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
      {both > 0 && <p className="mt-3 text-xs text-text-muted">{both} PhD scholars also work in the same division as staff. The total counts each of them one time.</p>}
    </ChartCard>
  );
}
