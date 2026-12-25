import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search, Filter, Ticket as TicketIcon, AlertTriangle, CheckCircle2,
  Clock, RotateCcw, Inbox, Plus, BarChart3, Columns2, LayoutGrid,
} from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useAuth } from '../../contexts/AuthContext';
import { Card, Badge } from '../../components/ui/Cards';
import { Button } from '../../components/ui/Button';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { SplitQueueLayout } from '../../components/ui/SplitQueueLayout';
import { InsightsStrip } from '../../components/viz/InsightsStrip';
import { KpiTile } from '../../components/viz/KpiTile';
import { MiniBar } from '../../components/viz/MiniBar';
import { FilterChip } from '../../components/viz/FilterChip';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../components/ui/Tabs';
import { useChartFilter } from '../../utils/useChartFilter';
import { applyChartFilter } from '../../utils/applyChartFilter';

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
import { AGE_BUCKETS, ageBucket, agingCounts, isOpenTicket, type AgeBucket } from '../../lib/helpdesk/aging';
import type { TicketStatus, TicketCategory, TicketUrgency } from '../../types';

const STATUS_VARIANT: Record<TicketStatus, 'info' | 'warning' | 'success' | 'neutral'> = {
  Open: 'warning',
  InProgress: 'info',
  Resolved: 'success',
  Closed: 'neutral',
};

export default function TicketList() {
  const { tickets, staff, refreshSlice, isLoading, error } = useData();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [searchTerm, setSearchTerm] = useState('');
  const [layoutMode, setLayoutMode] = useState<'grid' | 'split'>('grid');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [ageFilter, setAgeFilter] = useState<AgeBucket | null>(null);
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

  // Keyed by auth user id — ticket actor columns hold auth.users.id
  // (20260725000002), not staff."ID".
  const staffById = useMemo(() => {
    const m = new Map<string, string>();
    staff.forEach((s) => { if (s.user_id) m.set(s.user_id, s.Name); });
    return m;
  }, [staff]);

  const visibleTickets = useMemo(() => {
    if (!user) return [];
    if (seesAll) return tickets;
    return tickets.filter((t) => t.submitted_by === user.id || t.assigned_to === user.id);
  }, [tickets, user, seesAll]);

  const filteredTickets = useMemo(() => {
    const term = searchTerm.toLowerCase();
    const base = visibleTickets
      .filter((t) => {
        if (statusFilter !== 'All' && t.status !== statusFilter) return false;
        if (urgencyFilter !== 'All' && t.urgency !== urgencyFilter) return false;
        if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
        if (scopeFilter === 'mine' && user && t.submitted_by !== user.id && t.assigned_to !== user.id) return false;
        if (ageFilter && (!isOpenTicket(t) || ageBucket(t.created_at, now) !== ageFilter)) return false;
        if (term) {
          const inSubject = t.subject.toLowerCase().includes(term);
          const inToken = t.token.toLowerCase().includes(term);
          const inDesc = t.description.toLowerCase().includes(term);
          if (!inSubject && !inToken && !inDesc) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const us = URGENCY_SORT_ORDER.indexOf(a.urgency) - URGENCY_SORT_ORDER.indexOf(b.urgency);
        if (us !== 0) return us;
        const ss = STATUS_SORT_ORDER.indexOf(a.status) - STATUS_SORT_ORDER.indexOf(b.status);
        if (ss !== 0) return ss;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
    return applyChartFilter(base, filter, {
      status: (t) => t.status,
      urgency: (t) => t.urgency,
      category: (t) => t.category,
      assignee: (t) => t.assigned_to,
    });
  }, [visibleTickets, searchTerm, statusFilter, urgencyFilter, categoryFilter, scopeFilter, ageFilter, now, user, filter]);

  const aging = useMemo(() => agingCounts(visibleTickets, now), [visibleTickets, now]);

  const kpis = useMemo(() => ({
    total: visibleTickets.length,
    open: visibleTickets.filter((t) => t.status === 'Open').length,
    inProgress: visibleTickets.filter((t) => t.status === 'InProgress').length,
    critical: visibleTickets.filter((t) => t.urgency === 'Critical' && t.status !== 'Closed').length,
    resolved: visibleTickets.filter((t) => t.status === 'Resolved').length,
  }), [visibleTickets]);

  const urgencyMix = useMemo(
    () => URGENCY_SORT_ORDER.map((u) => ({
      label: u,
      value: visibleTickets.filter((t) => t.urgency === u && t.status !== 'Closed').length,
    })),
    [visibleTickets],
  );

  const clearFilters = () => {
    setSearchTerm('');
    setAgeFilter(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('status');
      next.delete('urgency');
      next.delete('category');
      next.delete('scope');
      return next;
    });
  };

  const selectedTicket = useMemo(
    () => filteredTickets.find((t) => t.id === selectedTicketId) ?? null,
    [filteredTickets, selectedTicketId],
  );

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
            onClick={() => setAgeFilter(ageFilter === b ? null : b)}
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

      {isLoading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      )}

      {!isLoading && error && visibleTickets.length === 0 && (
        <div className="space-y-3">
          <EmptyState
            variant="error"
            title="Couldn't load tickets"
            description={error}
          />
          <div className="flex justify-center">
            <Button variant="secondary" size="sm" onClick={() => void refreshSlice('tickets')}>
              Retry
            </Button>
          </div>
        </div>
      )}

      {!isLoading && !error && visibleTickets.length === 0 && (
        <EmptyState
          icon={TicketIcon}
          title="No tickets yet"
          description="Helpdesk tickets you submit or are assigned to will appear here."
        />
      )}

      {!isLoading && visibleTickets.length > 0 && filteredTickets.length === 0 && (
        <div className="flex flex-col items-center justify-center min-h-[40vh] text-center space-y-2">
          <Search size={48} className="text-text-muted" />
          <p className="text-text-muted">No tickets match your filters.</p>
          <button onClick={clearFilters} className="text-sm text-terracotta hover:underline inline-flex items-center gap-1">
            <RotateCcw size={12} /> Clear all filters
          </button>
        </div>
      )}

      {!isLoading && filteredTickets.length > 0 && layoutMode === 'split' && (
        <SplitQueueLayout
          list={
            <div className="divide-y divide-border border border-border rounded-2xl bg-surface max-h-[70vh] overflow-y-auto">
              {filteredTickets.map((t) => {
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
                    <span className="font-medium text-text">{staffById.get(selectedTicket.submitted_by) ?? selectedTicket.submitted_by}</span>
                  </div>
                  <div>
                    <span className="block text-text-muted">Assignee</span>
                    <span className="font-medium text-text">{selectedTicket.assigned_to ? (staffById.get(selectedTicket.assigned_to) ?? selectedTicket.assigned_to) : 'Unassigned'}</span>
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
      )}

      {!isLoading && filteredTickets.length > 0 && layoutMode === 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTickets.map((t) => {
            const urgency = URGENCY_COLORS[t.urgency];
            const submitterName = staffById.get(t.submitted_by) ?? t.submitted_by;
            const assigneeName = t.assigned_to ? (staffById.get(t.assigned_to) ?? t.assigned_to) : 'Unassigned';
            return (
              <button
                key={t.id}
                onClick={() => navigate(`/helpdesk/${t.id}`)}
                className="text-left"
              >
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
              </button>
            );
          })}
        </div>
      )}

      {!isLoading && filteredTickets.length > 0 && (
        <div className="text-xs text-text-muted px-1">
          Showing {filteredTickets.length} of {visibleTickets.length} ticket{visibleTickets.length === 1 ? '' : 's'}
        </div>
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
