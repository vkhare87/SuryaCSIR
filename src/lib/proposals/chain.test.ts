import { describe, it, expect } from 'vitest';
import { buildChains, type ChainProposal } from './chain';
import type { ProjectInfo, TechTransfer } from '../../types';

const p = (o: Partial<ChainProposal>): ChainProposal => ({
  id: 'x', proposal_code: 'P-1', title: 't', status: 'SUBMITTED', division_code: 'D1',
  rejection_reason: null, revision_notes: null, project_id: null, linked_project_no: null, ...o,
});
const projects = [
  { ProjectID: 'PR1', ProjectNo: 'HCP0001', ProjectName: 'Bricks', ProjectStatus: 'Active' },
  { ProjectID: 'PR2', ProjectNo: 'GAP0002', ProjectName: 'Foam', ProjectStatus: 'Completed' },
] as ProjectInfo[];
const transfers = [
  { id: 't1', projectId: 'PR2', technologyTitle: 'Foam', licensee: 'ACME', status: 'Signed', valueLakhs: 5 },
] as TechTransfer[];

describe('buildChains', () => {
  it('follows proposal to project to transfer and says where each one stopped', () => {
    const c = buildChains([
      p({ id: 'a', status: 'REJECTED', rejection_reason: 'Out of mandate' }),
      p({ id: 'b', status: 'REVISION_REQUESTED' }),
      p({ id: 'c' }),
      p({ id: 'd', status: 'LINKED', project_id: 'PR1' }),
      p({ id: 'e', status: 'LINKED', linked_project_no: 'GAP0002' }),
    ], projects, transfers);
    expect(c.map((x) => x.stoppedAt)).toEqual([
      'Declined: Out of mandate',
      'Deferred for revision: no notes recorded',
      'No project yet',
      'No technology transfer yet',
      null,
    ]);
    expect(c[4].transfers[0].licensee).toBe('ACME');
    expect(c[3].project?.ProjectNo).toBe('HCP0001');
  });
});
