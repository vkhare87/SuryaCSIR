import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { loadDashboardSummary, type InstituteDashboardSummary } from '../lib/dashboard/summaryApi';

const STALE_MS = 60_000;
const summaryCache = new Map<string, { at: number; data: InstituteDashboardSummary }>();

export function useDashboardSummary() {
  const { user, activeRole } = useAuth();
  const cacheKey = user?.id ? `${user.id}:${activeRole ?? ''}` : null;
  const cached = cacheKey ? summaryCache.get(cacheKey) : undefined;

  const [summary, setSummary] = useState<InstituteDashboardSummary | null>(() => cached?.data ?? null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(cacheKey && !cached));

  const refresh = useCallback(async () => {
    if (!cacheKey) {
      setSummary(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(prev => prev || !summaryCache.has(cacheKey));
    try {
      const next = await loadDashboardSummary();
      if (next) {
        summaryCache.set(cacheKey, { at: Date.now(), data: next });
        setSummary(next);
      }
    } catch {
      // Non-fatal: dashboards keep existing cached summary or client-derived metrics.
    } finally {
      setIsLoading(false);
    }
  }, [cacheKey]);

  useEffect(() => {
    if (!cacheKey) {
      setSummary(null);
      setIsLoading(false);
      return;
    }
    const entry = summaryCache.get(cacheKey);
    if (entry) {
      setSummary(entry.data);
      setIsLoading(false);
      if (Date.now() - entry.at < STALE_MS) return;
    }
    void refresh();
  }, [cacheKey, refresh]);

  return { summary, isLoading, refresh };
}
