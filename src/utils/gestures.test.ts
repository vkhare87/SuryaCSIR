import { describe, expect, it } from 'vitest';
import { sheetDragCloses, swipeResult } from './gestures';

describe('gestures', () => {
  it('needs a quarter of the card width', () => {
    expect(swipeResult(79, 320, true)).toBeNull();
    expect(swipeResult(80, 320, true)).toBe('open');
    expect(swipeResult(-80, 320, true)).toBe('later');
  });

  it('never puts off an item that cannot wait', () => {
    expect(swipeResult(-300, 320, false)).toBeNull();
  });

  it('does nothing when the width is unknown', () => {
    expect(swipeResult(50, 0, true)).toBeNull();
  });

  it('closes a sheet after a long or a fast drag down', () => {
    expect(sheetDragCloses(99, 0)).toBe(false);
    expect(sheetDragCloses(100, 0)).toBe(true);
    expect(sheetDragCloses(20, 600)).toBe(true);
    expect(sheetDragCloses(-50, 600)).toBe(false);
  });
});
