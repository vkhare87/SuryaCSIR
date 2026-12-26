import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HardHat, Plus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import { Badge } from '../components/ui/Cards';
import { Button } from '../components/ui/Button';
import { DataTable, type Column } from '../components/ui/DataTable';
import { ContractStaffModal } from '../components/ContractStaffModal';
import { InsightsStrip } from '../components/viz/InsightsStrip';
import { KpiTile } from '../components/viz/KpiTile';
import { hasLeft, loadContractPrivate, sortByUnit, type ContractPrivate } from '../lib/people/contractStaff';
import { friendlyError } from '../lib/errors';
import { formatDate, parseDate } from '../utils/dateUtils';
import type { ContractStaff as Person } from '../types';

const NONE = 'none';
const LEFT = 'left';

export default function ContractStaff() {
  const { hasPermission } = useAuth();
  const { contractStaff, divisions, refreshData } = useData();
  const { push } = useToast();
  const canEdit = hasPermission(['HRAdmin', 'MasterAdmin']);
  const [params, setParams] = useSearchParams();
  const division = params.get('div') ?? '';
  const [service, setService] = useState('');
  const [details, setDetails] = useState<Map<string, ContractPrivate> | null>(null);
  const [editing, setEditing] = useState<Person | 'new' | null>(null);

  const loadDetails = useCallback(() => {
    if (!canEdit) return;
    loadContractPrivate().then(setDetails).catch(e => push(friendlyError(e), 'error'));
  }, [canEdit, push]);
  useEffect(() => { loadDetails(); }, [loadDetails]);

  // --- 1. Derived lists ---
  const working = useMemo(() => sortByUnit(contractStaff.filter(c => !hasLeft(c))), [contractStaff]);
  const left = useMemo(() => sortByUnit(contractStaff.filter(c => hasLeft(c))), [contractStaff]);
  const services = useMemo(() => [...new Set(working.map(c => c.service).filter(Boolean))].sort(), [working]);
  const unknown = useCallback((c: Person) => !divisions.some(d => d.divCode === c.Division), [divisions]);
  const list = service === LEFT ? left : working;
  const shown = useMemo(() => list.filter(c =>
    (service === LEFT || !service || c.service === service)
    && (!division || (division === NONE ? unknown(c) : c.Division === division))), [list, service, division, unknown]);
  const count = (code: string) => list.filter(c => (code === NONE ? unknown(c) : c.Division === code)).length;
  const noDivision = working.filter(unknown).length;

  const setDivision = (code: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (code) next.set('div', code); else next.delete('div');
    return next;
  }, { replace: true });

  const columns: Column<Person>[] = [
    {
      header: 'Name', value: c => c.Name, className: 'whitespace-normal!',
      cell: c => <div className="min-w-36"><div className="font-medium text-text">{c.Name}</div>{c.Designation && <div className="text-xs text-text-muted">{c.Designation}</div>}</div>,
    },
    { header: 'Division', value: c => c.Division, cell: c => unknown(c) ? <Badge variant="warning">{c.Division || 'Not set'}</Badge> : <span className="font-mono text-sm">{c.Division}</span> },
    { header: 'Unit', value: c => c.unit, cell: c => <span className="text-sm">{c.unit || '—'}</span> },
    {
      header: 'Service', value: c => [c.service, c.contractor].filter(Boolean).join(', '), className: 'whitespace-normal!',
      cell: c => <div><div className="text-sm text-text">{c.service}</div><div className="text-xs text-text-muted">{c.contractor}</div></div>,
    },
    ...(canEdit ? [{ header: 'Mobile', value: (c: Person) => details?.get(c.id)?.mobile ?? '', cell: (c: Person) => <span className="font-mono text-sm">{details?.get(c.id)?.mobile || '—'}</span> }] : []),
    { header: 'Contract ends', value: c => parseDate(c.ContractEndDate)?.toLocaleDateString('en-CA') ?? '', cell: c => <span className="font-mono text-sm">{c.ContractEndDate ? formatDate(parseDate(c.ContractEndDate)) : '—'}</span> },
    ...(canEdit ? [{
      header: '', id: 'edit', sortable: false,
      // Until the private details are here, the form would show them as empty and a save would clear them.
      cell: (c: Person) => <button type="button" disabled={!details} aria-label={`Edit ${c.Name}`} onClick={() => setEditing(c)} className="text-sm text-terracotta hover:underline disabled:opacity-50">Edit</button>,
    }] : []),
  ];

  const preset = (id: string, text: string) => ({ id, label: text, active: service === id, onClick: () => setService(id) });

  return (
    <div className="space-y-6 pb-12">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-[500] text-text tracking-tight font-serif flex items-center gap-3">
            <HardHat size={26} className="text-terracotta" /> Contract Staff
          </h1>
          <p className="text-text-muted mt-1 text-sm">People supplied by a contractor, and the division each one works in.</p>
        </div>
        {canEdit && <Button className="gap-1.5" onClick={() => setEditing('new')}><Plus size={15} /> Add person</Button>}
      </div>

      <InsightsStrip cols={5}>
        <KpiTile label="Working now" value={working.length} />
        {services.map(s => <KpiTile key={s} label={s} value={working.filter(c => c.service === s).length} />)}
        <KpiTile label="No division" value={noDivision} accent={noDivision ? 'warning' : 'neutral'} />
      </InsightsStrip>

      <label className="block text-xs font-semibold text-text-muted max-w-sm">Division
        <select value={division} onChange={e => setDivision(e.target.value)}
          className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm font-normal text-text focus:outline-none focus:ring-2 focus:ring-terracotta/40">
          <option value="">All divisions ({list.length})</option>
          {divisions.map(d => <option key={d.divCode} value={d.divCode}>{d.divName} ({count(d.divCode)})</option>)}
          {count(NONE) > 0 && <option value={NONE}>No division ({count(NONE)})</option>}
        </select>
      </label>

      <DataTable data={shown} columns={columns} keyExtractor={c => c.id} itemsPerPage={10} searchable searchPlaceholder="Search name, unit or contractor…"
        exportFileName="contract-staff"
        filterPresets={[preset('', 'All'), ...services.map(s => preset(s, s)), ...(left.length ? [preset(LEFT, `Contract ended (${left.length})`)] : [])]} />

      {editing && (
        <ContractStaffModal row={editing === 'new' ? null : editing} details={editing === 'new' ? undefined : details?.get(editing.id)}
          people={contractStaff} divisions={divisions} onClose={() => setEditing(null)}
          onSaved={message => { setEditing(null); push(message, 'success'); loadDetails(); void refreshData(); }} />
      )}
    </div>
  );
}
