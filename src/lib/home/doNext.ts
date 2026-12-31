import type { HomeAction } from './classify';

/** Tomorrow snooze is refused on priorities and on or after the item's due date. */
export function canSnoozeForTomorrow(action: HomeAction, todayIso: string): boolean {
  if (action.priority) return false;
  if (action.due && action.due <= todayIso) return false;
  return true;
}
