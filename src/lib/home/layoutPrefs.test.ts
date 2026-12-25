import { describe, it, expect } from 'vitest';
import { addSavedView, applyLayout, isSavablePath, MAX_SAVED_VIEWS, moveCard, removeSavedView } from './layoutPrefs';

const cards = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe('applyLayout', () => {
  it('keeps the default without a layout', () => {
    expect(ids(applyLayout(cards).visible)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('orders placed cards first, keeps new ones in default order, hides hidden ones', () => {
    const r = applyLayout(cards, { order: ['c', 'a'], hidden: ['d'] });
    expect(ids(r.visible)).toEqual(['c', 'a', 'b']);
    expect(ids(r.hidden)).toEqual(['d']);
  });
});

describe('moveCard', () => {
  it('swaps with the neighbour and stops at the ends', () => {
    expect(moveCard(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveCard(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
    expect(moveCard(['a', 'b'], 'z', 1)).toEqual(['a', 'b']);
  });
});

describe('saved views', () => {
  it('puts the newest first, one per path, capped', () => {
    let list = addSavedView([], { name: 'Late projects', path: '/projects?f=late' });
    list = addSavedView(list, { name: ' ', path: '/staff' });
    list = addSavedView(list, { name: 'Late (renamed)', path: '/projects?f=late' });
    expect(list).toEqual([{ name: 'Late (renamed)', path: '/projects?f=late' }, { name: '/staff', path: '/staff' }]);
    for (let i = 0; i < 20; i++) list = addSavedView(list, { name: `v${i}`, path: `/p${i}` });
    expect(list).toHaveLength(MAX_SAVED_VIEWS);
    expect(removeSavedView(list, '/p19')).toHaveLength(MAX_SAVED_VIEWS - 1);
  });
  it('accepts only in-app paths', () => {
    expect(isSavablePath('/projects?x=1')).toBe(true);
    expect(isSavablePath('/')).toBe(true);
    expect(isSavablePath('//evil.example')).toBe(false);
    expect(isSavablePath('https://evil.example')).toBe(false);
  });
});
