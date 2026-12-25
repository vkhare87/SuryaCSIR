import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MinutesWorkflowPanel } from './MinutesWorkflowPanel';
import type { Meeting } from '../../types';

const api = vi.hoisted(() => ({ versions: vi.fn(), comments: vi.fn(), sigs: vi.fn() }));
vi.mock('../../lib/committees/minutesApi', () => ({
  fetchMinutesVersions: api.versions, fetchMinutesComments: api.comments, fetchSignatures: api.sigs,
  addMinutesComment: vi.fn(), approveMinutesVersion: vi.fn(), circulateMinutes: vi.fn(), confirmMinutes: vi.fn(),
  correctMinutes: vi.fn(), createMinutesDraft: vi.fn(), issueMinutes: vi.fn(), resolveMinutesComment: vi.fn(),
  signMinutes: vi.fn(), updateMinutesDraft: vi.fn(),
}));

const meeting = { id: 'm1', committee_id: 'c1', meeting_date: '2026-12-01', title: 'M', meeting_no: 1 } as Meeting;
const version = (status: string) => ({ id: 'v1', meeting_id: 'm1', version_no: 1, body_markdown: 'Secret body', status,
  pdf_hash: null, verification_code: null, signed_at: null, created_at: '' });

const show = (status: string, role: { canRun?: boolean; canApprove?: boolean; isMember?: boolean }) => {
  api.versions.mockResolvedValue([version(status)]);
  render(<MemoryRouter><MinutesWorkflowPanel meeting={meeting} committeeName="C" myUserId="me" nextMeeting={null}
    canRun={!!role.canRun} canApprove={!!role.canApprove} isMember={!!role.isMember} /></MemoryRouter>);
  return waitFor(() => expect(screen.getByText(new RegExp(`${status} v1`))).toBeInTheDocument());
};

describe('MinutesWorkflowPanel', () => {
  beforeEach(() => {
    api.versions.mockReset();
    api.comments.mockReset().mockResolvedValue([]);
    api.sigs.mockReset().mockResolvedValue([]);
  });

  it('lets a runner edit and circulate a draft', async () => {
    await show('DRAFT', { canRun: true, isMember: true });
    expect(screen.getByLabelText('Minutes text')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Circulate' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('shows Approve to the chair on circulated minutes', async () => {
    await show('CIRCULATED', { canApprove: true, isMember: true });
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('shows Sign on approved minutes to a member, Issue on signed minutes to a runner', async () => {
    await show('APPROVED', { isMember: true });
    expect(screen.getByRole('button', { name: /Attest/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue' })).toBeNull();
  });

  it('a seatless reader sees no draft text', async () => {
    await show('CIRCULATED', {});
    expect(screen.queryByText('Secret body')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull();
  });

  it('offers Issue and the PDF on signed minutes', async () => {
    await show('SIGNED', { canRun: true });
    expect(screen.getByRole('button', { name: 'Issue' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download signed PDF' })).toBeInTheDocument();
  });
});
