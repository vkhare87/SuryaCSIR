import { useEffect, useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';
import { Card, Badge } from '../ui/Cards';
import { EmptyState } from '../ui/EmptyState';
import { friendlyError } from '../../lib/errors';

type Row = Record<string, unknown>;

interface Entry {
  id: number;
  actor_id: string | null;
  actor_role: string;
  entity: string;
  entity_key: string;
  action: 'created' | 'updated' | 'deleted';
  before: Row | null;
  after: Row | null;
  created_at: string;
}

const ENTITY_LABELS: Record<string, string> = {
  feature_controls: 'Feature switch',
  feature_grants: 'Feature grant',
  user_roles: 'Role',
  csir_rules: 'CSIR rule',
  platform_settings: 'AI model setting',
  platform_secrets: 'API key',
};
const ACTION_VARIANT = { created: 'success', updated: 'info', deleted: 'danger' } as const;
const NOISE = new Set(['updated_at', 'created_at']);
const show = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** One line per changed field for updates; the whole row for creates and deletes. */
function describe(e: Entry): string[] {
  if (e.action === 'updated' && e.before && e.after) {
    const { before, after } = e;
    return Object.keys(after)
      .filter(k => !NOISE.has(k) && show(before[k]) !== show(after[k]))
      .map(k => `${k}: ${show(before[k])} → ${show(after[k])}`);
  }
  const row = e.after ?? e.before ?? {};
  return Object.entries(row).filter(([k, v]) => !NOISE.has(k) && v !== null).map(([k, v]) => `${k}: ${show(v)}`);
}

export function PlatformAuditLog() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [entity, setEntity] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    void (async () => {
      let q = client.from('platform_audit_log').select('*').order('id', { ascending: false }).limit(200);
      if (entity) q = q.eq('entity', entity);
      const { data, error: err } = await q;
      if (err) { setError(friendlyError(err)); return; }
      const rows = (data ?? []) as Entry[];
      setEntries(rows);
      setError('');
      const ids = [...new Set(rows.map(r => r.actor_id).filter((id): id is string => !!id))];
      if (ids.length === 0) return;
      const { data: profiles } = await client.from('user_profiles').select('user_id,email').in('user_id', ids);
      setEmails(Object.fromEntries((profiles ?? []).map(p => [p.user_id as string, (p.email as string) ?? ''])));
    })();
  }, [entity]);

  const shown = useMemo(() => entries.map(e => ({ ...e, lines: describe(e) })), [entries]);

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">Change log</h2>
          <p className="text-xs text-text-muted">Every change to feature switches, grants, roles, CSIR rules, AI models and API keys. Nobody can edit or delete it.</p>
        </div>
        <label className="text-xs text-text-muted">Show{' '}
          <select value={entity} onChange={e => setEntity(e.target.value)}
            className="ml-1 rounded-lg border border-border bg-surface px-2 py-1 text-sm text-text">
            <option value="">All changes</option>
            {Object.entries(ENTITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>

      {error ? (
        <EmptyState variant="error" icon={History} title="Could not load the log" description={error} />
      ) : shown.length === 0 ? (
        <EmptyState icon={History} title="No changes yet" description="Changes appear here as soon as an admin makes them." />
      ) : (
        <ul className="divide-y divide-border">
          {shown.map(e => (
            <li key={e.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={ACTION_VARIANT[e.action]}>{e.action}</Badge>
                <span className="font-semibold text-text">{ENTITY_LABELS[e.entity] ?? e.entity}</span>
                <span className="font-mono text-xs text-text-muted break-all">{e.entity_key}</span>
                <span className="ml-auto text-xs text-text-muted">
                  {new Date(e.created_at).toLocaleString('en-IN')} · {e.actor_id ? (emails[e.actor_id] || e.actor_id.slice(0, 8)) : `server (${e.actor_role})`}
                </span>
              </div>
              {e.lines.length > 0 && (
                <ul className="mt-1 ml-1 space-y-0.5 font-mono text-[11px] text-text-muted">
                  {e.lines.map(l => <li key={l} className="break-all">{l}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
