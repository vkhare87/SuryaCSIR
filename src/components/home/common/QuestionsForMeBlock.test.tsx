import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QuestionsForMeBlock } from './QuestionsForMeBlock';

const api = vi.hoisted(() => ({
  listOpenQuestionsForMe: vi.fn(),
  answerDecisionQuestion: vi.fn(),
}));
vi.mock('../../../lib/home/stage3Api', () => api);
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

beforeEach(() => {
  api.listOpenQuestionsForMe.mockReset();
  api.answerDecisionQuestion.mockReset().mockResolvedValue(undefined);
});

describe('QuestionsForMeBlock', () => {
  it('renders nothing when nobody asked anything', async () => {
    api.listOpenQuestionsForMe.mockResolvedValue([]);
    const { container } = render(<QuestionsForMeBlock />);
    await waitFor(() => expect(api.listOpenQuestionsForMe).toHaveBeenCalledWith('u1'));
    expect(container).toBeEmptyDOMElement();
  });

  it('sends the answer and removes the question', async () => {
    api.listOpenQuestionsForMe.mockResolvedValue([
      { id: 'q1', subject_type: 'project_report', subject_id: 'r1', question: 'Attach the sheet?', asked_at: '2026-12-01' },
    ]);
    render(<QuestionsForMeBlock />);
    expect(await screen.findByText('Attach the sheet?')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'Done, see section 3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }));
    await waitFor(() => expect(api.answerDecisionQuestion).toHaveBeenCalledWith('q1', 'Done, see section 3'));
    await waitFor(() => expect(screen.queryByText('Attach the sheet?')).not.toBeInTheDocument());
  });
});
