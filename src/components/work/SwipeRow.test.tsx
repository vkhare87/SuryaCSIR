import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SwipeRow } from './SwipeRow';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Moves a finger through the points, each measured from where it touched the card. */
async function drag(points: [number, number][]) {
  const card = screen.getByText('Card').parentElement!;
  const fire = (target: EventTarget, type: string, x: number, y: number) =>
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: 'touch',
      button: type === 'pointermove' ? -1 : 0, buttons: 1, clientX: 200 + x, clientY: 200 + y,
    }));
  await act(async () => {
    fire(card, 'pointerdown', 0, 0);
    await sleep(30);
    for (const [x, y] of points) {
      fire(window, 'pointermove', x, y);
      await sleep(30);
    }
    const [x, y] = points[points.length - 1];
    fire(window, 'pointerup', x, y);
    await sleep(60);
  });
}

describe('SwipeRow', () => {
  const onOpen = vi.fn();
  const onLater = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320);
    render(<SwipeRow onOpen={onOpen} onLater={onLater}><p>Card</p></SwipeRow>);
  });
  afterEach(() => vi.restoreAllMocks());

  it('opens on a swipe right and puts off on a swipe left', async () => {
    await drag([[20, 0], [80, 0], [150, 0]]);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onLater).not.toHaveBeenCalled();
    await drag([[-20, 0], [-80, 0], [-150, 0]]);
    expect(onLater).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the finger first moves down, then sideways', async () => {
    await drag([[0, 20], [0, 60], [80, 80], [150, 90]]);
    await drag([[0, 20], [0, 60], [-80, 80], [-150, 90]]);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onLater).not.toHaveBeenCalled();
  });

  it('still swipes after a drag down', async () => {
    await drag([[0, 20], [0, 60]]);
    await drag([[20, 0], [80, 0], [150, 0]]);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
