import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link2, RefreshCw } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useToast } from '../../contexts/ToastContext';
import { Card, Badge } from '../../components/ui/Cards';
import { GroupChips, Pager, usePager } from '../../components/ui/Pager';
import { Button } from '../../components/ui/Button';
import { friendlyError } from '../../lib/errors';
import { personNamesMatch } from '../../utils/analytics';
import type { IdentityLinkGap } from '../../types';

const KIND_LABEL: Record<string, string> = {
  OUTPUT: 'Paper author',
  IP: 'IP inventor',
  'projects.PrincipalInvestigator': 'Project PI',
  'phd_students.SupervisorName': 'PhD supervisor',
  'phd_students.CoSupervisorName': 'PhD co-supervisor',
  'project_staff.StaffName': 'Project staff',
  'staff.user_id': 'Staff without a login',
};

const LINKABLE_TABLE_KINDS = new Set([
  'projects.PrincipalInvestigator',
  'phd_students.SupervisorName',
  'phd_students.CoSupervisorName',
  'project_staff.StaffName',
]);

export default function IdentityLinks() {
  const { staff, scientificOutputs, ipIntelligence, identityLinkGaps, setIdentityLink, runIdentityAutolink } = useData();
  const { push } = useToast();
  const [gaps, setGaps] = useState<IdentityLinkGap[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  // The full staff list goes only into the box in use: in every row it made about 790,000 characters of options.
  const [openKey, setOpenKey] = useState('');
  const [kind, setKind] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try { setGaps(await identityLinkGaps()); setError(''); }
    catch (err) { setError(friendlyError(err)); }
    finally { setLoading(false); }
  }, [identityLinkGaps]);

  useEffect(() => { void load(); }, [load]);

  // --- 1. Record titles for the author / inventor rows ---
  const titles = useMemo(() => new Map<string, string>([
    ...scientificOutputs.map(o => [`OUTPUT:${o.id}`, o.title] as [string, string]),
    ...ipIntelligence.map(i => [`IP:${i.id}`, i.title] as [string, string]),
  ]), [scientificOutputs, ipIntelligence]);

  // --- 2. Likely people for each name (same match the server counts) ---
  const gapKey = (g: IdentityLinkGap) => `${g.kind}:${g.recordId}:${g.pos ?? g.name}`;
  const candidates = useMemo(() => new Map(gaps.map(g => [
    gapKey(g),
    staff.filter(s => personNamesMatch(s.Name, g.name)),
  ])), [gaps, staff]);

  // --- 3. One kind of name at a time ---
  const kinds = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of gaps) m.set(g.kind, (m.get(g.kind) ?? 0) + 1);
    return [...m.entries()].map(([id, count]) => ({ id, label: KIND_LABEL[id] ?? id, count }));
  }, [gaps]);
  // The last name of a kind may just have been linked.
  const picked = kinds.some(k => k.id === kind) ? kind : '';
  const { rows, pager } = usePager(useMemo(() => gaps.filter(g => !picked || g.kind === picked), [gaps, picked]), 12, picked);

  const link = async (g: IdentityLinkGap, staffId: string) => {
    const canLink = g.pos !== null || LINKABLE_TABLE_KINDS.has(g.kind);
    if (!canLink || !staffId) return;
    const key = gapKey(g);
    setBusy(key);
    try {
      await setIdentityLink(g.kind, g.recordId, g.pos, staffId);
      setGaps(prev => prev.filter(x => gapKey(x) !== key));
      await load();
    } catch (err) { push(friendlyError(err), 'error'); }
    finally { setBusy(''); }
  };

  const autolink = async () => {
    setBusy('auto');
    try { push(`${await runIdentityAutolink()} names linked`, 'success'); await load(); }
    catch (err) { push(friendlyError(err), 'error'); }
    finally { setBusy(''); }
  };

  return (
    <div className="space-y-8 pb-12">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-[500] text-text uppercase tracking-tight font-serif flex items-center gap-3">
            <Link2 size={26} className="text-terracotta" /> People Links
          </h1>
          <p className="text-text-muted mt-1 text-sm font-medium">
            Names SURYA could not tie to one staff member. A name is linked by itself only when exactly one person carries it.
          </p>
        </div>
        <Button variant="secondary" onClick={() => void autolink()} disabled={busy === 'auto'}>
          <RefreshCw size={14} className="mr-1.5 inline" /> Link unambiguous names
        </Button>
      </div>

      {error && <p className="text-sm text-badge-danger-fg">{error}</p>}

      {kinds.length > 1 && (
        <GroupChips label="Where the name is" value={picked} onChange={setKind} chips={[{ id: '', label: 'All', count: gaps.length }, ...kinds]} />
      )}

      <Card className="p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="text-xs text-text-muted uppercase tracking-wide border-b border-border">
              <tr><th className="text-left px-6 py-3">Where</th><th className="text-left px-3 py-3">Name</th><th className="text-left px-3 py-3">Record</th><th className="text-left px-6 py-3">Who is it?</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((g, i) => {
                const key = gapKey(g);
                const matched = candidates.get(key) ?? [];
                const isTableLink = LINKABLE_TABLE_KINDS.has(g.kind);
                const canPick = g.pos !== null || isTableLink;
                const matchedIds = new Set(matched.map(s => s.ID));
                const otherStaff = isTableLink && openKey === key ? staff.filter(s => !matchedIds.has(s.ID)) : [];
                return (
                  <tr key={`${key}:${i}`}>
                    <td className="px-6 py-2"><Badge variant="neutral">{KIND_LABEL[g.kind] ?? g.kind}</Badge></td>
                    <td className="px-3 py-2 text-text">{g.name}</td>
                    <td className="px-3 py-2 text-xs text-text-muted">
                      <span className="font-mono">{g.recordId}</span>{titles.get(`${g.kind}:${g.recordId}`) ? ` · ${titles.get(`${g.kind}:${g.recordId}`)}` : ''}
                    </td>
                    <td className="px-6 py-2">
                      {!canPick ? (
                        <span className="text-xs text-text-muted">Link login in Access Requests / Manage Users</span>
                      ) : (
                        <select aria-label={`Staff member for ${g.name}`} disabled={busy === key} defaultValue=""
                          onPointerEnter={() => setOpenKey(key)} onFocus={() => setOpenKey(key)}
                          onChange={e => void link(g, e.target.value)}
                          className="w-64 rounded-lg border border-border bg-surface px-2 py-1 text-sm text-text">
                          <option value="" disabled>Choose…</option>
                          {matched.map(s => <option key={s.ID} value={s.ID}>{s.Name} · {s.ID}{s.Division ? ` · ${s.Division}` : ''}</option>)}
                          {otherStaff.length > 0 && (
                            <optgroup label="All staff">
                              {otherStaff.map(s => <option key={s.ID} value={s.ID}>{s.Name} · {s.ID}{s.Division ? ` · ${s.Division}` : ''}</option>)}
                            </optgroup>
                          )}
                        </select>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!loading && gaps.length === 0 && !error && (
                <tr><td colSpan={4} className="px-6 py-6 text-center text-text-muted">Nothing to decide. Every name is linked or external.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <Pager pager={pager} label="names" className="px-6 py-2 border-t border-border" />
      </Card>
    </div>
  );
}
