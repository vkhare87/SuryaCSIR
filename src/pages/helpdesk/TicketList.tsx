import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search, Filter, Ticket as TicketIcon, AlertTriangle, CheckCircle2,
  Clock, RotateCcw, Inbox, Plus, BarChart3, Columns2, LayoutGrid,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { Card, Badge } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { DataTable, type Column } from '../../components/ui/DataTable';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { SplitQueueLayout } from '../../components/ui/SplitQueueLayout';
import { InsightsStrip } from '../../components/viz/InsightsStrip';
import { KpiTile } from '../../components/viz/KpiTile';
import { MiniBar } from '../../components/viz/MiniBar';
import { FilterChip } from '../../components/viz/FilterChip';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../components/ui/Tabs';
import { useChartFilter } from '../../utils/useChartFilter';
import { supabase } from '../../utils/supabaseClient';
import { mapTicketRow } from '../../utils/dataMapper';
import { fetchServerPage, toPrefixTsQuery } from '../../lib/data/serverPage';
import { friendlyError } from '../../lib/errors';

const HelpdeskAnalytics = lazy(() => import('./Analytics'));

const TICKET_DIM_LABELS: Record<string, string> = {
  status: 'Status',
  urgency: 'Urgency',
  category: 'Category',
  assignee: 'Assignee',
};
import {
  URGENCY_COLORS, CATEGORY_CONFIG,
  URGENCY_SORT_ORDER, STATUS_SORT_ORDER,
} from '../../lib/helpdesk/constants';
import { canViewAllTickets } from '../../lib/helpdesk/permissions';
import { AGE_BUCKETS, agingCounts, type AgeBucket } from '../../lib/helpdesk/aging';
import type { Ticket, TicketStatus, TicketCategory, TicketUrgency } from '../../types';

const STATUS_VARIANT: Record<TicketStatus, 'info' | 'warning' | 'success' | 'neutral'> = {
  Open: 'warning',
  InProgress: 'info',
  Resolved: 'success',
  Closed: 'neutral',
};

const TICKET_PAGE_SIZE = 18;
const HOUR_MS = 3_600_000;

export default function TicketList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [layoutMode, setLayoutMode] = useState<'grid' | 'split'>('grid');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ageFilter, setAgeFilter] = useState<AgeBucket | null>(null);
  const [pageTickets, setPageTickets] = useState<Ticket[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loadingPage, setLoadingPage] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [actorNames, setActorNames] = useState<Record<string, string>>({});
  const [kpis, setKpis] = useState({ total: 0, open: 0, inProgress: 0, critical: 0, resolved: 0 });
  const [urgencyMix, setUrgencyMix] = useState<{ label: string; value: number }[]>(
    () => URGENCY_SORT_ORDER.map((u) => ({ label: u, value: 0 })),
  );
  const [aging, setAging] = useState<Record<AgeBucket, number>>({ '<24h': 0, '1–3d': 0, '3–7d': 0, '>7d': 0 });
  const now = useMemo(() => new Date(), []);

  const rawStatus = searchParams.get('status');
  const statusFilter: TicketStatus | 'All' =
    rawStatus && (STATUS_SORT_ORDER as readonly string[]).includes(rawStatus)
      ? (rawStatus as TicketStatus)
      : 'All';
  const rawUrgency = searchParams.get('urgency');
  const urgencyFilter: TicketUrgency | 'All' =
    rawUrgency && (URGENCY_SORT_ORDER as readonly string[]).includes(rawUrgency)
      ? (rawUrgency as TicketUrgency)
      : 'All';
  const rawCat = searchParams.get('category');
  const categoryFilter: TicketCategory | 'All' =
    rawCat && CATEGORY_CONFIG.some((c) => c.value === rawCat)
      ? (rawCat as TicketCategory)
      : 'All';
  const scopeFilter: 'all' | 'mine' = searchParams.get('scope') === 'mine' ? 'mine' : 'all';

  const updateParam = useCallback((key: string, val: string, defaultVal: string) => {
    setPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (val === defaultVal) next.delete(key);
      else next.set(key, val);
      return next;
    });
  }, [setSearchParams]);

  const setStatusFilter = useCallback((v: TicketStatus | 'All') => updateParam('status', v, 'All'), [updateParam]);
  const setUrgencyFilter = useCallback((v: TicketUrgency | 'All') => updateParam('urgency', v, 'All'), [updateParam]);
  const setCategoryFilter = useCallback((v: TicketCategory | 'All') => updateParam('category', v, 'All'), [updateParam]);
  const setScopeFilter = useCallback((v: 'all' | 'mine') => updateParam('scope', v, 'all'), [updateParam]);
  const { filter, clearFilter } = useChartFilter();

  const seesAll = user ? canViewAllTickets(user) : false;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  // Fetch server-paginated tickets and actor names for the current page only.
  useEffect(() => {
    if (!supabase || !user) {
      setPageTickets([]);
      setTotalCount(0);
      return;
    }
    const client = supabase;
    let cancelled = false;
    setLoadingPage(true);
    setPageError(null);

    let query = client
      .from('tickets')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true });

    if (statusFilter !== 'All') query = query.eq('status', statusFilter);
    if (urgencyFilter !== 'All') query = query.eq('urgency', urgencyFilter);
    if (categoryFilter !== 'All') query = query.eq('category', categoryFilter);
    if (!seesAll || scopeFilter === 'mine') {
      query = query.or(`submitted_by.eq.${user.id},assigned_to.eq.${user.id}`);
    }
    if (filter?.dim === 'status') query = query.eq('status', filter.value);
    if (filter?.dim === 'urgency') query = query.eq('urgency', filter.value);
    if (filter?.dim === 'category') query = query.eq('category', filter.value);
    if (filter?.dim === 'assignee') query = query.eq('assigned_to', filter.value);

    if (ageFilter) {
      query = query.in('status', ['Open', 'InProgress']);
      const nowMs = now.getTime();
      if (ageFilter === '<24h') {
        query = query.gt('created_at', new Date(nowMs - 24 * HOUR_MS).toISOString());
      } else if (ageFilter === '1–3d') {
        query = query
          .lte('created_at', new Date(nowMs - 24 * HOUR_MS).toISOString())
          .gt('created_at', new Date(nowMs - 72 * HOUR_MS).toISOString());
      } else if (ageFilter === '3–7d') {
        query = query
          .lte('created_at', new Date(nowMs - 72 * HOUR_MS).toISOString())
          .gt('created_at', new Date(nowMs - 168 * HOUR_MS).toISOString());
      } else {
        query = query.lte('created_at', new Date(nowMs - 168 * HOUR_MS).toISOString());
      }
    }

    const tsQuery = toPrefixTsQuery(debouncedSearch);
    if (tsQuery) query = query.textSearch('search_tsv', tsQuery, { config: 'simple' });

    void (async () => {
      const res = await fetchServerPage<Record<string, unknown>>(query, { page, pageSize: TICKET_PAGE_SIZE });
      if (cancelled) return;
      if (res.error) {
        setPageError(friendlyError(res.error));
        setPageTickets([]);
        setTotalCount(0);
        setLoadingPage(false);
        return;
      }
      const mapped = res.rows.map(mapTicketRow);
      setPageTickets(mapped);
      setTotalCount(res.totalCount);
      setLoadingPage(false);

      const ids = [...new Set(mapped.flatMap((t) => [t.submitted_by, t.assigned_to]).filter((id): id is string => Boolean(id)))];
      if (ids.length === 0) {
        setActorNames({});
        return;
      }
      const { data: staffRows } = await client.from('staff').select('user_id, Name').in('user_id', ids);
      if (cancelled || !staffRows) return;
      const map: Record<string, string> = {};
      for (const s of staffRows as { user_id: string | null; Name: string | null }[]) {
        if (s.user_id && s.Name) map[s.user_id] = s.Name;
      }
      setActorNames(map);
    })();

    return () => { cancelled = true; };
  }, [user, seesAll, statusFilter, urgencyFilter, categoryFilter, scopeFilter, ageFilter, filter, debouncedSearch, page, reloadTick, now]);

  // Lightweight KPI summary (head counts + open-ticket metadata for aging/urgency mix).
  useEffect(() => {
    if (!supabase || !user) return;
    const client = supabase;
    let cancelled = false;
    const scope = <T extends { or: (f: string) => T }>(q: T): T =>
      seesAll ? q : q.or(`submitted_by.eq.${user.id},assigned_to.eq.${user.id}`);

    void Promise.all([
      scope(client.from('tickets').select('id', { count: 'exact', head: true })),
      scope(client.from('tickets').select('id', { count: 'exact', head: true }).eq('status', 'Open')),
      scope(client.from('tickets').select('id', { count: 'exact', head: true }).eq('status', 'InProgress')),
      scope(client.from('tickets').select('id', { count: 'exact', head: true }).eq('urgency', 'Critical').neq('status', 'Closed')),
      scope(client.from('tickets').select('id', { count: 'exact', head: true }).eq('status', 'Resolved')),
      scope(client.from('tickets').select('urgency, status, created_at').in('status', ['Open', 'InProgress'])),
    ]).then(([totRes, openRes, inProgRes, critRes, resRes, activeRes]) => {
      if (cancelled) return;
      setKpis({
        total: totRes.count ?? 0,
        open: openRes.count ?? 0,
        inProgress: inProgRes.count ?? 0,
        critical: critRes.count ?? 0,
        resolved: resRes.count ?? 0,
      });
      const activeRows = (activeRes.data ?? []) as Pick<Ticket, 'urgency' | 'status' | 'created_at'>[];
      setAging(agingCounts(activeRows, now));
      setUrgencyMix(
        URGENCY_SORT_ORDER.map((u) => ({
          label: u,
          value: activeRows.filter((t) => t.urgency === u).length,
        })),
      );
    });
    return () => { cancelled = true; };
  }, [user, seesAll, reloadTick, now]);

  const clearFilters = () => {
    setSearchTerm('');
    setDebouncedSearch('');
    setAgeFilter(null);
    setPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('status');
      next.delete('urgency');
      next.delete('category');
      next.delete('scope');
      return next;
    });
  };

  const hasActiveFilters =
    statusFilter !== 'All' || urgencyFilter !== 'All' || categoryFilter !== 'All' ||
    scopeFilter === 'mine' || ageFilter !== null || Boolean(debouncedSearch) || Boolean(filter);

  const selectedTicket = useMemo(
    () => pageTickets.find((t) => t.id === selectedTicketId) ?? null,
    [pageTickets, selectedTicketId],
  );

  const ticketColumns = useMemo<Column<Ticket>[]>(() => [
    {
      header: 'Token',
      id: 'token',
      sortable: false,
      cell: (t) => <span className="font-mono text-xs text-text-muted">{t.token}</span>,
    },
    {
      header: 'Subject',
      id: 'subject',
      sortable: false,
      cell: (t) => (
        <div className="max-w-md min-w-0">
          <div className="font-medium text-text line-clamp-1">{t.subject}</div>
          <div className="text-xs text-text-muted line-clamp-1">{t.description}</div>
        </div>
      ),
    },
    {
      header: 'Urgency',
      id: 'urgency',
      sortable: false,
      cell: (t) => {
        const urgency = URGENCY_COLORS[t.urgency];
        return (
          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${urgency.bg} ${urgency.text}`}>
            {urgency.label}
          </span>
        );
      },
    },
    {
      header: 'Status',
      id: 'status',
      sortable: false,
      cell: (t) => <Badge variant={STATUS_VARIANT[t.status]}>{t.status}</Badge>,
    },
    {
      header: 'Category',
      id: 'category',
      sortable: false,
      cell: (t) => (
        <span className="text-xs text-text-muted">
          {CATEGORY_CONFIG.find((c) => c.value === t.category)?.label ?? t.category}
        </span>
      ),
    },
    {
      header: 'Created',
      id: 'created_at',
      sortable: false,
      cell: (t) => (
        <span className="text-xs text-text-muted whitespace-nowrap">
          {new Date(t.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
      ),
    },
  ], []);

  const renderTicketCard = useCallback((t: Ticket) => {
    const urgency = URGENCY_COLORS[t.urgency];
    const submitterName = actorNames[t.submitted_by] ?? t.submitted_by;
    const assigneeName = t.assigned_to ? (actorNames[t.assigned_to] ?? t.assigned_to) : 'Unassigned';
    return (
      <Card className="h-full hover:border-terracotta transition-colors">
        <div className="flex flex-col h-full gap-3">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-mono text-text-muted">{t.token}</span>
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${urgency.bg} ${urgency.text}`}>
              {urgency.label}
            </span>
          </div>
          <h3 className="text-base font-[500] text-text font-serif leading-snug line-clamp-2">{t.subject}</h3>
          <p className="text-sm text-text-muted line-clamp-2 flex-1">{t.description}</p>
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-border text-xs">
            <Badge variant={STATUS_VARIANT[t.status]}>{t.status}</Badge>
            <span className="text-text-muted truncate">
              {CATEGORY_CONFIG.find((c) => c.value === t.category)?.label ?? t.category}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted">
            <span className="truncate">From: {submitterName}</span>
            <span className="truncate">→ {assigneeName}</span>
          </div>
          <span className="text-[10px] text-text-muted">
            {new Date(t.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          </span>
        </div>
      </Card>
    );
  }, [actorNames]);

  const totalPages = Math.max(1, Math.ceil(totalCount / TICKET_PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-[500] text-text font-serif">Helpdesk</h1>
          <p className="text-text-muted mt-1">Support tickets and grievance tracking</p>
        </div>
        {user && (
          <button
            onClick={() => navigate('/helpdesk/new')}
            className="inline-flex items-center gap-2 px-4 py-2 bg-terracotta text-ivory rounded-lg text-sm font-medium hover:bg-terracotta-hover transition-colors"
          >
            <Plus size={16} />
            New Ticket
          </button>
        )}
      </div>

      <InsightsStrip>
        <KpiTile
          label="Total"
          value={kpis.total}
          sublabel="tickets"
          icon={<TicketIcon size={16} />}
          accent="brand"
        >
          <MiniBar data={urgencyMix} height={28} />
        </KpiTile>
        <KpiTile
          label="Open"
          value={kpis.open}
          sublabel="awaiting"
          icon={<Inbox size={16} />}
          accent="warning"
        />
        <KpiTile
          label="In Progress"
          value={kpis.inProgress}
          sublabel="active"
          icon={<Clock size={16} />}
          accent="neutral"
        />
        <KpiTile
          label="Critical"
          value={kpis.critical}
          sublabel="urgent open"
          icon={<AlertTriangle size={16} />}
          accent="negative"
        />
        <KpiTile
          label="Resolved"
          value={kpis.resolved}
          sublabel="done"
          icon={<CheckCircle2 size={16} />}
          accent="positive"
        />
      </InsightsStrip>

      <div role="group" aria-label="Open tickets by age" className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-xs uppercase tracking-wide text-text-muted">Open tickets by age</span>
        {AGE_BUCKETS.map((b) => (
          <button
            key={b}
            type="button"
            aria-pressed={ageFilter === b}
            onClick={() => { setPage(1); setAgeFilter(ageFilter === b ? null : b); }}
            className={`px-3 py-1 rounded-lg border ${ageFilter === b ? 'border-terracotta text-terracotta' : 'border-border text-text-muted hover:text-text'}`}
          >
            {b} <span className="font-mono tabular-nums text-text">{aging[b]}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
          <input aria-label="Search by token, subject, description"
            type="text"
            placeholder="Search by token, subject, description..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 pr-4 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm w-full sm:w-72"
          />
        </div>
        <div className="relative">
          <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
          <select aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TicketStatus | 'All')}
            className="w-full sm:w-auto sm:max-w-xs max-w-full pl-9 pr-8 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm appearance-none cursor-pointer"
          >
            <option value="All">All Status</option>
            {STATUS_SORT_ORDER.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="relative">
          <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
          <select aria-label="Filter by urgency"
            value={urgencyFilter}
            onChange={(e) => setUrgencyFilter(e.target.value as TicketUrgency | 'All')}
            className="w-full sm:w-auto sm:max-w-xs max-w-full pl-9 pr-8 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm appearance-none cursor-pointer"
          >
            <option value="All">All Urgency</option>
            {URGENCY_SORT_ORDER.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </div>
        <div className="relative">
          <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted w-4 h-4" />
          <select aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as TicketCategory | 'All')}
            className="w-full sm:w-auto sm:max-w-xs max-w-full pl-9 pr-8 py-2 bg-surface border border-border rounded-lg focus:ring-2 focus:ring-focus-blue outline-none text-sm appearance-none cursor-pointer"
          >
            <option value="All">All Categories</option>
            {CATEGORY_CONFIG.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        {seesAll && (
          <div className="inline-flex rounded-lg border border-border overflow-hidden text-sm">
            <button
              onClick={() => setScopeFilter('all')}
              className={`px-3 py-2 ${scopeFilter === 'all' ? 'bg-surface-hover text-text' : 'bg-surface text-text-muted hover:text-text'}`}
            >
              All
            </button>
            <button
              onClick={() => setScopeFilter('mine')}
              className={`px-3 py-2 border-l border-border ${scopeFilter === 'mine' ? 'bg-surface-hover text-text' : 'bg-surface text-text-muted hover:text-text'}`}
            >
              Mine
            </button>
          </div>
        )}
        <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 ml-auto" role="group" aria-label="Ticket view layout">
          <button
            type="button"
            aria-pressed={layoutMode === 'grid'}
            onClick={() => setLayoutMode('grid')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              layoutMode === 'grid' ? 'bg-surface-hover text-terracotta' : 'text-text-muted hover:text-text'
            }`}
          >
            <LayoutGrid size={14} aria-hidden="true" /> Grid
          </button>
          <button
            type="button"
            aria-pressed={layoutMode === 'split'}
            onClick={() => setLayoutMode('split')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              layoutMode === 'split' ? 'bg-surface-hover text-terracotta' : 'text-text-muted hover:text-text'
            }`}
          >
            <Columns2 size={14} aria-hidden="true" /> Split Queue
          </button>
        </div>
      </div>

      <Tabs defaultValue="table">
        <TabsList>
          <TabsTrigger value="table">Table</TabsTrigger>
          <TabsTrigger value="analytics">
            <BarChart3 size={12} className="inline mr-1" />
            Analytics
          </TabsTrigger>
        </TabsList>

        <TabsContent value="table" className="mt-4 space-y-3">
          <FilterChip filter={filter} onClear={clearFilter} labelMap={TICKET_DIM_LABELS} />

      {loadingPage && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      )}

      {!loadingPage && pageError && pageTickets.length === 0 && (
        <div className="space-y-3">
          <EmptyState
            variant="error"
            title="Couldn't load tickets"
            description={pageError}
          />
          <div className="flex justify-center">
            <Button variant="secondary" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
              Retry
            </Button>
          </div>
        </div>
      )}

      {!loadingPage && !pageError && pageTickets.length === 0 && !hasActiveFilters && (
        <EmptyState
          icon={TicketIcon}
          title="No tickets yet"
          description="Helpdesk tickets you submit or are assigned to will appear here."
        />
      )}

      {!loadingPage && !pageError && pageTickets.length === 0 && hasActiveFilters && (
        <div className="flex flex-col items-center justify-center min-h-[40vh] text-center space-y-2">
          <Search size={48} className="text-text-muted" />
          <p className="text-text-muted">No tickets match your filters.</p>
          <button onClick={clearFilters} className="text-sm text-terracotta hover:underline inline-flex items-center gap-1">
            <RotateCcw size={12} /> Clear all filters
          </button>
        </div>
      )}

      {!loadingPage && pageTickets.length > 0 && layoutMode === 'split' && (
        <div className="space-y-3">
          <SplitQueueLayout
            list={
              <div className="divide-y divide-border border border-border rounded-2xl bg-surface max-h-[70vh] overflow-y-auto">
                {pageTickets.map((t) => {
                  const urgency = URGENCY_COLORS[t.urgency];
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTicketId(t.id)}
                      className={`w-full text-left px-4 py-3 space-y-1 transition-colors hover:bg-surface-hover ${
                        selectedTicket?.id === t.id
                          ? 'bg-surface-hover border-l-2 border-terracotta font-medium'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-text-muted">{t.token}</span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${urgency.bg} ${urgency.text}`}>
                          {urgency.label}
                        </span>
                      </div>
                      <div className="text-sm text-text line-clamp-1">{t.subject}</div>
                      <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
                        <Badge variant={STATUS_VARIANT[t.status]}>{t.status}</Badge>
                        <span>{CATEGORY_CONFIG.find((c) => c.value === t.category)?.label ?? t.category}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            }
            detail={
              selectedTicket ? (
                <Card className="p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-xs text-text-muted">{selectedTicket.token}</div>
                      <h2 className="text-lg font-serif font-medium text-text mt-0.5">{selectedTicket.subject}</h2>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant={STATUS_VARIANT[selectedTicket.status]}>{selectedTicket.status}</Badge>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs border-y border-border py-3">
                    <div>
                      <span className="block text-text-muted">From</span>
                      <span className="font-medium text-text">{actorNames[selectedTicket.submitted_by] ?? selectedTicket.submitted_by}</span>
                    </div>
                    <div>
                      <span className="block text-text-muted">Assignee</span>
                      <span className="font-medium text-text">{selectedTicket.assigned_to ? (actorNames[selectedTicket.assigned_to] ?? selectedTicket.assigned_to) : 'Unassigned'}</span>
                    </div>
                    <div>
                      <span className="block text-text-muted">Created</span>
                      <span className="font-medium text-text">{new Date(selectedTicket.created_at).toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                  <p className="text-sm text-text-muted whitespace-pre-wrap">{selectedTicket.description}</p>
                  <Button onClick={() => navigate(`/helpdesk/${selectedTicket.id}`)}>
                    Open Full Thread
                  </Button>
                </Card>
              ) : (
                <Card className="p-8 text-center text-sm text-text-muted">
                  Select a ticket from the queue to inspect its details and open the resolution thread.
                </Card>
              )
            }
          />
          {totalCount > TICKET_PAGE_SIZE && (
            <div className="flex items-center justify-between text-xs text-text-muted px-1">
              <span>Showing {(page - 1) * TICKET_PAGE_SIZE + 1}–{Math.min(page * TICKET_PAGE_SIZE, totalCount)} of {totalCount}</span>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Previous
                </Button>
                <span className="font-mono">{page} / {totalPages}</span>
                <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {!loadingPage && pageTickets.length > 0 && layoutMode === 'grid' && (
        <DataTable<Ticket>
          data={pageTickets}
          columns={ticketColumns}
          keyExtractor={(t) => t.id}
          itemsPerPage={TICKET_PAGE_SIZE}
          renderGridItem={renderTicketCard}
          onRowClick={(t) => navigate(`/helpdesk/${t.id}`)}
          serverPagination={{
            totalCount,
            page,
            pageSize: TICKET_PAGE_SIZE,
            onPageChange: setPage,
          }}
        />
      )}
        </TabsContent>

        <TabsContent value="analytics" className="mt-4">
          <Suspense fallback={<div className="text-sm text-text-muted py-12 text-center">Loading analytics…</div>}>
            <HelpdeskAnalytics />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  );
}
