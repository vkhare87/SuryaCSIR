import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CommitmentsUcPanel } from './CommitmentsUcPanel';
import type { ProjectInfo } from '../../types';
import type { ProjectFile } from '../../types/projectFile';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    hasPermission: (roles: string[]) => roles.includes('PME'),
  }),
}));

vi.mock('../../contexts/ToastContext', () => ({
  useToast: () => ({ push: vi.fn() }),
}));

vi.mock('../../lib/projects/workbenchApi', () => ({
  fetchProjectCommitments: () => Promise.resolve([
    {
      id: 'c1',
      project_id: 'P1',
      fiscal_year: '2026-27',
      head: 'CONSUMABLES',
      indent_or_po_no: 'PO-1',
      vendor_name: 'Acme',
      description: '',
      committed_amount: 100000,
      settled_amount: 25000,
      status: 'PARTIALLY_PAID',
      linked_equipment_id: null,
    },
  ]),
  fetchProjectUcSe: () => Promise.resolve([
    {
      id: 'u1',
      project_id: 'P1',
      fiscal_year: '2026-27',
      kind: 'GFR_12A',
      opening_balance: 0,
      grants_received: 500000,
      interest_earned: 0,
      total_available: 500000,
      expenditure: 200000,
      unspent_refunded: 0,
      closing_balance: 300000,
      head_breakdown: [],
      status: 'DRAFT',
      verification_code: null,
      notes: '',
      pme_verified_at: null,
      finance_verified_at: null,
      director_signed_at: null,
      sent_at: null,
    },
  ]),
  saveProjectCommitment: vi.fn(),
  settleProjectCommitment: vi.fn(),
  cancelProjectCommitment: vi.fn(),
  generateProjectUcSe: vi.fn(),
  advanceProjectUcSe: vi.fn(),
}));

const project: ProjectInfo = {
  ProjectID: 'P1', ProjectNo: 'SSP-1', ProjectName: 'Test', FundType: 'External',
  SponsorerType: 'Industry', SponsorerName: 'Acme', ProjectCategory: 'Sponsored',
  ProjectStatus: 'Active', StartDate: '2026-04-01', CompletioDate: '2027-03-31',
  SanctionedCost: '500000', UtilizedAmount: '200000', PrincipalInvestigator: 'Dr PI',
  DivisionCode: 'D1', Extension: '', ApprovalAuthority: 'Director',
};

const file: ProjectFile = {
  budgetLines: [{ fiscalYear: '2026-27', head: 'CONSUMABLES', item: '', amount: 500000 }],
  receipts: [{ id: 'r1', receivedOn: '2026-04-10', fiscalYear: '2026-27', amount: 500000, head: null, source: '', orderNo: 'O1', orderDate: null, ifdFileNo: null, ifdDate: null, documentId: null, notes: null, reversesId: null, recordedAt: '' }],
  expenditure: [{ id: 'e1', fiscalYear: '2026-27', period: 'Q1', head: 'CONSUMABLES', amount: 200000, documentId: null, notes: null, reversesId: null, recordedAt: '' }],
  milestones: [], documents: [], events: [], slots: [], changes: [], completion: null,
};

describe('CommitmentsUcPanel', () => {
  it('computes open commitments and free balance and shows PME Verify on draft UC', async () => {
    render(<CommitmentsUcPanel project={project} file={file} canCreateCommitment />);
    expect(await screen.findByText('PO-1')).toBeInTheDocument();
    // Open = 100000 - 25000 = 75000; Free = 500000 - 200000 - 75000 = 225000
    expect(screen.getByText('₹75,000')).toBeInTheDocument();
    expect(screen.getByText('₹2,25,000')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'PME Verify' })).toBeInTheDocument();
  });
});
