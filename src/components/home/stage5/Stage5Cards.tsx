import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, FileSpreadsheet, Send } from 'lucide-react';
import { Card } from '../../ui/Cards';
import { Pager, usePager } from '../../ui/Pager';
import {
  assembleDivisionReport,
  fetchDirectorWatch,
  fetchDivisionReports,
  sendDivisionReport,
  type DirectorWatchRow,
  type DivisionReportRow,
} from '../../../lib/home/stage5Api';
import { REPORT_INPUT_DONE, fetchReportInputs, nudgeReport, type ReportInput } from '../../../lib/home/leadersApi';
import { downloadLetter } from '../../../lib/pdf/downloadLetter';

export function DivisionUpwardReportCard({ divisionCode, todayIso }: { divisionCode: string; todayIso: string }) {
  const [reports, setReports] = useState<DivisionReportRow[]>([]);
  const [inputs, setInputs] = useState<ReportInput[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    if (!divisionCode) return;
    try {
      const r = await fetchDivisionReports(divisionCode);
      setReports(r);
      setInputs(await fetchReportInputs(r.map((x) => x.id)));
    } catch {
      // ignore offline
    }
  }, [divisionCode]);

  useEffect(() => {
    void load();
    const onDone = () => { void load(); };
    window.addEventListener(REPORT_INPUT_DONE, onDone);
    return () => window.removeEventListener(REPORT_INPUT_DONE, onDone);
  }, [load]);

  if (!divisionCode) return null;

  return (
    <Card className="p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <FileSpreadsheet size={13} /> Division Upward Reports (HH4)
        </h2>
        <div className="flex items-center gap-2">
          <Link to="/desk" className="text-xs text-text-muted hover:text-text hover:underline">
            Operations Desk
          </Link>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const [y, m] = todayIso.split('-').map(Number);
                const from = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
                await assembleDivisionReport(divisionCode, 'MONTHLY', from, todayIso);
                await load();
              } finally {
                setBusy(false);
              }
            }}
            className="px-2.5 py-1 rounded border border-border text-xs text-text hover:bg-surface-hover"
          >
            Assemble monthly draft
          </button>
        </div>
      </div>
      {msg && <p className="text-xs text-text-muted">{msg}</p>}
      {reports.length === 0 ? (
        <p className="text-xs text-text-muted">No upward reports assembled yet for {divisionCode}.</p>
      ) : (
        <ul className="space-y-2 text-xs">
          {reports.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 border-b border-border pb-2 last:border-0 last:pb-0">
              <span>
                <span className="font-mono text-text-muted mr-2">{r.kind}</span>
                {r.period_from} → {r.period_to} · <span className="font-mono">{r.status}</span>
                {(() => {
                  const mine = inputs.filter((i) => i.report_id === r.id);
                  return mine.length > 0 && (
                    <span className="font-mono text-text-muted"> · {mine.filter((i) => i.received_at).length} of {mine.length} inputs in</span>
                  );
                })()}
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
              <button type="button" onClick={() => void downloadLetter({
                recordNo: `${r.division_code}-${r.kind}-${r.period_to}`, date: todayIso, title: `Division ${r.division_code} ${r.kind.toLowerCase()} report`,
                body: r.body_markdown, verifyCode: null,
              })} className="px-2 py-0.5 rounded border border-border text-[11px] text-text">PDF</button>
              {r.status === 'DRAFT' && inputs.some((i) => i.report_id === r.id && !i.received_at) && (
                <button type="button" disabled={busy} onClick={async () => {
                  setMsg('');
                  try { const n = await nudgeReport(r.id); setMsg(n > 0 ? `Nudged ${n} people.` : 'Everyone was already nudged today.'); }
                  catch (e) { setMsg(e instanceof Error ? e.message : 'Could not nudge'); }
                }} className="px-2 py-0.5 rounded border border-border text-[11px] text-text">Nudge</button>
              )}
              {r.status === 'DRAFT' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await sendDivisionReport(r.id);
                      await load();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-terracotta text-ivory text-[11px] font-semibold"
                >
                  <Send size={11} /> Send
                </button>
              )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function DirectorWatchCard() {
  const [items, setItems] = useState<DirectorWatchRow[]>([]);

  useEffect(() => {
    fetchDirectorWatch().then(setItems).catch(() => {});
  }, []);
  const { rows, pager } = usePager(items, 6);

  return (
    <Card className="p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
          <Eye size={13} /> Critical Briefing &amp; Watch List (DH13)
        </h2>
        <Link to="/desk" className="text-xs text-text-muted hover:text-text hover:underline">
          HQ &amp; Operations Desk
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="text-xs text-text-muted">No active Director watch items pinned.</p>
      ) : (
        <ul className="space-y-1.5 text-xs">
          {rows.map((w) => (
            <li key={w.id} className="flex items-baseline justify-between gap-2 border-b border-border pb-1.5 last:border-0 last:pb-0">
              <span className="text-text font-medium">{w.title}</span>
              <span className="font-mono text-[11px] text-text-muted shrink-0">{w.tag}</span>
            </li>
          ))}
        </ul>
      )}
      <Pager pager={pager} label="watch list" />
    </Card>
  );
}
