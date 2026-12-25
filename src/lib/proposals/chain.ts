import { supabase } from '../../utils/supabaseClient';
import type { ProjectInfo, TechTransfer } from '../../types';

// 7.3 OM Phase 2/3: proposal → project → technology transfer in one line, keeping why a proposal stopped.

export interface ChainProposal {
  id: string;
  proposal_code: string;
  title: string;
  status: string;
  division_code: string | null;
  rejection_reason: string | null;
  revision_notes: string | null;
  project_id: string | null;
  linked_project_no: string | null;
}

export interface BusinessCaseChain {
  proposal: ChainProposal;
  project: Pick<ProjectInfo, 'ProjectID' | 'ProjectNo' | 'ProjectName' | 'ProjectStatus'> | null;
  transfers: Pick<TechTransfer, 'id' | 'technologyTitle' | 'licensee' | 'status' | 'valueLakhs'>[];
  /** Where the chain stopped, in plain words, or null if it reached a transfer. */
  stoppedAt: string | null;
}

export async function fetchChainProposals(): Promise<ChainProposal[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('proposals')
    .select('id, proposal_code, title, status, division_code, rejection_reason, revision_notes, project_id, linked_project_no')
    .eq('archived', false)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as ChainProposal[];
}

export function buildChains(proposals: ChainProposal[], projects: ProjectInfo[], transfers: TechTransfer[]): BusinessCaseChain[] {
  const byId = new Map(projects.map((p) => [p.ProjectID, p]));
  return proposals.map((proposal) => {
    const project = (proposal.project_id && byId.get(proposal.project_id))
      || (proposal.linked_project_no && projects.find((p) => p.ProjectNo === proposal.linked_project_no))
      || null;
    const tt = project
      ? transfers.filter((t) => t.projectId === project.ProjectID || (!t.projectId && t.linkedProjectNo === project.ProjectNo))
      : [];
    let stoppedAt: string | null = null;
    if (proposal.status === 'REJECTED') stoppedAt = `Declined: ${proposal.rejection_reason || 'no reason recorded'}`;
    else if (proposal.status === 'REVISION_REQUESTED') stoppedAt = `Deferred for revision: ${proposal.revision_notes || 'no notes recorded'}`;
    else if (!project) stoppedAt = 'No project yet';
    else if (tt.length === 0) stoppedAt = 'No technology transfer yet';
    return {
      proposal,
      project: project ? { ProjectID: project.ProjectID, ProjectNo: project.ProjectNo, ProjectName: project.ProjectName, ProjectStatus: project.ProjectStatus } : null,
      transfers: tt.map((t) => ({ id: t.id, technologyTitle: t.technologyTitle, licensee: t.licensee, status: t.status, valueLakhs: t.valueLakhs })),
      stoppedAt,
    };
  });
}
