import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Cloud, ExternalLink, RefreshCw, Upload, XCircle } from 'lucide-react';
import { useData } from '../contexts/DataContext';
import { Card, Badge } from '../components/ui/Cards';
import { Button } from '../components/ui/Button';
import { DataTable, type Column } from '../components/ui/DataTable';
import { KpiTile } from '../components/viz/KpiTile';
import { InsightsStrip } from '../components/viz/InsightsStrip';
import { friendlyError } from '../lib/errors';
import { hasVidwanId, importPages, irinsUrl, loadIrins, refreshPapers, type SyncLogEntry, type SyncResult } from '../lib/irins/api';
import type { IrinsRow } from '../lib/irins/types';
import { formatDate } from '../utils/dateUtils';
import type { StaffMember } from '../types';

const LOG_VARIANT = { success: 'success', running: 'info', partial: 'warning', failed: 'danger' } as const;

interface Row { member: StaffMember; row?: IrinsRow }

export default function IrinsSync() {
  const { staff } = useData();
  const [rows, setRows] = useState<IrinsRow[]>([]);
  const [logs, setLogs] = useState<SyncLogEntry[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<SyncResult[]>([]);
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(() => loadIrins()
    .then(d => { setRows(d.rows); setLogs(d.logs); setError(''); })
    .catch(e => setError(friendlyError(e))), []);
  useEffect(() => { void load(); }, [load]);

  // People without a page first, then the oldest page: that is the order of work.
  const people = useMemo<Row[]>(() => staff
    .filter(s => s.Group === 'Group-IV' || s.Group === 'Scientific' || hasVidwanId(s))
    .map(member => ({ member, row: rows.find(r => r.vidwan_id === member.VidwanID) }))
    .sort((a, b) => (a.row?.synced_at ?? '').localeCompare(b.row?.synced_at ?? '') || a.member.Name.localeCompare(b.member.Name)),
  [staff, rows]);
  const saved = people.filter(p => p.row).length;

  const run = async (total: number, work: (onStep: (done: number) => void) => Promise<SyncResult[]>) => {
    setResults([]);
    setBusy({ done: 0, total });
    try { setResults(await work(done => setBusy({ done, total }))); } catch (e) { setError(friendlyError(e)); }
    setBusy(null);
    await load();
  };

  const columns: Column<Row>[] = [
    {
      header: 'Scientist', value: p => p.member.Name, className: 'whitespace-normal!',
      cell: p => (
        <div>
          <Link to={`/staff/${p.member.ID}?tab=research`} className="font-medium text-text hover:text-terracotta hover:underline">{p.member.Name}</Link>
          <div className="text-xs text-text-muted">{p.member.Designation} · {p.member.Division}</div>
        </div>
      ),
    },
    {
      header: 'Page added', value: p => p.row?.synced_at ?? '',
      cell: p => p.row ? <span className="font-mono text-sm">{formatDate(new Date(p.row.synced_at))}</span> : <Badge variant="warning">Not yet</Badge>,
    },
    { header: 'Papers', value: p => p.row?.profile_data.publications.length ?? 0, cell: p => <span className="font-mono">{p.row?.profile_data.publications.length ?? '—'}</span> },
    { header: 'h-index', value: p => p.row?.profile_data.citations.h_index ?? 0, cell: p => <span className="font-mono">{p.row?.profile_data.citations.h_index ?? '—'}</span> },
    {
      header: 'IRINS page', sortable: false,
      cell: p => hasVidwanId(p.member)
        ? <a href={irinsUrl(p.member.VidwanID)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-terracotta hover:underline">Open <ExternalLink size={13} /></a>
        : <span className="text-sm text-text-muted">No Vidwan number</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-[500] text-text font-serif flex items-center gap-3"><Cloud size={24} className="text-terracotta" /> IRINS Sync</h1>
        <p className="text-text-muted mt-1">Bring each scientist's IRINS profile into SURYA, and keep their papers up to date.</p>
      </div>

      {error && <p role="alert" className="text-sm text-badge-danger-fg">{error}</p>}

      <InsightsStrip cols={3}>
        <KpiTile label="Scientists" value={people.length} />
        <KpiTile label="IRINS page added" value={saved} />
        <KpiTile label="Page not added yet" value={people.length - saved} />
      </InsightsStrip>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="space-y-3">
          <h2 className="text-lg font-[500] text-text font-serif">Add IRINS pages</h2>
          <p className="text-sm text-text-muted">Brings posts, education, awards, projects, patents, theses and citations. IRINS lets only people in, not programs, so you save the page yourself.</p>
          <ol className="list-decimal pl-5 text-sm text-text space-y-1">
            <li>Click <strong>Open</strong> beside a scientist below.</li>
            <li>On the IRINS page press <kbd className="font-mono">Ctrl</kbd>+<kbd className="font-mono">S</kbd> and choose <strong>Webpage, Complete</strong>.</li>
            <li>Come back and choose the saved <span className="font-mono">.html</span> files. You can choose many at once. A page saved from the Vidwan site also works.</li>
          </ol>
          <input ref={picker} type="file" multiple accept=".html,.htm,.mhtml" className="hidden" aria-label="Saved IRINS pages"
            onChange={e => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) void run(files.length, step => importPages(files, staff, rows, step));
            }} />
          <Button disabled={!!busy} onClick={() => picker.current?.click()} className="gap-1.5"><Upload size={15} /> Choose saved pages</Button>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-lg font-[500] text-text font-serif">Get new papers</h2>
          <p className="text-sm text-text-muted">Asks OpenAlex, a free public list of research papers, for new papers and citations of everyone whose IRINS page is added. No saved page is needed. Do this once a month.</p>
          <Button variant="secondary" disabled={!!busy || rows.length === 0} onClick={() => void run(rows.length, step => refreshPapers(staff, rows, step))} className="gap-1.5">
            <RefreshCw size={15} /> Get new papers
          </Button>
          {rows.length === 0 && <p className="text-xs text-text-muted">Add at least one IRINS page first.</p>}
        </Card>
      </div>

      <div aria-live="polite">
        {busy && <p className="text-sm text-text">Working… <span className="font-mono">{busy.done}</span> of <span className="font-mono">{busy.total}</span> done. Keep this page open.</p>}
        {results.length > 0 && (
          <Card className="space-y-2">
            <h2 className="text-base font-[500] text-text font-serif">{results.filter(r => r.ok).length} of {results.length} done</h2>
            <ul className="divide-y divide-border max-h-72 overflow-y-auto">
              {results.map((r, i) => (
                <li key={i} className="py-2 flex items-start gap-2 text-sm">
                  {r.ok ? <CheckCircle2 size={16} className="text-archive-green shrink-0 mt-0.5" /> : <XCircle size={16} className="text-danger shrink-0 mt-0.5" />}
                  <span className="text-text min-w-0 break-words"><strong className="font-medium">{r.name}</strong>: {r.message}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <DataTable data={people} columns={columns} keyExtractor={p => p.member.ID} searchable searchPlaceholder="Search scientists…" itemsPerPage={10} />

      {logs.length > 0 && (
        <Card className="space-y-2">
          <h2 className="text-base font-[500] text-text font-serif">Last runs</h2>
          <ul className="divide-y divide-border text-sm">
            {logs.map(l => (
              <li key={l.id} className="py-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-mono text-text">{new Date(l.started_at).toLocaleString('en-IN')}</span>
                <Badge variant={LOG_VARIANT[l.status]}>{l.status}</Badge>
                <span className="text-text-muted">{l.succeeded} of {l.total_scientists} done</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
