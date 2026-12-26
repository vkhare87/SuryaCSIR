import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Columns2, FileText, List, Plus, Search } from 'lucide-react';
import { useProposals } from '../../contexts/ProposalsContext';
import { useAuth } from '../../contexts/AuthContext';
import { Card, StatCard, Badge } from '../../components/ui/Cards';
import { InsightsStrip } from '../../components/viz/InsightsStrip';
import { Button } from '../../components/ui/Button';
import { DataTable } from '../../components/ui/DataTable';
import { EmptyState } from '../../components/ui/EmptyState';
import { SplitQueueLayout } from '../../components/ui/SplitQueueLayout';
import { canCreateProposal, canEditProposal } from '../../lib/proposals/permissions';
import { PROPOSAL_STATUSES, STATUS_LABELS, STATUS_BADGE_VARIANT } from '../../lib/proposals/constants';
import type { Proposal, ProposalStatus } from '../../types/proposal';

export default function Proposals() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { proposals, isLoading } = useProposals();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'split'>('table');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const rawStatus = searchParams.get('status');
  const statusFilter: 'ALL' | ProposalStatus =
    rawStatus && (PROPOSAL_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as ProposalStatus)
      : 'ALL';
  const onlyMine = searchParams.get('mine') === '1';

  const setStatusFilter = useCallback((nextStatus: 'ALL' | ProposalStatus, nextMine?: boolean) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (nextStatus === 'ALL') next.delete('status');
      else next.set('status', nextStatus);
      if (nextMine !== undefined) {
        if (nextMine) next.set('mine', '1');
        else next.delete('mine');
      }
      return next;
    });
  }, [setSearchParams]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return proposals.filter((p) => {
      const matchesSearch =
        p.title.toLowerCase().includes(q) ||
        (p.acronym ?? '').toLowerCase().includes(q) ||
        p.proposalCode.toLowerCase().includes(q) ||
        p.piName.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'ALL' || p.status === statusFilter;
      const matchesMine = !onlyMine || (!!user && p.createdBy === user.id);
      return matchesSearch && matchesStatus && matchesMine;
    });
  }, [proposals, search, statusFilter, onlyMine, user]);

  const selectedProposal = useMemo(
    () => filtered.find((p) => p.id === selectedId) ?? null,
    [filtered, selectedId],
  );

  const counts = useMemo(() => {
    const myDrafts = user
      ? proposals.filter((p) => p.createdBy === user.id && p.status === 'DRAFT').length
      : 0;
    const underReview = proposals.filter((p) => p.status === 'UNDER_REVIEW').length;
    const approved    = proposals.filter((p) => p.status === 'APPROVED').length;
    const omIssued    = proposals.filter((p) => p.status === 'OM_ISSUED').length;
    return { myDrafts, underReview, approved, omIssued };
  }, [proposals, user]);

  const showCreate = user ? canCreateProposal(user) : false;

  const renderProposalCard = (p: Proposal) => (
    <Card className="h-full flex flex-col bg-surface hover:bg-surface-hover hover:border-terracotta/50 transition-colors">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h3 className="font-bold text-text line-clamp-2" title={p.title}>{p.title}</h3>
          <div className="text-xs text-text-muted mt-0.5 font-mono">{p.proposalCode}</div>
        </div>
        <Badge variant={STATUS_BADGE_VARIANT[p.status]}>{STATUS_LABELS[p.status]}</Badge>
      </div>
      <div className="pt-3 border-t border-border/50 text-xs text-text-muted space-y-1.5 mt-auto">
        <div className="flex items-center justify-between gap-2">
          <span>PI</span>
          <span className="text-text truncate max-w-[160px]" title={p.piName}>{p.piName}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span>Budget</span>
          <span className="text-text">₹{p.requestedBudget.toLocaleString('en-IN')}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span>Created</span>
          <span className="text-text">{new Date(p.createdAt).toLocaleDateString('en-IN')}</span>
        </div>
      </div>
    </Card>
  );

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-text">Project Proposals</h1>
          <p className="text-text-muted text-sm">Track scientist-submitted project proposals.</p>
        </div>
        {showCreate && (
          <Button onClick={() => navigate('/proposals/new')}>
            <Plus className="w-4 h-4 mr-1" /> New Proposal
          </Button>
        )}
      </div>

      <InsightsStrip cols={4}>
        <StatCard title="My Drafts"    value={counts.myDrafts} />
        <StatCard title="Under Review" value={counts.underReview} />
        <StatCard title="Approved"     value={counts.approved} />
        <StatCard title="OM Issued"    value={counts.omIssued} />
      </InsightsStrip>

      <Card className="p-4">
        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
            <input aria-label="Search by title, acronym, code, PI"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title, acronym, code, PI"
              className="w-full pl-10 pr-3 py-2 bg-surface-hover border border-border rounded-lg text-sm text-text"
            />
          </div>
          <select aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ProposalStatus, false)}
            className="px-3 py-2 bg-surface-hover border border-border rounded-lg text-sm text-text"
          >
            <option value="ALL">All statuses</option>
            {PROPOSAL_STATUSES.map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </select>
          <div className="inline-flex rounded-lg border border-border bg-background p-0.5 ml-auto" role="group" aria-label="Proposals view layout">
            <button
              type="button"
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'table' ? 'bg-surface-hover text-terracotta' : 'text-text-muted hover:text-text'
              }`}
            >
              <List size={14} aria-hidden="true" /> Table
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'split'}
              onClick={() => setViewMode('split')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'split' ? 'bg-surface-hover text-terracotta' : 'text-text-muted hover:text-text'
              }`}
            >
              <Columns2 size={14} aria-hidden="true" /> Split Queue
            </button>
          </div>
        </div>
      </Card>

      {isLoading ? (
        <Card className="p-8 text-center text-text-muted">Loading…</Card>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No proposals found"
          description={proposals.length === 0
            ? 'No proposals have been created yet.'
            : 'No proposals match the current filters.'}
        />
      ) : viewMode === 'split' ? (
        <SplitQueueLayout
          list={
            <div className="divide-y divide-border border border-border rounded-2xl bg-surface max-h-[70vh] overflow-y-auto">
              {filtered.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full text-left px-4 py-3 space-y-1 transition-colors hover:bg-surface-hover ${
                    selectedProposal?.id === p.id
                      ? 'bg-surface-hover border-l-2 border-terracotta font-medium'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-text-muted">{p.proposalCode}</span>
                    <Badge variant={STATUS_BADGE_VARIANT[p.status]}>{STATUS_LABELS[p.status]}</Badge>
                  </div>
                  <div className="text-sm text-text line-clamp-1">{p.title}</div>
                  <div className="text-xs text-text-muted truncate">{p.piName} · {p.divisionCode}</div>
                </button>
              ))}
            </div>
          }
          detail={
            selectedProposal ? (
              <Card className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-xs text-text-muted">{selectedProposal.proposalCode}</div>
                    <h2 className="text-lg font-serif font-medium text-text mt-0.5">{selectedProposal.title}</h2>
                  </div>
                  <Badge variant={STATUS_BADGE_VARIANT[selectedProposal.status]}>
                    {STATUS_LABELS[selectedProposal.status]}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs border-y border-border py-3">
                  <div>
                    <span className="block text-text-muted">Principal Investigator</span>
                    <span className="font-medium text-text">{selectedProposal.piName}</span>
                  </div>
                  <div>
                    <span className="block text-text-muted">Division</span>
                    <span className="font-medium text-text">{selectedProposal.divisionCode}</span>
                  </div>
                  <div>
                    <span className="block text-text-muted">Requested Budget</span>
                    <span className="font-medium font-mono text-text">₹{selectedProposal.requestedBudget.toLocaleString('en-IN')}</span>
                  </div>
                </div>
                {selectedProposal.abstract && (
                  <p className="text-sm text-text-muted line-clamp-4 whitespace-pre-wrap">{selectedProposal.abstract}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => navigate(`/proposals/${selectedProposal.id}`)}>
                    Open Proposal
                  </Button>
                  {user && canEditProposal(user, selectedProposal) && (
                    <Button variant="secondary" onClick={() => navigate(`/proposals/${selectedProposal.id}/edit`)}>
                      Edit Draft
                    </Button>
                  )}
                </div>
              </Card>
            ) : (
              <Card className="p-8 text-center text-sm text-text-muted">
                Select a proposal from the queue to inspect summary details and take action.
              </Card>
            )
          }
        />
      ) : (
        <DataTable<Proposal>
          data={filtered}
          keyExtractor={(p) => p.id}
          onRowClick={(p) => navigate(`/proposals/${p.id}`)}
          renderGridItem={renderProposalCard}
          filterPresets={[
            { id: 'all', label: 'All', active: statusFilter === 'ALL' && !onlyMine, onClick: () => setStatusFilter('ALL', false) },
            { id: 'mine', label: 'My Drafts', active: onlyMine && statusFilter === 'DRAFT', onClick: () => setStatusFilter('DRAFT', true) },
            { id: 'under_review', label: 'Under Review', active: statusFilter === 'UNDER_REVIEW', onClick: () => setStatusFilter('UNDER_REVIEW', false) },
            { id: 'approved', label: 'Approved', active: statusFilter === 'APPROVED', onClick: () => setStatusFilter('APPROVED', false) },
            { id: 'om_issued', label: 'OM Issued', active: statusFilter === 'OM_ISSUED', onClick: () => setStatusFilter('OM_ISSUED', false) },
          ]}
          columns={[
            { header: 'Code',    cell: (p) => p.proposalCode },
            { header: 'Title',   cell: (p) => p.title },
            { header: 'PI',      cell: (p) => p.piName },
            { header: 'Status',  cell: (p) => (
              <Badge variant={STATUS_BADGE_VARIANT[p.status]}>{STATUS_LABELS[p.status]}</Badge>
            ) },
            { header: 'Budget',  cell: (p) => `₹${p.requestedBudget.toLocaleString('en-IN')}` },
            { header: 'Created', cell: (p) => new Date(p.createdAt).toLocaleDateString('en-IN') },
          ]}
        />
      )}
    </div>
  );
}
