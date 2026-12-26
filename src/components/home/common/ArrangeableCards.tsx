import { useEffect, useMemo, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, EyeOff, LayoutList } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { Tabs, TabsList, TabsTrigger } from '../../ui/Tabs';
import { applyLayout, loadLayoutPrefs, moveCard, saveLayoutPref, type HomeLayout, type HomeLayouts } from '../../../lib/home/layoutPrefs';

/** `tab` puts the card on a named tab; cards without one always show. */
export interface HomeCard { id: string; label: string; node: ReactNode; tab?: string }

/** 7.3 F7: home cards in the user's own order, with hide / show. Saved to their profile. Arranging shows every tab at once. */
export function ArrangeableCards({ page, cards }: { page: string; cards: HomeCard[] }) {
  const { user } = useAuth();
  const [layouts, setLayouts] = useState<HomeLayouts>({});
  const [arranging, setArranging] = useState(false);
  const [picked, setPicked] = useState('');

  useEffect(() => {
    if (!user?.id) return;
    let live = true;
    loadLayoutPrefs(user.id).then((p) => { if (live) setLayouts(p.homeLayout); }, () => undefined);
    return () => { live = false; };
  }, [user?.id]);

  const layout = layouts[page];
  const { visible, hidden } = useMemo(() => applyLayout(cards, layout), [cards, layout]);

  // Tab names keep the order of `cards`, whatever order the user gave the cards.
  const tabs = [...new Set(cards.filter((c) => c.tab && visible.includes(c)).map((c) => c.tab!))];
  const tab = tabs.includes(picked) ? picked : tabs[0];
  const shown = arranging ? visible : visible.filter((c) => !c.tab || c.tab === tab);

  const save = (next: HomeLayout) => {
    const all = { ...layouts, [page]: next };
    setLayouts(all);
    void saveLayoutPref('homeLayout', all).catch(() => undefined);
  };
  const order = [...visible, ...hidden].map((c) => c.id);
  const hiddenIds = hidden.map((c) => c.id);

  return (
    <>
      <div className={clsx('flex flex-wrap items-center justify-between gap-2', (arranging || tabs.length < 2) && '-mb-3')}>
        {!arranging && tabs.length > 1 && (
          <Tabs value={tab} onValueChange={setPicked}>
            <TabsList>{tabs.map((t) => <TabsTrigger key={t} value={t}>{t}</TabsTrigger>)}</TabsList>
          </Tabs>
        )}
        <button type="button" onClick={() => setArranging((v) => !v)}
          className="ml-auto inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-text">
          <LayoutList size={12} /> {arranging ? 'Done arranging' : 'Arrange cards'}
        </button>
      </div>
      {shown.map((c, i) => (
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
