import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, GitBranch } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { Card } from '../ui/Cards';
import { buildChains, fetchChainProposals, type ChainProposal } from '../../lib/proposals/chain';
import { STATUS_LABELS } from '../../lib/proposals/constants';
import type { ProposalStatus } from '../../types/proposal';
import { friendlyError } from '../../lib/errors';

/** 7.3: each proposal's path to a project and a technology transfer, with the reason it stopped. */
export function BusinessCaseChainCard() {
  const { projects, techTransfers } = useData();
  const [proposals, setProposals] = useState<ChainProposal[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { fetchChainProposals().then(setProposals, (e) => setError(friendlyError(e))); }, []);
  const chains = useMemo(() => buildChains(proposals, projects, techTransfers), [proposals, projects, techTransfers]);

  return (
    <Card className="p-4 space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
        <GitBranch size={13} /> Proposal → project → technology transfer
      </h2>
      {error && <p className="text-xs text-danger">{error}</p>}
      {chains.length === 0 ? (
        <p className="text-xs text-text-muted">No proposals you can see.</p>
      ) : (
        <ul className="divide-y divide-border text-xs">
          {chains.slice(0, 50).map((c) => (
            <li key={c.proposal.id} className="py-2 flex flex-wrap items-center gap-1.5">
              <Link to={`/proposals/${c.proposal.id}`} className="font-mono text-text hover:underline">{c.proposal.proposal_code}</Link>
              <span className="text-text truncate max-w-64">{c.proposal.title}</span>
              <span className="text-text-muted">({STATUS_LABELS[c.proposal.status as ProposalStatus] ?? c.proposal.status})</span>
              {c.project && (
                <>
                  <ArrowRight size={12} className="text-text-muted" />
                  <Link to={`/projects/${encodeURIComponent(c.project.ProjectID)}`} className="font-mono text-text hover:underline">{c.project.ProjectNo}</Link>
                  <span className="text-text-muted">{c.project.ProjectStatus}</span>
                </>
              )}
              {c.transfers.map((t) => (
                <span key={t.id} className="flex items-center gap-1.5">
                  <ArrowRight size={12} className="text-text-muted" />
                  <span className="text-archive-green">{t.licensee}</span>
                  <span className="text-text-muted">{t.status}{t.valueLakhs != null ? ` · ₹${t.valueLakhs} L` : ''}</span>
                </span>
              ))}
              {c.stoppedAt && <span className="text-turmeric">· {c.stoppedAt}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
