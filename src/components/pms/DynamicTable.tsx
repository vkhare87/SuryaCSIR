import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';

interface Column { key: string; label: string; }

interface Props {
  columns: Column[];
  rows: Record<string, string>[];
  onChange: (rows: Record<string, string>[]) => void;
}

export function DynamicTable({ columns, rows, onChange }: Props) {
  const addRow = () => {
    const empty = Object.fromEntries(columns.map(c => [c.key, '']));
    onChange([...rows, empty]);
  };

  const updateCell = (rowIdx: number, key: string, val: string) => {
    onChange(rows.map((r, i) => i === rowIdx ? { ...r, [key]: val } : r));
  };

  const removeRow = (rowIdx: number) => {
    onChange(rows.filter((_, i) => i !== rowIdx));
  };

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-xl border border-border">
        {/* On a phone each row is a card: one full-width box under each column name. */}
        <table className="block md:table w-full text-sm">
          <thead className="hidden md:table-header-group">
            <tr className="border-b border-border bg-surface">
              {columns.map(c => (
                <th key={c.key} className="px-3 py-2 text-left font-medium text-text-muted">{c.label}</th>
              ))}
              <th className="w-10" />
            </tr>
          </thead>
          <tbody className="block md:table-row-group">
            {rows.length === 0 ? (
              <tr className="block md:table-row">
                <td colSpan={columns.length + 1} className="block md:table-cell px-3 py-4 text-center text-text-muted text-xs">
                  No entries yet
                </td>
              </tr>
            ) : rows.map((row, rowIdx) => (
              <tr key={rowIdx} className="block md:table-row p-2 md:p-0 border-b border-border last:border-0">
                {columns.map(c => (
                  <td key={c.key} className="block md:table-cell px-2 py-1">
                    <span aria-hidden className="md:hidden text-xs text-text-muted">{c.label}</span>
                    <input
                      aria-label={`${c.label}, row ${rowIdx + 1}`}
                      className="w-full bg-transparent text-text text-sm px-2 py-2 md:px-1 md:py-1 rounded border border-border md:border-0 focus:outline-none focus:ring-1 focus:ring-terracotta"
                      value={row[c.key] ?? ''}
                      onChange={e => updateCell(rowIdx, c.key, e.target.value)}
                    />
                  </td>
                ))}
                <td className="block md:table-cell px-2 py-1 md:text-center">
                  <button
                    type="button"
                    aria-label={`Remove row ${rowIdx + 1}`}
                    onClick={() => removeRow(rowIdx)}
                    className="inline-flex items-center gap-1.5 min-h-10 md:min-h-0 p-1 text-text-muted hover:text-danger transition-colors"
                  >
                    <Trash2 size={14} /> <span className="md:hidden text-xs">Remove</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button variant="ghost" size="sm" onClick={addRow}>
        <Plus size={14} className="mr-1" /> Add Row
      </Button>
    </div>
  );
}
