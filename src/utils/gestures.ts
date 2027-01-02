export type SwipeResult = 'open' | 'later' | null;

export function swipeResult(offsetX: number, width: number, canLater: boolean): SwipeResult {
  if (width <= 0) return null;
  const threshold = width / 4;
  if (offsetX >= threshold) return 'open';
  if (canLater && offsetX <= -threshold) return 'later';
  return null;
}

export function sheetDragCloses(offsetY: number, velocityY: number): boolean {
  return offsetY >= 100 || (offsetY > 0 && velocityY > 500);
}
