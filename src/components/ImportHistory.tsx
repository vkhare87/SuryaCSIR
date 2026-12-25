import { useMemo } from 'react';
import { Card } from './ui/Cards';
import type { ImportEvent } from '../types';

export function ImportHistory({ events }: { events: ImportEvent[] }) {
  const rows = useMemo(() => [...events].sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at)), [events]);
  if (rows.length === 0) return <p className="text-sm text-text-muted">No imports yet.</p>;
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-text-muted border-b border-border">
          <tr><th className="p-3">File type</th><th className="p-3 text-right">Rows</th><th className="p-3">Uploaded by</th><th className="p-3">When</th></tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} className="border-b border-border last:border-0">
              <td className="p-3 text-text">{e.file_type}{e.division_code ? ` · ${e.division_code}` : ''}</td>
              <td className="p-3 text-right font-mono tabular-nums text-text">{e.row_count}</td>
              <td className="p-3 text-text-muted">{e.uploaded_by_email}</td>
              <td className="p-3 text-text-muted">{new Date(e.uploaded_at).toLocaleString('en-IN')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
