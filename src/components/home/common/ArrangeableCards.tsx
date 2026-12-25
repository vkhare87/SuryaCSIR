import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, EyeOff, LayoutList } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { applyLayout, loadLayoutPrefs, moveCard, saveLayoutPref, type HomeLayout, type HomeLayouts } from '../../../lib/home/layoutPrefs';

export interface HomeCard { id: string; label: string; node: ReactNode }

/** 7.3 F7: home cards in the user's own order, with hide / show. Saved to their profile. */
export function ArrangeableCards({ page, cards }: { page: string; cards: HomeCard[] }) {
  const { user } = useAuth();
  const [layouts, setLayouts] = useState<HomeLayouts>({});
  const [arranging, setArranging] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let live = true;
    loadLayoutPrefs(user.id).then((p) => { if (live) setLayouts(p.homeLayout); }, () => undefined);
    return () => { live = false; };
  }, [user?.id]);

  const layout = layouts[page];
  const { visible, hidden } = useMemo(() => applyLayout(cards, layout), [cards, layout]);

  const save = (next: HomeLayout) => {
    const all = { ...layouts, [page]: next };
    setLayouts(all);
    void saveLayoutPref('homeLayout', all).catch(() => undefined);
  };
  const order = [...visible, ...hidden].map((c) => c.id);
  const hiddenIds = hidden.map((c) => c.id);

  return (
    <>
      <div className="flex justify-end -mb-3">
        <button type="button" onClick={() => setArranging((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-text">
          <LayoutList size={12} /> {arranging ? 'Done arranging' : 'Arrange cards'}
        </button>
      </div>
      {visible.map((c, i) => (
        <section key={c.id} aria-label={arranging ? c.label : undefined}>
          {arranging && (
            <div className="flex items-center justify-between gap-2 mb-1 text-[11px] text-text-muted">
              <span className="font-medium">{c.label}</span>
              <span className="flex gap-1">
                <button type="button" disabled={i === 0} aria-label={`Move ${c.label} up`}
                  onClick={() => save({ order: moveCard(order, c.id, -1), hidden: hiddenIds })}
                  className="p-1 rounded border border-border disabled:opacity-40"><ArrowUp size={11} /></button>
                <button type="button" disabled={i === visible.length - 1} aria-label={`Move ${c.label} down`}
                  onClick={() => save({ order: moveCard(order, c.id, 1), hidden: hiddenIds })}
                  className="p-1 rounded border border-border disabled:opacity-40"><ArrowDown size={11} /></button>
                <button type="button" aria-label={`Hide ${c.label}`}
                  onClick={() => save({ order, hidden: [...hiddenIds, c.id] })}
                  className="p-1 rounded border border-border"><EyeOff size={11} /></button>
              </span>
            </div>
          )}
          {c.node}
        </section>
      ))}
      {arranging && hidden.length > 0 && (
        <p className="text-[11px] text-text-muted flex flex-wrap gap-1.5 items-center">
          Hidden:
          {hidden.map((c) => (
            <button key={c.id} type="button" onClick={() => save({ order, hidden: hiddenIds.filter((x) => x !== c.id) })}
              className="px-2 py-0.5 rounded border border-border hover:text-text">Show {c.label}</button>
          ))}
        </p>
      )}
    </>
  );
}
