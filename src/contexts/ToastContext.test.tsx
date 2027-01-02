import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast, type ToastAction } from './ToastContext';

function Trigger({ message, action }: { message: string; action?: ToastAction }) {
  const { push } = useToast();
  return <button type="button" onClick={() => push(message, 'info', action)}>Show</button>;
}

describe('ToastContext', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs the action once and closes the message', () => {
    const onClick = vi.fn();
    render(
      <ToastProvider>
        <Trigger message="Moved to tomorrow" action={{ label: 'Undo', onClick }} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Moved to tomorrow')).not.toBeInTheDocument();
  });

  it('keeps a message with an action for 6 seconds and others for 4', () => {
    const { unmount } = render(
      <ToastProvider>
        <Trigger message="Moved to tomorrow" action={{ label: 'Undo', onClick: vi.fn() }} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    act(() => {
      vi.advanceTimersByTime(5900);
    });
    expect(screen.getByText('Moved to tomorrow')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByText('Moved to tomorrow')).not.toBeInTheDocument();
    unmount();

    render(
      <ToastProvider>
        <Trigger message="Saved" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    act(() => {
      vi.advanceTimersByTime(4100);
    });
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });
});
