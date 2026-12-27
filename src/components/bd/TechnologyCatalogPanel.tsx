import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Cpu, Plus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import { rupees } from '../../lib/projects/heads';
import {
  fetchBdTechnologies,
  saveBdTechnology,
  type BdCommercialStatus,
  type BdTechnology,
} from '../../lib/bd/crmApi';

const inputCls = 'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-focus-blue';
const COMMERCIAL_STATUSES: BdCommercialStatus[] = [
  'R_AND_D', 'READY_FOR_TRANSFER', 'MARKETING', 'LICENSED_NON_EXCLUSIVE', 'LICENSED_EXCLUSIVE', 'WITHDRAWN',
];

export function TechnologyCatalogPanel() {
  const { divisions, projects } = useData();
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const canWrite = hasPermission(['BD', 'PME', 'Director', 'HOD', 'DivisionHead', 'MasterAdmin']);

  const [rows, setRows] = useState<BdTechnology[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    title: '', division_code: '', trl: '5', commercial_status: 'READY_FOR_TRANSFER' as BdCommercialStatus,
    source_project_id: '', indicative_fee_inr: '', sectors: '', summary: '',
  });

  const load = useCallback(async () => {
    try {
      setRows(await fetchBdTechnologies());
    } catch (e) {
      push(friendlyError(e), 'error');
    }
  }, [push]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = rows.filter((r) => statusFilter === 'ALL' || r.commercial_status === statusFilter);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveBdTechnology({
        title: form.title,
        division_code: form.division_code || divisions[0]?.divCode || 'GEN',
        trl: Number(form.trl) || 1,
        commercial_status: form.commercial_status,
        source_project_id: form.source_project_id || null,
        indicative_fee_inr: form.indicative_fee_inr ? Number(form.indicative_fee_inr) : null,
        application_sectors: form.sectors.split(',').map((s) => s.trim()).filter(Boolean),
        summary: form.summary,
      });
      setForm({ title: '', division_code: '', trl: '5', commercial_status: 'READY_FOR_TRANSFER', source_project_id: '', indicative_fee_inr: '', sectors: '', summary: '' });
      setShowAdd(false);
      push('Technology added to catalog', 'success');
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} max-w-xs`}>
          <option value="ALL">All commercial statuses</option>
          {COMMERCIAL_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
        </select>
        {canWrite && (
          <Button size="sm" variant="secondary" onClick={() => setShowAdd((v) => !v)}>
            <Plus size={14} className="mr-1" /> {showAdd ? 'Cancel' : 'Add Technology'}
          </Button>
        )}
      </div>

      {showAdd && canWrite && (
        <Card className="p-4">
          <form onSubmit={(e) => void handleAdd(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required placeholder="Technology title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className={`${inputCls} sm:col-span-2`} />
            <select value={form.division_code} onChange={(e) => setForm((f) => ({ ...f, division_code: e.target.value }))} className={inputCls}>
              <option value="">Division…</option>
              {divisions.map((d) => <option key={d.divCode} value={d.divCode}>{d.divCode}</option>)}
            </select>
            <select value={form.trl} onChange={(e) => setForm((f) => ({ ...f, trl: e.target.value }))} className={inputCls}>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>TRL {n}</option>)}
            </select>
            <select value={form.commercial_status} onChange={(e) => setForm((f) => ({ ...f, commercial_status: e.target.value as BdCommercialStatus }))} className={inputCls}>
              {COMMERCIAL_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
            </select>
            <input type="number" min={0} placeholder="Indicative fee (₹)" value={form.indicative_fee_inr} onChange={(e) => setForm((f) => ({ ...f, indicative_fee_inr: e.target.value }))} className={`${inputCls} font-mono`} />
            <select value={form.source_project_id} onChange={(e) => setForm((f) => ({ ...f, source_project_id: e.target.value }))} className={inputCls}>
              <option value="">Source project (optional)</option>
              {projects.slice(0, 100).map((p) => <option key={p.ProjectID} value={p.ProjectID}>{p.ProjectNo} — {p.ProjectName}</option>)}
            </select>
            <input placeholder="Sectors (comma separated)" value={form.sectors} onChange={(e) => setForm((f) => ({ ...f, sectors: e.target.value }))} className={`${inputCls} sm:col-span-2`} />
            <input placeholder="Summary / value proposition" value={form.summary} onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))} className={`${inputCls} sm:col-span-2`} />
            <Button size="sm" type="submit" disabled={busy}>Save Technology</Button>
          </form>
        </Card>
      )}

      {filtered.length === 0 ? (
        <Card className="p-6 text-center text-sm text-text-muted">No technologies match the current filter.</Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((t) => (
            <Card key={t.id} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Cpu size={14} className="text-terracotta shrink-0" />
                    <span className="font-medium text-text">{t.title}</span>
                  </div>
                  <p className="text-xs text-text-muted font-mono mt-0.5">
                    {t.tech_code ? `${t.tech_code} · ` : ''}{t.division_code} · updated {t.trl_on}
                  </p>
                </div>
                <Badge variant={t.trl >= 6 ? 'success' : 'info'}>TRL {t.trl}</Badge>
              </div>
              {t.summary && <p className="text-xs text-text-muted">{t.summary}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <Badge variant={t.commercial_status.startsWith('LICENSED') ? 'success' : t.commercial_status === 'READY_FOR_TRANSFER' ? 'warning' : 'neutral'}>
                  {t.commercial_status.replace(/_/g, ' ')}
                </Badge>
                {t.indicative_fee_inr != null && <span className="font-mono text-text">{rupees(t.indicative_fee_inr)}</span>}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
