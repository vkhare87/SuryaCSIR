import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Tab state kept in `?tab=` so Back/forward and shared links reopen the same
 * tab. The first tab is the default and is left out of the URL. Other params
 * (e.g. `?filter=`) are preserved. Pass `param` for a second level inside a tab.
 */
export function useUrlTab<T extends string>(tabs: readonly T[], param = 'tab'): [T, (t: string) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(param);
  const tab = (tabs as readonly string[]).includes(raw ?? '') ? (raw as T) : tabs[0];
  const setTab = useCallback((t: string) => setParams(prev => {
    const next = new URLSearchParams(prev);
    if (t === tabs[0]) next.delete(param); else next.set(param, t);
    return next;
  }), [setParams, tabs, param]);
  return [tab, setTab];
}
