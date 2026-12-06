import { useEffect, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { useHome } from '../../../contexts/HomeContext';
import { REPORT_INPUT_DONE, fetchMyOpenInputs, markInputDone } from '../../../lib/home/leadersApi';

type OpenInput = Awaited<ReturnType<typeof fetchMyOpenInputs>>[number];

/** The division report inputs the head is waiting on from me. */
export function ReportInputsBlock() {
  const { ownStaffId } = useHome();
  const [rows, setRows] = useState<OpenInput[]>([]);

  const load = () => (ownStaffId ? fetchMyOpenInputs(ownStaffId) : Promise.resolve([])).then(setRows, () => setRows([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the staff id changes
  useEffect(() => { void load(); }, [ownStaffId]);

  if (rows.length === 0) return null;
  return (
    <section aria-label="Report inputs" className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <FileSpreadsheet size={13} /> Division report inputs
      </h2>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.report_id} className="flex items-center justify-between gap-2 text-xs">
            <span className="text-text truncate">
              {/* ponytail: staff cannot read division_reports, only their own input row */}
              {r.report ? `${r.report.division_code} ${r.report.kind.toLowerCase()} report` : 'Division report'}
              {r.report?.due_on && <span className="font-mono text-text-muted"> · by {r.report.due_on}</span>}
            </span>
            <button type="button" onClick={() => void markInputDone(r.report_id).then(() => { window.dispatchEvent(new Event(REPORT_INPUT_DONE)); return load(); }, () => undefined)}
              className="px-2 py-0.5 rounded border border-border text-archive-green shrink-0">I sent mine</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
