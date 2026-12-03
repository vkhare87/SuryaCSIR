import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PanelScore2026 } from './Assessment2026Forms';
import { recordPanelScore, uploadPanelScan } from '../../lib/pms/assessment2026Api';
import type { PMSReport } from '../../types/pms';

vi.mock('../../lib/pms/assessment2026Api', () => ({
  loadPenPictureGroups: vi.fn(async () => []),
  loadPanelScore: vi.fn(async () => null),
  finalize2026: vi.fn(),
  recordPanelScore: vi.fn(async () => {}),
  uploadPanelScan: vi.fn(async () => 'r1/panel_scan_1_sheet.pdf'),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'ro' } }) }));
vi.mock('../../contexts/PMSContext', () => ({
  usePMS: () => ({ committees: [{ id: 'c1', members: [{ userId: 'ro', role: 'REPORTING_OFFICER' }] }], refreshData: vi.fn(async () => {}) }),
}));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => ({ push: vi.fn() }) }));
vi.mock('./Part1Panel', () => ({ Part1Panel: () => null }));
vi.mock('./ReportItemsPanel', () => ({ ReportItemsPanel: () => null }));
vi.mock('./PenPictureForm', () => ({ PenPictureForm: () => null }));

describe('PanelScore2026 signed scan (D4)', () => {
  it('uploads the signed Part III sheet and passes its path', async () => {
    const { container } = render(
      <MemoryRouter><PanelScore2026 report={{ id: 'r1', committeeId: 'c1' } as PMSReport} /></MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('Panel score (0–100)'), { target: { value: '80' } });
    const sheet = new File(['x'], 'sheet.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(/Signed Part III sheet/), { target: { files: [sheet] } });
    fireEvent.submit(container.querySelector('form')!);

    await waitFor(() => expect(recordPanelScore).toHaveBeenCalledWith('r1',
      expect.objectContaining({ score: 80, signedScanPath: 'r1/panel_scan_1_sheet.pdf' })));
    expect(uploadPanelScan).toHaveBeenCalledWith('r1', sheet);
  });
});
