import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ReportView from './ReportView';

const report = {
  id: 'r1', scientistId: 'u1', status: 'FINALIZED', track: 'STANDARD', proformaVersion: '2026',
  sections: [], annexures: [], awpActivities: [], cycle: { name: 'FY' },
};
let decision: Record<string, unknown> | null = null;
vi.mock('../../contexts/PMSContext', () => ({
  usePMS: () => ({
    getReport: async () => report,
    getCommitteeDecision: async () => decision,
    submitRepresentation: vi.fn(),
    refileFinalizedReport: vi.fn(),
    committees: [], empoweredMembers: [], representations: [], addRepresentationObservation: vi.fn(),
  }),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u9', roles: ['Scientist'] } }) }));
vi.mock('../../components/pms/Part1Panel', () => ({ Part1Panel: () => null }));
vi.mock('../../components/pms/ReportItemsPanel', () => ({ ReportItemsPanel: () => null }));
vi.mock('../../components/pms/ReportAWPSection', () => ({ ReportAWPSection: () => null }));

const renderView = () => render(
  <MemoryRouter initialEntries={['/pms/reports/r1']}>
    <Routes><Route path="/pms/reports/:id" element={<ReportView />} /></Routes>
  </MemoryRouter>,
);

describe('ReportView 2026 disclosure (P0 #3b)', () => {
  it('shows the panel score and the Empowered action once there is a final score', async () => {
    decision = { finalScore: 86, panelScore: 82, ecAction: 'UPGRADE', justification: 'x' };
    renderView();
    expect(await screen.findByText(/Evaluation Committee:/)).toHaveTextContent('Evaluation Committee: 82');
    expect(screen.getByText(/Empowered Committee:/)).toHaveTextContent('Empowered Committee: upgraded');
  });

  it('shows neither before a final score exists', async () => {
    decision = { finalScore: null, panelScore: 82, ecAction: null, justification: '' };
    renderView();
    await screen.findByText(/Self Score/);
    expect(screen.queryByText(/Evaluation Committee:/)).not.toBeInTheDocument();
  });
});
