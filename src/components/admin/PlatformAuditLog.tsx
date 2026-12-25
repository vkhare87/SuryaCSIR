import { useCallback, useEffect, useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { supabase } from '../../utils/supabaseClient';
import { Card, Badge } from '../ui/Cards';
import { DataTable, type Column } from '../ui/DataTable';
import { EmptyState } from '../ui/EmptyState';
import { fetchServerPage, toPrefixTsQuery } from '../../lib/data/serverPage';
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

interface DisplayEntry extends Entry {
  lines: string[];
}

const PAGE_SIZE = 25;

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
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [entity, setEntity] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSearch = useCallback((next: string) => {
    setSearchTerm(next);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      let q = client
        .from('platform_audit_log')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });
      if (entity) q = q.eq('entity', entity);
      const tsQuery = toPrefixTsQuery(debouncedSearch);
      if (tsQuery) q = q.textSearch('search_tsv', tsQuery, { config: 'simple' });

      const res = await fetchServerPage<Entry>(q, { page, pageSize: PAGE_SIZE });
      if (cancelled) return;
      if (res.error) {
        setError(friendlyError(res.error));
        setEntries([]);
        setTotalCount(0);
        setLoading(false);
        return;
      }
      setEntries(res.rows);
      setTotalCount(res.totalCount);
      setError('');
      const ids = [...new Set(res.rows.map(r => r.actor_id).filter((id): id is string => !!id))];
      if (ids.length === 0) {
        setEmails({});
        setLoading(false);
        return;
      }
      const { data: profiles } = await client.from('user_profiles').select('user_id,email').in('user_id', ids);
      if (cancelled) return;
      setEmails(Object.fromEntries((profiles ?? []).map(p => [p.user_id as string, (p.email as string) ?? ''])));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [entity, page, debouncedSearch]);

  const shown = useMemo<DisplayEntry[]>(() => entries.map(e => ({ ...e, lines: describe(e) })), [entries]);

  const columns = useMemo<Column<DisplayEntry>[]>(() => [
    {
      header: 'Action',
      id: 'action',
      sortable: false,
      cell: (e) => <Badge variant={ACTION_VARIANT[e.action]}>{e.action}</Badge>,
    },
    {
      header: 'Entity & Key',
      id: 'entity',
      sortable: false,
      cell: (e) => (
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-text">{ENTITY_LABELS[e.entity] ?? e.entity}</span>
            <span className="font-mono text-xs text-text-muted break-all">{e.entity_key}</span>
          </div>
          {e.lines.length > 0 && (
            <ul className="space-y-0.5 font-mono text-[11px] text-text-muted">
              {e.lines.map(l => <li key={l} className="break-all">{l}</li>)}
            </ul>
          )}
        </div>
      ),
    },
    {
      header: 'Actor',
      id: 'actor',
      sortable: false,
      cell: (e) => (
        <span className="text-xs text-text-muted whitespace-nowrap">
          {e.actor_id ? (emails[e.actor_id] || e.actor_id.slice(0, 8)) : `server (${e.actor_role})`}
        </span>
      ),
    },
    {
      header: 'When',
      id: 'when',
      sortable: false,
      cell: (e) => (
        <span className="text-xs text-text-muted whitespace-nowrap">
          {new Date(e.created_at).toLocaleString('en-IN')}
        </span>
      ),
    },
  ], [emails]);

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-text-muted uppercase tracking-wide">Change log</h2>
          <p className="text-xs text-text-muted">Every change to feature switches, grants, roles, CSIR rules, AI models and API keys. Nobody can edit or delete it.</p>
        </div>
        <label className="text-xs text-text-muted">Show{' '}
          <select
            value={entity}
            onChange={e => { setEntity(e.target.value); setPage(1); }}
            className="ml-1 rounded-lg border border-border bg-surface px-2 py-1 text-sm text-text"
          >
            <option value="">All changes</option>
            {Object.entries(ENTITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>

      {error ? (
        <EmptyState variant="error" icon={History} title="Could not load the log" description={error} />
      ) : (
        <DataTable<DisplayEntry>
          data={shown}
          columns={columns}
          keyExtractor={(e) => e.id}
          itemsPerPage={PAGE_SIZE}
          searchable
          searchPlaceholder="Search entity, key, role, action…"
          serverPagination={{
            totalCount,
            page,
            pageSize: PAGE_SIZE,
            onPageChange: setPage,
            onSearchChange: handleSearch,
          }}
        />
      )}
      {!error && !loading && shown.length === 0 && (
        <p className="text-xs text-text-muted text-center">No matching changes found.</p>
      )}
    </Card>
  );
}
