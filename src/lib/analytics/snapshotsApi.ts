import { supabase } from '../../utils/supabaseClient';

export interface DivisionMetricsRow {
  div_code: string;
  div_name: string;
  lab_code: string;
  staff_count: number;
  active_projects: number;
  sanctioned_cost_total: number;
  phd_count: number;
  equipment_count: number;
}

export interface PortfolioHealthRow {
  project_id: string;
  project_no: string | null;
  division_code: string | null;
  stage: string | null;
  sanctioned_cost: number;
  total_received: number;
  total_spent: number;
  milestones_total: number;
  milestones_achieved: number;
  active_engagements: number;
}

const CACHE_TTL_MS = 60_000;

interface SnapshotCacheEntry<T> {
  ts: number;
  data: T;
  inflight?: Promise<T>;
}

let divCache: SnapshotCacheEntry<DivisionMetricsRow[]> | null = null;
let portfolioCache: SnapshotCacheEntry<PortfolioHealthRow[]> | null = null;

/**
 * Clears cached materialized-view snapshots (called after admin view refreshes).
 */
export function clearAnalyticsSnapshotCache(): void {
  divCache = null;
  portfolioCache = null;
}

/**
 * Reads pre-aggregated division metrics through an RLS- and lab-scoped RPC
 * with a 60s in-memory SWR cache.
 */
export async function fetchDivisionMetricsSnapshot(opts?: { force?: boolean }): Promise<DivisionMetricsRow[]> {
  if (!supabase) return [];
  const now = Date.now();
  if (!opts?.force && divCache) {
    if (divCache.inflight) return divCache.inflight;
    if (now - divCache.ts < CACHE_TTL_MS) return divCache.data;
  }

  const req = (async (): Promise<DivisionMetricsRow[]> => {
    const { data, error } = await supabase.rpc('division_metrics_snapshot');
    if (error) throw error;
    const mapped = (data ?? []).map((row: Record<string, unknown>) => ({
      div_code: String(row.div_code ?? ''),
      div_name: String(row.div_name ?? ''),
      lab_code: String(row.lab_code ?? 'AMPRI'),
      staff_count: Number(row.staff_count ?? 0),
      active_projects: Number(row.active_projects ?? 0),
      sanctioned_cost_total: Number(row.sanctioned_cost_total ?? 0),
      phd_count: Number(row.phd_count ?? 0),
      equipment_count: Number(row.equipment_count ?? 0),
    }));
    divCache = { ts: Date.now(), data: mapped };
    return mapped;
  })();

  if (divCache) divCache.inflight = req;
  else divCache = { ts: 0, data: [], inflight: req };

  try {
    return await req;
  } catch (err) {
    if (divCache && divCache.ts === 0) divCache = null;
    else if (divCache) delete divCache.inflight;
    throw err;
  }
}

/**
 * Reads pre-aggregated portfolio financial & milestone health through an RLS- and lab-scoped RPC
 * with a 60s in-memory SWR cache.
 */
export async function fetchPortfolioHealthSnapshot(opts?: { force?: boolean }): Promise<PortfolioHealthRow[]> {
  if (!supabase) return [];
  const now = Date.now();
  if (!opts?.force && portfolioCache) {
    if (portfolioCache.inflight) return portfolioCache.inflight;
    if (now - portfolioCache.ts < CACHE_TTL_MS) return portfolioCache.data;
  }

  const req = (async (): Promise<PortfolioHealthRow[]> => {
    const { data, error } = await supabase.rpc('portfolio_health_snapshot');
    if (error) throw error;
    const mapped = (data ?? []).map((row: Record<string, unknown>) => ({
      project_id: String(row.project_id ?? ''),
      project_no: row.project_no == null ? null : String(row.project_no),
      division_code: row.division_code == null ? null : String(row.division_code),
      stage: row.stage == null ? null : String(row.stage),
      sanctioned_cost: Number(row.sanctioned_cost ?? 0),
      total_received: Number(row.total_received ?? 0),
      total_spent: Number(row.total_spent ?? 0),
      milestones_total: Number(row.milestones_total ?? 0),
      milestones_achieved: Number(row.milestones_achieved ?? 0),
      active_engagements: Number(row.active_engagements ?? 0),
    }));
    portfolioCache = { ts: Date.now(), data: mapped };
    return mapped;
  })();

  if (portfolioCache) portfolioCache.inflight = req;
  else portfolioCache = { ts: 0, data: [], inflight: req };

  try {
    return await req;
  } catch (err) {
    if (portfolioCache && portfolioCache.ts === 0) portfolioCache = null;
    else if (portfolioCache) delete portfolioCache.inflight;
    throw err;
  }
}

/**
 * Triggers a concurrent refresh of executive materialized views (admin-only RPC)
 * and invalidates local snapshot caches.
 */
export async function refreshAnalyticsViews(): Promise<void> {
  if (!supabase) throw new Error('Supabase client is not configured');
  const { error } = await supabase.rpc('refresh_analytics_views');
  if (error) throw error;
  clearAnalyticsSnapshotCache();
}
