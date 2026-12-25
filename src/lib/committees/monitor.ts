export type CadenceStatus = 'in-order' | 'watch' | 'lapsing' | 'no-cadence';

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY);

/** Gap since the last meeting against the cadence: watch past 100 %, lapsing past 150 %. */
export function cadenceStatus(lastHeld: string | null, cadenceMonths: number | null, today: string): CadenceStatus {
  if (!cadenceMonths) return 'no-cadence';
  if (!lastHeld) return 'lapsing';
  const ratio = days(lastHeld, today) / (cadenceMonths * 30.44);
  return ratio > 1.5 ? 'lapsing' : ratio > 1 ? 'watch' : 'in-order';
}

/** Days from the meeting to signed minutes, or null while unsigned. */
export function minutesTurnaroundDays(heldOn: string, signedAt: string | null): number | null {
  return signedAt ? days(heldOn, signedAt) : null;
}

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
