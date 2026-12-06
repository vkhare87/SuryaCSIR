import { supabase } from '../../utils/supabaseClient';

// 7.3 F7: user-set home card order and saved views, kept in user_profiles.preferences
// (top-level keys homeLayout and savedViews; merge_user_preferences replaces a key whole).

export interface HomeLayout { order: string[]; hidden: string[] }
export type HomeLayouts = Record<string, HomeLayout>;
export interface SavedView { name: string; path: string }
export interface LayoutPrefs { homeLayout: HomeLayouts; savedViews: SavedView[] }

export const MAX_SAVED_VIEWS = 12;

/** Cards in the user's order; cards the user never placed keep their default place after placed ones. */
export function applyLayout<T extends { id: string }>(cards: T[], layout?: HomeLayout): { visible: T[]; hidden: T[] } {
  if (!layout) return { visible: cards, hidden: [] };
  const rank = new Map(layout.order.map((id, i) => [id, i]));
  const sorted = cards
    .map((c, i) => ({ c, k: rank.has(c.id) ? rank.get(c.id)! : layout.order.length + i }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.c);
  const hide = new Set(layout.hidden);
  return { visible: sorted.filter((c) => !hide.has(c.id)), hidden: sorted.filter((c) => hide.has(c.id)) };
}

/** Move one card up (-1) or down (+1) in the full order. */
export function moveCard(order: string[], id: string, delta: -1 | 1): string[] {
  const i = order.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Newest first, one entry per path, at most MAX_SAVED_VIEWS. */
export function addSavedView(list: SavedView[], view: SavedView): SavedView[] {
  const name = view.name.trim() || view.path;
  return [{ name, path: view.path }, ...list.filter((v) => v.path !== view.path)].slice(0, MAX_SAVED_VIEWS);
}

export const removeSavedView = (list: SavedView[], path: string): SavedView[] => list.filter((v) => v.path !== path);

/** Only in-app hash paths are saved, so a saved view can never point off-site. */
export const isSavablePath = (path: string): boolean => /^\/[^/\\]/.test(path) || path === '/';

export async function loadLayoutPrefs(userId: string): Promise<LayoutPrefs> {
  const empty: LayoutPrefs = { homeLayout: {}, savedViews: [] };
  if (!supabase || userId === 'dev-admin') return empty;
  const { data, error } = await supabase.from('user_profiles').select('preferences').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  const p = (data?.preferences ?? {}) as Partial<LayoutPrefs>;
  return {
    homeLayout: p.homeLayout && typeof p.homeLayout === 'object' ? p.homeLayout : {},
    savedViews: Array.isArray(p.savedViews) ? p.savedViews.filter((v) => v && isSavablePath(String(v.path))) : [],
  };
}

export async function saveLayoutPref<K extends keyof LayoutPrefs>(key: K, value: LayoutPrefs[K]): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('merge_user_preferences', { p_patch: { [key]: value } });
  if (error) throw error;
}
