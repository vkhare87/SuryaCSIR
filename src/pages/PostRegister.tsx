import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { ClipboardList, Plus, Upload } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { useToast } from '../contexts/ToastContext';
import { Card, Badge } from '../components/ui/Cards';
import { GroupChips, Pager, usePager } from '../components/ui/Pager';
import { Button } from '../components/ui/Button';
import { CadrePostModal } from '../components/CadrePostModal';
import {
  fillPost, importCareerEvents, loadCadreStrength, loadDivisionStrength, loadPosts, setPostState, vacatePost,
  type CadreStrength, type DivisionStrength, type PostState, type SanctionedPost,
} from '../lib/people/api';
import { careerRowsFromSheet } from '../lib/people/careers';
import { friendlyError } from '../lib/errors';

const input = 'rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-text focus:outline-none focus:ring-2 focus:ring-terracotta/40';
const today = () => new Date().toISOString().slice(0, 10);
const STATE_BADGE: Record<PostState, 'success' | 'warning' | 'info' | 'neutral' | 'danger'> = {
  FILLED: 'success', VACANT: 'warning', ADVERTISED: 'info', ABEYANCE: 'neutral', ABOLISHED: 'neutral',
};

export default function PostRegister() {
  const { hasPermission } = useAuth();
  const { staff } = useData();
  const { push } = useToast();
  const canEdit = hasPermission(['HRAdmin', 'MasterAdmin']);
  const [posts, setPosts] = useState<SanctionedPost[]>([]);
  const [strength, setStrength] = useState<DivisionStrength[]>([]);
  const [cadre, setCadre] = useState<CadreStrength[]>([]);
  const [division, setDivision] = useState('');
  const [section, setSection] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<CadreStrength | 'new' | null>(null);
  const [action, setAction] = useState<{ id: string; kind: 'fill' | 'vacate' | 'state'; staffId: string; on: string; text: string; state: Exclude<PostState, 'FILLED'> } | null>(null);

  const reload = useCallback(() => {
    Promise.all([loadPosts(), loadDivisionStrength(), loadCadreStrength()])
      .then(([p, s, c]) => { setPosts(p); setStrength(s); setCadre(c); })
      .catch(e => push(friendlyError(e), 'error'));
  }, [push]);
  useEffect(() => { reload(); }, [reload]);

  // --- 1. Derived lists ---
  const staffName = useMemo(() => new Map(staff.map(s => [s.ID, s.Name])), [staff]);
  const shown = useMemo(() => posts.filter(p => !division || p.division_code === division), [posts, division]);
  // Rows of one group stay together, so a new post lands under its group.
  const sections = useMemo(() => [...new Set(cadre.map(c => c.section))], [cadre]);
  const sorted = useMemo(() => sections.flatMap(sec => cadre.filter(c => c.section === sec)), [cadre, sections]);
  const group = sections.includes(section) ? section : '';
  const cadrePage = usePager(useMemo(() => sorted.filter(c => !group || c.section === group), [sorted, group]), 10, group);
  const postPage = usePager(shown, 10, division);
  const updated = useMemo(() => cadre.reduce((d, c) => (c.as_on > d ? c.as_on : d), ''), [cadre]);
  const totals = useMemo(() => cadre.reduce((t, s) => ({ sanctioned: t.sanctioned + s.sanctioned, filled: t.filled + s.filled, vacant: t.vacant + s.vacant }),
    { sanctioned: 0, filled: 0, vacant: 0 }), [cadre]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); push(done, 'success'); setAction(null); reload(); }
    catch (e) { push(friendlyError(e), 'error'); }
    finally { setBusy(false); }
  };

  const doAction = (e: FormEvent) => {
    e.preventDefault();
    if (!action) return;
    if (action.kind === 'fill') void run(() => fillPost(action.id, action.staffId, action.on, action.text), 'Post filled');
    else if (action.kind === 'vacate') void run(() => vacatePost(action.id, action.on, action.text, ''), 'Post vacated');
    else void run(() => setPostState(action.id, action.state, action.text), 'Post updated');
  };

  const importCareers = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const { parseFileRaw } = await import('../utils/dataMigration');
    const parsed = await parseFileRaw(file);
    if (!parsed.success) { push(parsed.error ?? 'Could not read the file', 'error'); return; }
    const { events, bad } = careerRowsFromSheet(parsed.data ?? []);
    if (bad.length) push(`${bad.length} row(s) skipped: ${bad.slice(0, 3).map(b => `row ${b.row} ${b.reason}`).join('; ')}`, 'warning');
    if (events.length) void run(async () => push(`${await importCareerEvents(events)} career event(s) loaded`, 'success'), 'Import finished');
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-[500] text-text uppercase tracking-tight font-serif flex items-center gap-3">
            <ClipboardList size={26} className="text-terracotta" /> Sanctioned Posts
          </h1>
          <p className="text-text-muted mt-1 text-sm">How many posts are sanctioned, filled and vacant. The institute strength on other pages comes from here.</p>
        </div>
        {canEdit && (
          <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface text-sm text-text cursor-pointer hover:bg-surface-hover">
            <Upload size={14} /> Load career events (Excel / CSV)
            <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={e => void importCareers(e)} />
          </label>
        )}
      </div>

      <dl className="grid grid-cols-3 gap-3">
        {[['Sanctioned', totals.sanctioned], ['Filled', totals.filled], ['Vacant', totals.vacant]].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-border bg-surface px-4 py-3">
            <dt className="text-[10px] uppercase tracking-wider text-text-muted">{k}</dt>
            <dd className="text-2xl font-mono tabular-nums text-text">{v}</dd>
          </div>
        ))}
      </dl>
      <Card className="p-0 overflow-hidden">
        <div className="px-5 py-3 border-b border-border flex items-center gap-3 flex-wrap">
          <div className="flex-1">
            <h2 className="text-base font-[500] text-text font-serif">Strength by post</h2>
            <p className="text-xs text-text-muted">
              {updated && `Last updated ${updated}. `}Vacant is below zero when more people are in position than posts are sanctioned.
            </p>
          </div>
          {canEdit && <Button size="sm" className="gap-1.5" onClick={() => setEditing('new')}><Plus size={14} /> Add post</Button>}
        </div>
        {sections.length > 1 && (
          <GroupChips label="Group" className="px-5 py-2.5 border-b border-border" value={group} onChange={setSection}
            chips={[{ id: '', label: 'All', count: cadre.length }, ...sections.map(s => ({ id: s, label: s, count: cadre.filter(c => c.section === s).length }))]} />
        )}
        {cadre.length === 0 ? <p className="px-5 py-4 text-sm text-text-muted">No posts yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-text-muted"><tr>
                <th className="text-left px-5 py-2">Post</th><th className="text-right px-2">Sanctioned</th><th className="text-right px-2">Filled</th>
                <th className="text-right px-2">Vacant</th><th className="text-left px-5">Remarks</th>{canEdit && <th className="px-5"><span className="sr-only">Edit</span></th>}
              </tr></thead>
              <tbody className="divide-y divide-border">
                {cadrePage.rows.map(c => (
                  <tr key={c.sl_no}>
                    <td className="px-5 py-2 text-text">{c.post}<span className="block text-xs text-text-muted">{c.section}</span></td>
                    <td className="text-right px-2 font-mono tabular-nums">{c.sanctioned}</td>
                    <td className="text-right px-2 font-mono tabular-nums">{c.filled}</td>
                    <td className="text-right px-2 font-mono tabular-nums">{c.vacant}</td>
                    <td className="px-5 text-xs text-text-muted">{c.remarks}</td>
                    {canEdit && (
                      <td className="px-5 text-right">
                        <button type="button" aria-label={`Edit ${c.post}`} className="text-xs text-terracotta hover:underline" onClick={() => setEditing(c)}>Edit</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager pager={cadrePage.pager} label="posts" className="px-5 py-2 border-t border-border" />
      </Card>
      {editing && (
        <CadrePostModal row={editing === 'new' ? null : editing} sections={sections} onClose={() => setEditing(null)}
          onSaved={message => { setEditing(null); push(message, 'success'); reload(); }} />
      )}

      {posts.length > 0 && <Card className="p-0 overflow-hidden">
        <div className="px-5 py-3 border-b border-border flex items-center gap-3 flex-wrap">
          <h2 className="text-base font-[500] text-text font-serif flex-1">Posts with a named holder</h2>
          <select aria-label="Division" value={division} onChange={e => setDivision(e.target.value)} className={input}>
            <option value="">All divisions</option>
            {strength.map(s => <option key={s.division_code} value={s.division_code}>{s.division_code} · {s.filled}/{s.sanctioned}</option>)}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="text-xs text-text-muted"><tr>
              <th className="text-left px-5 py-2">Post</th><th className="text-left">Designation</th><th className="text-left">Division</th>
              <th className="text-left">State</th><th className="text-left">Holder / vacant since</th><th className="px-5" />
            </tr></thead>
            <tbody className="divide-y divide-border">
              {postPage.rows.map(p => (
                <tr key={p.id}>
                  <td className="px-5 py-2 font-mono text-xs">{p.post_code}</td>
                  <td className="text-text">{p.designation}{p.discipline ? <span className="text-text-muted"> · {p.discipline}</span> : null}</td>
                  <td className="text-text-muted">{p.division_code ?? '—'}</td>
                  <td><Badge variant={STATE_BADGE[p.state]}>{p.state.toLowerCase()}</Badge></td>
                  <td className="text-text-muted text-xs">{p.holder_staff_id ? staffName.get(p.holder_staff_id) ?? p.holder_staff_id : p.vacant_since ? `since ${p.vacant_since}` : '—'}</td>
                  <td className="px-5 text-right text-xs whitespace-nowrap">
                    {canEdit && p.state !== 'ABOLISHED' && (p.state === 'FILLED'
                      ? <button className="text-terracotta hover:underline" onClick={() => setAction({ id: p.id, kind: 'vacate', staffId: '', on: today(), text: '', state: 'VACANT' })}>Vacate</button>
                      : <>
                          <button className="text-terracotta hover:underline mr-3" onClick={() => setAction({ id: p.id, kind: 'fill', staffId: '', on: today(), text: '', state: 'VACANT' })}>Fill</button>
                          <button className="text-text-muted hover:underline" onClick={() => setAction({ id: p.id, kind: 'state', staffId: '', on: today(), text: '', state: 'ADVERTISED' })}>Change state</button>
                        </>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager pager={postPage.pager} label="posts with a named holder" className="px-5 py-2 border-t border-border" />
      </Card>}

      {action && (
        <Card className="p-4">
          <form onSubmit={doAction} className="flex flex-wrap gap-2 items-end">
            <p className="w-full text-sm text-text">{posts.find(p => p.id === action.id)?.post_code} — {action.kind === 'fill' ? 'fill' : action.kind === 'vacate' ? 'vacate' : 'change state'}</p>
            {action.kind === 'fill' && (
              <select aria-label="Staff member" required value={action.staffId} onChange={e => setAction({ ...action, staffId: e.target.value })} className={input}>
                <option value="">Who holds it…</option>
                {staff.map(s => <option key={s.ID} value={s.ID}>{s.Name} · {s.ID}</option>)}
              </select>
            )}
            {action.kind === 'state' && (
              <select aria-label="State" value={action.state} onChange={e => setAction({ ...action, state: e.target.value as Exclude<PostState, 'FILLED'> })} className={input}>
                {(['VACANT', 'ADVERTISED', 'ABEYANCE', 'ABOLISHED'] as const).map(s => <option key={s} value={s}>{s.toLowerCase()}</option>)}
              </select>
            )}
            {action.kind !== 'state' && <input type="date" aria-label="With effect from" required value={action.on} onChange={e => setAction({ ...action, on: e.target.value })} className={input} />}
            <input aria-label={action.kind === 'vacate' ? 'Reason' : 'Order'} required value={action.text} onChange={e => setAction({ ...action, text: e.target.value })}
              placeholder={action.kind === 'vacate' ? 'Reason: retirement, promotion, transfer…' : 'Order reference'} className={`${input} flex-1 min-w-48`} />
            <Button type="submit" disabled={busy}>Save</Button>
            <Button type="button" variant="ghost" onClick={() => setAction(null)}>Cancel</Button>
          </form>
        </Card>
      )}
    </div>
  );
}
