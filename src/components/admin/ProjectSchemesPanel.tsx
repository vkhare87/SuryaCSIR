import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Badge, Card } from '../ui/Cards';
import { Button } from '../ui/Button';
import { friendlyError } from '../../lib/errors';
import {
  fetchProjectSchemeCategories,
  fetchProjectSchemes,
  saveProjectScheme,
  saveProjectSchemeCategory,
} from '../../lib/bd/schemesApi';
import type { ProjectSchemeCategory, ProjectSchemeGroup, ProjectSchemeRecord } from '../../types';

const GROUP_LABEL: Record<ProjectSchemeGroup, string> = {
  INTERNAL: 'Internal / In-house',
  CSIR_HQ: 'CSIR HQ Scheme',
  EXTERNAL_GRANT: 'External Grant',
  COMMERCIAL_BD: 'Commercial / BD',
};

const GROUP_BADGE: Record<ProjectSchemeGroup, 'neutral' | 'info' | 'success' | 'warning'> = {
  INTERNAL: 'neutral',
  CSIR_HQ: 'info',
  EXTERNAL_GRANT: 'success',
  COMMERCIAL_BD: 'warning',
};

const inputCls = 'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus-blue';

const EMPTY_SCHEME = {
  code: '',
  name: '',
  scheme_group: 'EXTERNAL_GRANT' as ProjectSchemeGroup,
  default_overhead_pct: '10',
  requires_bd_vetting: false,
  requires_mou: false,
  active: true,
  justification: '',
};

const EMPTY_CAT = {
  code: '',
  scheme_code: 'HQ',
  name: '',
  min_months: '',
  max_months: '',
  target_trl: '',
  allows_works_head: false,
  active: true,
  justification: '',
};

export function ProjectSchemesPanel() {
  const { hasPermission } = useAuth();
  const { push } = useToast();
  const canManage = hasPermission(['PME', 'BD', 'Director', 'MasterAdmin']);

  const [schemes, setSchemes] = useState<ProjectSchemeRecord[]>([]);
  const [categories, setCategories] = useState<ProjectSchemeCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [showSchemeForm, setShowSchemeForm] = useState(false);
  const [schemeForm, setSchemeForm] = useState(EMPTY_SCHEME);

  const [showCatForm, setShowCatForm] = useState(false);
  const [catForm, setCatForm] = useState(EMPTY_CAT);

  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const [s, c] = await Promise.all([fetchProjectSchemes(), fetchProjectSchemeCategories()]);
      setSchemes(s);
      setCategories(c);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submitScheme = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveProjectScheme({
        code: schemeForm.code.trim().toUpperCase(),
        name: schemeForm.name.trim(),
        scheme_group: schemeForm.scheme_group,
        default_overhead_pct: Number(schemeForm.default_overhead_pct) || 0,
        requires_bd_vetting: schemeForm.requires_bd_vetting,
        requires_mou: schemeForm.requires_mou,
        active: schemeForm.active,
        justification: schemeForm.justification.trim(),
      });
      push('Project scheme saved and audited', 'success');
      setShowSchemeForm(false);
      setSchemeForm(EMPTY_SCHEME);
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitCategory = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveProjectSchemeCategory({
        code: catForm.code.trim().toUpperCase(),
        scheme_code: catForm.scheme_code,
        name: catForm.name.trim(),
        min_months: catForm.min_months ? Number(catForm.min_months) : null,
        max_months: catForm.max_months ? Number(catForm.max_months) : null,
        target_trl: catForm.target_trl.trim() || null,
        allows_works_head: catForm.allows_works_head,
        active: catForm.active,
        justification: catForm.justification.trim(),
      });
      push('Category code saved and audited', 'success');
      setShowCatForm(false);
      setCatForm(EMPTY_CAT);
      await load();
    } catch (err) {
      push(friendlyError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const editScheme = (s: ProjectSchemeRecord) => {
    setSchemeForm({
      code: s.code,
      name: s.name,
      scheme_group: s.scheme_group,
      default_overhead_pct: String(s.default_overhead_pct),
      requires_bd_vetting: s.requires_bd_vetting,
      requires_mou: s.requires_mou,
      active: s.active,
      justification: '',
    });
    setShowSchemeForm(true);
  };

  const editCategory = (c: ProjectSchemeCategory) => {
    setCatForm({
      code: c.code,
      scheme_code: c.scheme_code,
      name: c.name,
      min_months: c.min_months != null ? String(c.min_months) : '',
      max_months: c.max_months != null ? String(c.max_months) : '',
      target_trl: c.target_trl ?? '',
      allows_works_head: c.allows_works_head,
      active: c.active,
      justification: '',
    });
    setShowCatForm(true);
  };

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Project schemes &amp; tracks ({schemes.length})
            </h2>
            <p className="text-xs text-text-muted mt-0.5">
              Flexible CSIR/institute codes (GAP, SSP, CNP, CLP, TSP, HQ, ULIP, OLP). Every change requires a justification and is recorded in the audit log.
            </p>
          </div>
          {canManage && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setSchemeForm(EMPTY_SCHEME);
                setShowSchemeForm((v) => !v);
              }}
            >
              <Plus size={14} className="mr-1" /> {showSchemeForm ? 'Cancel' : 'Add scheme'}
            </Button>
          )}
        </div>

        {showSchemeForm && canManage && (
          <form onSubmit={(e) => void submitScheme(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-border bg-surface-hover p-4">
            <label className="text-xs text-text-muted">
              Code (2–16 chars)
              <input
                required
                placeholder="e.g. GAP"
                value={schemeForm.code}
                onChange={(e) => setSchemeForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                className={`${inputCls} mt-1 font-mono`}
              />
            </label>
            <label className="text-xs text-text-muted sm:col-span-2">
              Scheme name
              <input
                required
                placeholder="Grant-in-Aid Project"
                value={schemeForm.name}
                onChange={(e) => setSchemeForm((f) => ({ ...f, name: e.target.value }))}
                className={`${inputCls} mt-1`}
              />
            </label>
            <label className="text-xs text-text-muted">
              Group
              <select
                value={schemeForm.scheme_group}
                onChange={(e) => setSchemeForm((f) => ({ ...f, scheme_group: e.target.value as ProjectSchemeGroup }))}
                className={`${inputCls} mt-1`}
              >
                {Object.entries(GROUP_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-text-muted">
              Default overhead %
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={schemeForm.default_overhead_pct}
                onChange={(e) => setSchemeForm((f) => ({ ...f, default_overhead_pct: e.target.value }))}
                className={`${inputCls} mt-1 font-mono`}
              />
            </label>
            <div className="flex flex-wrap items-center gap-4 pt-5 text-xs text-text">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={schemeForm.requires_bd_vetting}
                  onChange={(e) => setSchemeForm((f) => ({ ...f, requires_bd_vetting: e.target.checked }))}
                />
                BD vetting
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={schemeForm.requires_mou}
                  onChange={(e) => setSchemeForm((f) => ({ ...f, requires_mou: e.target.checked }))}
                />
                MoU required
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={schemeForm.active}
                  onChange={(e) => setSchemeForm((f) => ({ ...f, active: e.target.checked }))}
                />
                Active
              </label>
            </div>
            <label className="text-xs text-text-muted sm:col-span-3">
              Justification (min 10 chars — cite CSIR HQ OM / circular / reason)
              <input
                required
                minLength={10}
                placeholder="e.g. CSIR HQ OM No. ... introducing updated project code"
                value={schemeForm.justification}
                onChange={(e) => setSchemeForm((f) => ({ ...f, justification: e.target.value }))}
                className={`${inputCls} mt-1`}
              />
            </label>
            <div className="sm:col-span-3 flex gap-2">
              <Button size="sm" type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save scheme'}
              </Button>
            </div>
          </form>
        )}

        {loading ? (
          <p className="text-xs text-text-muted">Loading schemes…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-text-muted border-b border-border">
                  <th className="py-2 pr-3">Code</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Group</th>
                  <th className="py-2 pr-3 text-right">Overhead</th>
                  <th className="py-2 pr-3">Flags</th>
                  <th className="py-2 pr-3">Status</th>
                  {canManage && <th className="py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {schemes.map((s) => (
                  <tr key={s.code}>
                    <td className="py-2 pr-3 font-mono font-semibold text-terracotta">{s.code}</td>
                    <td className="py-2 pr-3 text-text">
                      <div>{s.name}</div>
                      <div className="text-xs text-text-muted truncate max-w-md" title={s.justification}>{s.justification}</div>
                    </td>
                    <td className="py-2 pr-3">
                      <Badge variant={GROUP_BADGE[s.scheme_group]}>{GROUP_LABEL[s.scheme_group]}</Badge>
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-xs text-text">{s.default_overhead_pct}%</td>
                    <td className="py-2 pr-3 text-xs text-text-muted">
                      {[s.requires_bd_vetting ? 'BD vetting' : null, s.requires_mou ? 'MoU' : null].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge variant={s.active ? 'success' : 'neutral'}>{s.active ? 'Active' : 'Inactive'}</Badge>
                    </td>
                    {canManage && (
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => editScheme(s)}
                          aria-label={`Edit scheme ${s.code}`}
                          className="p-1.5 rounded text-text-muted hover:text-text hover:bg-surface-hover"
                        >
                          <Pencil size={13} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Scheme category codes ({categories.length})
            </h2>
            <p className="text-xs text-text-muted mt-0.5">
              Replaces hardcoded checks (FBR, FTT, FTC, NCP, MMP, FIR, FCP, HCP, IST). Add or retire codes when HQ revises guidelines.
            </p>
          </div>
          {canManage && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setCatForm({ ...EMPTY_CAT, scheme_code: schemes[0]?.code ?? 'HQ' });
                setShowCatForm((v) => !v);
              }}
            >
              <Plus size={14} className="mr-1" /> {showCatForm ? 'Cancel' : 'Add category'}
            </Button>
          )}
        </div>

        {showCatForm && canManage && (
          <form onSubmit={(e) => void submitCategory(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-border bg-surface-hover p-4">
            <label className="text-xs text-text-muted">
              Category code
              <input
                required
                placeholder="e.g. FTT"
                value={catForm.code}
                onChange={(e) => setCatForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                className={`${inputCls} mt-1 font-mono`}
              />
            </label>
            <label className="text-xs text-text-muted">
              Parent scheme
              <select
                value={catForm.scheme_code}
                onChange={(e) => setCatForm((f) => ({ ...f, scheme_code: e.target.value }))}
                className={`${inputCls} mt-1`}
              >
                {schemes.map((s) => (
                  <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-text-muted">
              Target TRL
              <input
                placeholder="e.g. TRL 4–7"
                value={catForm.target_trl}
                onChange={(e) => setCatForm((f) => ({ ...f, target_trl: e.target.value }))}
                className={`${inputCls} mt-1`}
              />
            </label>
            <label className="text-xs text-text-muted sm:col-span-2">
              Category name
              <input
                required
                placeholder="Fast Track Translational"
                value={catForm.name}
                onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))}
                className={`${inputCls} mt-1`}
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-text-muted">
                Min mo.
                <input
                  type="number"
                  min={1}
                  value={catForm.min_months}
                  onChange={(e) => setCatForm((f) => ({ ...f, min_months: e.target.value }))}
                  className={`${inputCls} mt-1 font-mono`}
                />
              </label>
              <label className="text-xs text-text-muted">
                Max mo.
                <input
                  type="number"
                  min={1}
                  value={catForm.max_months}
                  onChange={(e) => setCatForm((f) => ({ ...f, max_months: e.target.value }))}
                  className={`${inputCls} mt-1 font-mono`}
                />
              </label>
            </div>
            <div className="flex items-center gap-4 text-xs text-text sm:col-span-3">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={catForm.allows_works_head}
                  onChange={(e) => setCatForm((f) => ({ ...f, allows_works_head: e.target.checked }))}
                />
                Allows Works &amp; Services budget head
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={catForm.active}
                  onChange={(e) => setCatForm((f) => ({ ...f, active: e.target.checked }))}
                />
                Active
              </label>
            </div>
            <label className="text-xs text-text-muted sm:col-span-3">
              Justification (min 10 chars — cite CSIR HQ OM / circular / reason)
              <input
                required
                minLength={10}
                placeholder="e.g. CSIR HQ revised scheme classification dated..."
                value={catForm.justification}
                onChange={(e) => setCatForm((f) => ({ ...f, justification: e.target.value }))}
                className={`${inputCls} mt-1`}
              />
            </label>
            <div className="sm:col-span-3 flex gap-2">
              <Button size="sm" type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save category'}
              </Button>
            </div>
          </form>
        )}

        {loading ? (
          <p className="text-xs text-text-muted">Loading categories…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-text-muted border-b border-border">
                  <th className="py-2 pr-3">Code</th>
                  <th className="py-2 pr-3">Scheme</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Duration</th>
                  <th className="py-2 pr-3">Target TRL</th>
                  <th className="py-2 pr-3">Status</th>
                  {canManage && <th className="py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {categories.map((c) => (
                  <tr key={c.code}>
                    <td className="py-2 pr-3 font-mono font-semibold text-terracotta">{c.code}</td>
                    <td className="py-2 pr-3 font-mono text-xs text-text-muted">{c.scheme_code}</td>
                    <td className="py-2 pr-3 text-text">
                      <div>{c.name}</div>
                      <div className="text-xs text-text-muted truncate max-w-md" title={c.justification}>{c.justification}</div>
                    </td>
                    <td className="py-2 pr-3 font-mono text-xs text-text-muted">
                      {c.min_months && c.max_months ? `${c.min_months}–${c.max_months}m` : c.min_months ? `${c.min_months}m+` : '—'}
                    </td>
                    <td className="py-2 pr-3 text-xs text-text-muted">{c.target_trl ?? '—'}</td>
                    <td className="py-2 pr-3">
                      <Badge variant={c.active ? 'success' : 'neutral'}>{c.active ? 'Active' : 'Inactive'}</Badge>
                    </td>
                    {canManage && (
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => editCategory(c)}
                          aria-label={`Edit category ${c.code}`}
                          className="p-1.5 rounded text-text-muted hover:text-text hover:bg-surface-hover"
                        >
                          <Pencil size={13} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
