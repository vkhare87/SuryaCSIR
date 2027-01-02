# Clear My Work on a Phone: Implementation Plan

> **For agentic workers:** do the tasks in order, test first, one commit per task. Steps use checkboxes (`- [ ]`). In Claude Code, use superpowers:executing-plans.

**Goal:** On a phone, a SURYA user opens the to-do list with one tap, clears items with a swipe, and filters lists in a sheet from the bottom.

**Architecture:** Add phone behaviour to the existing React pages; no separate phone pages. New small parts: `MobileNav`, `SwipeRow`, `FilterSheet`. The existing `Sheet` gets a bottom side, and the existing toast gets an action button for Undo.

**Tech Stack:** React 19, TypeScript, Tailwind 4, `framer-motion` 12 (installed), Vitest + Testing Library, Supabase.

**Spec:** `docs/superpowers/specs/2027-01-02-mobile-clear-my-work-design.md`

## The design in one look

```
MY WORK (phone)                     PROJECTS, filter open (phone)
+-----------------------------+     +-----------------------------+
| My Work                     |     | [ search...              ]  |
| WAITS FOR MY DECISION  1    |     | [ Filter (1) ]              |
| +-------------------------+ |     |  (page dimmed behind)       |
| | Leave: Ps One    9 days | |     |=============================|
| |                 [ Open ]| |     |            ----             | <- drag handle
| +-------------------------+ |     | Filter                  [x] |
| MY OWN TASKS  1             |     | Status                      |
| +-------------------------+ |     | (All) (Ongoing) (Awarded)   | <- 6 or fewer: buttons
| | Answer ticket  by 20 Jan| |     | Division                    |
| |     [ Tomorrow ][ Open ]| |     | [ All divisions         v ] | <- more than 6: phone picker
| +-------------------------+ |     |                             |
|  <- Tomorrow     Open ->    |     | Clear all                   |
+------+------+--------+------+     | [     Show 12 students    ] |
| Home | Work3|Calendar| Menu |     +-----------------------------+
+------+------+--------+------+
```

| Part | Look | Behaviour |
|---|---|---|
| Work button | Same style as the other bar items; count in a small terracotta pill on the icon | Opens `/work`; replaces Ask in the bar. The round Ask button stays |
| To-do card | `bg-surface`, `border-border`, `rounded-xl`, 10 px gap; buttons at least 44 px high | Swipe right opens. Swipe left = Tomorrow, own tasks only |
| Behind the card | Left side archive green with "Open"; right side turmeric with "Tomorrow" | Shows only while the card moves |
| After Tomorrow | Message "Moved to tomorrow" with an **Undo** button, 6 seconds | Undo puts the item back |
| Filter sheet | `bg-surface-raised`, `rounded-t-2xl`, small grey handle, at most 85% of the screen | Choices work at once; closes by button, X, tap outside, Escape, or dragging the handle down |

## Global Constraints

- "Phone" means `isMobile` from `useUI()` (below 768 px). Computer and tablet views stay as they are. Only exception: Undo works everywhere.
- A swipe never approves, rejects or sends. Everything a swipe does also has a visible button.
- No new npm package. No new page, route, table, column or database function. No migration.
- Semantic Tailwind tokens only (`bg-surface`, `text-text-muted`, `text-terracotta`...). No raw colours. Read `DESIGN.md` first.
- Relative imports only; `import type` for types; UI parts use named exports; no comments unless the reason is not clear from the code.
- Touch targets on a phone: at least 44 px (`min-h-11`).
- `npx tsc --noEmit` proves nothing here. Use `npm run build`.
- **Do not push to or merge into `main`.** A merge updates the live system. The owner merges.
- Never test against the live database. Use the practice site (port 5180).

## Review Focus

1. A long list: the round Ask button must not cover the last card's Open button. (Task 1, checked in Task 6)
2. The save of Tomorrow fails: the item comes back and a message says so. (Task 2)
3. A drag that starts on the Open link must not also count as a tap. (Task 3)
4. "Clear all" on Help desk: filters live in the address, and several address updates in one tick overwrite each other. All filters must clear. (Tasks 4 and 5)
5. A division list with many entries must stay usable in the sheet. (Task 4)

---

### Task 0: Set up

- [ ] **Step 1: Work in a separate worktree that starts from `origin/feat/one-todo-list`** (PR 59). The to-do list this plan changes is not on `main` yet. If PR 59 is merged by then, start from `origin/main`. Branch name: `feat/mobile-clear-my-work`. Do not work in `C:\Users\HP\Desktop\Claude\Surya`; other work is active there.

```powershell
git fetch origin
git worktree add ..\Surya-mobile -b feat/mobile-clear-my-work origin/feat/one-todo-list
```

- [ ] **Step 2: Copy the spec and this plan** from the same paths in `C:\Users\HP\Desktop\Claude\Surya` into the worktree. They are not committed there.
- [ ] **Step 3: Check the base.** Run `npm ci`, then `npm run build` and `npm test`. `src/components/work/TodoList.tsx` must exist. Write down any test that already fails.
- [ ] **Step 4: Commit** the two documents: `docs: phone design and plan for clearing work`.

---

### Task 1: Work button in the bottom bar

**Files:**
- Create: `src/components/layout/MobileNav.tsx`, `src/components/layout/MobileNav.test.tsx`
- Modify: `src/components/layout/Layout.tsx` (the block "Phone: frosted check-and-approve bar", and the `<main>` class)

**Interfaces — Produces:**

```ts
interface MobileNavProps {
  homePath: string;
  workCount: number;
  canWork: boolean;
  canCalendar: boolean;
  onOpenMenu: () => void;
}
export function MobileNav(props: MobileNavProps): JSX.Element
```

- [ ] **Step 1: Write the failing tests** (render inside `MemoryRouter`)

```tsx
it('shows Home, Work, Calendar and Menu, without Ask', () => {
  renderNav({ workCount: 3 });
  expect(screen.getAllByRole('link').map(l => l.getAttribute('href'))).toEqual(['/', '/work', '/calendar']);
  expect(screen.getByRole('link', { name: 'Work, 3 to do' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument();
  expect(screen.queryByText('Ask')).not.toBeInTheDocument();
});
it('shows no count at zero and 99+ above 99', () => {
  const { unmount } = renderNav({ workCount: 0 });
  expect(screen.getByRole('link', { name: 'Work' })).toBeInTheDocument();
  unmount();
  renderNav({ workCount: 120 });
  expect(screen.getByText('99+')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Work, 120 to do' })).toBeInTheDocument();
});
it('hides Work and Calendar without access', () => {
  renderNav({ canWork: false, canCalendar: false });
  expect(screen.getAllByRole('link')).toHaveLength(1);
});
it('opens the menu', () => { /* click Menu, expect onOpenMenu toHaveBeenCalledTimes(1) */ });
```

- [ ] **Step 2: Run** `npx vitest run src/components/layout/MobileNav.test.tsx`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Move the `<nav aria-label="Quick navigation">` block from `Layout.tsx` unchanged in style. Remove the Ask item. Add Work (`CheckSquare` icon) between Home and Calendar. Count pill: absolute at the top right of the icon, `bg-terracotta text-ivory font-mono tabular-nums text-[10px] rounded-full`, `aria-hidden`; the link carries the `aria-label`.
- [ ] **Step 4: Use it in `Layout.tsx`** under the same condition (`isMobile && !focusMode && role`) with `homePath={ROLE_ROUTES[role]}`, `workCount={pendingCount}`, `canWork={canAccess('/work')}`, `canCalendar={canAccess('/calendar')}`. On `<main>`, change the phone padding `pb-24` to `pb-36`, so the round Ask button (its top is 136 px from the bottom) does not cover the last row. Remove imports that are now unused.
- [ ] **Step 5: Run** the test again (PASS) and `npm run build` (no errors).
- [ ] **Step 6: Commit:** `feat(mobile): Work button with a count in the bottom bar`.

---

### Task 2: Undo after "Tomorrow"

**Files:**
- Modify: `src/contexts/ToastContext.tsx`, `src/lib/home/stage3Api.ts`, `src/contexts/HomeContext.tsx`
- Create: `src/contexts/ToastContext.test.tsx`
- Test: `src/contexts/HomeContext.test.tsx`, `scripts/db/stage3.db.test.ts`

**Interfaces — Produces:**

```ts
// ToastContext.tsx
export interface ToastAction { label: string; onClick: () => void }
push: (message: string, kind?: ToastKind, action?: ToastAction) => void;   // existing calls stay valid
// stage3Api.ts
export async function homeUndoSnooze(itemKey: string): Promise<void>
// HomeContext: snoozeTomorrow(action: HomeAction): void   keeps its signature; it now also shows the messages
```

- [ ] **Step 1: Write the failing tests**

Toast (real `ToastProvider`, fake timers):

```tsx
it('runs the action once and closes the message', () => {
  // push('Moved to tomorrow', 'info', { label: 'Undo', onClick })
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Moved to tomorrow')).not.toBeInTheDocument();
});
it('keeps a message with an action for 6 seconds and others for 4', () => {
  // with action: in the document at 5900 ms, gone at 6100 ms; without: gone at 4100 ms
});
```

Home (`HomeContext.test.tsx`). Add `'delete'` to the chain methods of the `from` mock. Add `toast: { push: vi.fn(), dismiss: vi.fn() }` to the hoisted object, mock `./ToastContext` to return that same object, and clear it in `beforeEach`:

```tsx
it('puts a task off, then Undo brings it back', async () => {
  // load, take the ticket: const item = r.current.todo.find(i => i.action)!
  // snoozeTomorrow(item.action!) -> the item leaves todo at once
  await waitFor(() => expect(h.toast.push).toHaveBeenCalledWith('Moved to tomorrow', 'info', expect.objectContaining({ label: 'Undo' })));
  // h.s.tables.home_snoozes = { data: [{ item_key: item.id }], error: null }; call the onClick of the action
  await waitFor(() => expect(ids(result)).toContain(item.id));
});
it('brings the item back and says so when the save fails', async () => {
  // h.s.rpc.home_snooze_tomorrow = failed
  expect(h.toast.push).toHaveBeenCalledWith('Could not move it to tomorrow. Try again.', 'error');
  // the item is in todo; no 'Moved to tomorrow' message
});
it('keeps the item hidden and says so when Undo fails', async () => {
  // h.s.tables.home_snoozes = failed before the Undo click
  expect(h.toast.push).toHaveBeenCalledWith('Could not undo. The item comes back tomorrow.', 'error');
});
```

Database, at the end of the existing `3.3 SH4` test in `stage3.db.test.ts`, before the sweep:

```ts
expect((await q(U.sci2, `DELETE FROM public.home_snoozes WHERE item_key = 'task:1' RETURNING item_key`)).rows).toHaveLength(0);
expect((await q(U.sci1, `DELETE FROM public.home_snoozes WHERE item_key = 'task:1' RETURNING item_key`)).rows).toHaveLength(1);
```

- [ ] **Step 2: Run** `npx vitest run src/contexts/ToastContext.test.tsx src/contexts/HomeContext.test.tsx scripts/db/stage3.db.test.ts`. Expected: the new toast and home tests FAIL. The database lines should PASS already: the rule `home_snoozes_self` allows it. If they fail, stop and report; do not add a migration without the owner.
- [ ] **Step 3: Implement the toast action.** Store `action` on the toast. Show it as a button, underlined, `min-h-11 px-2 font-semibold`. A click calls `dismiss(id)`, then `onClick()`. Time: 6000 ms with an action, 4000 ms without.
- [ ] **Step 4: Implement `homeUndoSnooze`** next to `homeSnoozeTomorrow`:

```ts
const { data, error } = await sb.from('home_snoozes').delete().eq('item_key', itemKey).select('item_key');
if (error) throw error;
if (!data?.length) throw new Error('Nothing to undo');
```

- [ ] **Step 5: Change `snoozeTomorrow` in `HomeContext`.** Hide the item at once, as now. Show "Moved to tomorrow" with Undo only **after** the save succeeds, so Undo can never run before the save. On a failed save, show the item again and push the error text from the test. Undo calls `homeUndoSnooze`, then removes the id from `snoozedIds`; if it fails, push the error text. The messages live here, so the Scientist home page gets Undo too.
- [ ] **Step 6: Run** the same three files (PASS), then `npm test`: a test that renders the real `HomeProvider` may now need the toast mock.
- [ ] **Step 7: Commit:** `feat(work): undo after Tomorrow, and say when the save fails`.

---

### Task 3: Swipe cards in My Work

**Files:**
- Create: `src/utils/gestures.ts`, `src/utils/gestures.test.ts`, `src/components/work/SwipeRow.tsx`
- Modify: `src/components/work/TodoList.tsx`
- Test: `src/pages/MyWork.test.tsx`

**Interfaces — Produces:**

```ts
// gestures.ts
export type SwipeResult = 'open' | 'later' | null;
export function swipeResult(offsetX: number, width: number, canLater: boolean): SwipeResult;
export function sheetDragCloses(offsetY: number, velocityY: number): boolean;   // used in Task 4
// SwipeRow.tsx
interface SwipeRowProps { onOpen: () => void; onLater?: () => void; children: ReactNode }
export function SwipeRow(props: SwipeRowProps): JSX.Element
```

- [ ] **Step 1: Write the failing tests**

```ts
it('needs a quarter of the card width', () => {
  expect(swipeResult(79, 320, true)).toBeNull();
  expect(swipeResult(80, 320, true)).toBe('open');
  expect(swipeResult(-80, 320, true)).toBe('later');
});
it('never puts off an item that cannot wait', () => expect(swipeResult(-300, 320, false)).toBeNull());
it('does nothing when the width is unknown', () => expect(swipeResult(50, 0, true)).toBeNull());
it('closes a sheet after a long or a fast drag down', () => {
  expect(sheetDragCloses(99, 0)).toBe(false);
  expect(sheetDragCloses(100, 0)).toBe(true);
  expect(sheetDragCloses(20, 600)).toBe(true);    // fast: more than 500 px per second
  expect(sheetDragCloses(-50, 600)).toBe(false);
});
```

In `MyWork.test.tsx`, mock `../contexts/UIContext` with `useUI: () => ({ isMobile })`, `let isMobile = false`, and reset it in `beforeEach`. Add:

```tsx
it('on a phone keeps the buttons, and Tomorrow only on a task that can wait', () => {
  isMobile = true;
  renderAt('/work');
  expect(screen.getAllByTestId('swipe-row')).toHaveLength(4);
  expect(screen.getAllByRole('link', { name: /^Open / })).toHaveLength(4);
  expect(screen.getAllByRole('button', { name: /^Tomorrow/ })).toHaveLength(1);
});
it('has no swipe rows on a computer', () => {
  renderAt('/work');
  expect(screen.queryByTestId('swipe-row')).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run** `npx vitest run src/utils/gestures.test.ts src/pages/MyWork.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement `gestures.ts`.**
- [ ] **Step 4: Implement `SwipeRow`.** The gesture settings are decided here:

```tsx
<div data-testid="swipe-row" className="relative overflow-hidden rounded-xl">
  <div aria-hidden="true" className="absolute inset-0 flex text-xs font-medium">
    {/* left half: bg-archive-green/15 text-archive-green "Open"; right half: bg-turmeric/20 text-turmeric "Tomorrow", only with onLater */}
  </div>
  <motion.div
    ref={cardRef}
    drag="x" dragDirectionLock dragSnapToOrigin
    dragConstraints={{ left: 0, right: 0 }}
    dragElastic={{ left: onLater ? 0.9 : 0, right: 0.9 }}
    onDragStart={() => { dragged.current = true; }}
    onDragEnd={(_, info) => {
      const result = swipeResult(info.offset.x, cardRef.current?.offsetWidth ?? 0, !!onLater);
      if (result === 'open') onOpen();
      if (result === 'later') onLater?.();
      window.setTimeout(() => { dragged.current = false; }, 0);
    }}
    onClickCapture={e => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); } }}
    className="relative bg-surface border border-border rounded-xl touch-pan-y"
  >{children}</motion.div>
</div>
```

- [ ] **Step 5: Change `TodoList.tsx`.** Put the content of a row in one local component, so phone and computer share it. Computer: markup as today. Phone: no outer `Card`; `<ul className="space-y-2.5">`; each `<li>` holds a `SwipeRow` with `onOpen={() => navigate(i.link)}`, and `onLater` only when `i.action && canSnoozeForTomorrow(i.action, todayIso)`. On a phone the buttons get `min-h-11 px-4`, and the Open link gets `draggable={false}`.
- [ ] **Step 6: Run** the two test files (PASS) and `npm run build`.
- [ ] **Step 7: Commit:** `feat(mobile): swipe a to-do to open it or put it off`.

---

### Task 4: Bottom sheet and `FilterSheet`

**Files:**
- Modify: `src/components/ui/Sheet.tsx`
- Create: `src/components/ui/FilterSheet.tsx`, `src/components/ui/FilterSheet.test.tsx`

**Interfaces:**
- Consumes: `sheetDragCloses` from Task 3.
- Produces:

```ts
// Sheet: side?: 'right' | 'left' | 'bottom'
export interface FilterDef {
  id: string;
  label: string;                                // as in a sentence: 'status', 'AMC status'
  value: string;
  options: { value: string; label: string }[];  // the first option is always "all"
  onChange: (value: string) => void;
  icon?: LucideIcon;                            // default: Filter
}
interface FilterSheetProps {
  filters: FilterDef[];
  resultCount?: number;                         // undefined while loading
  noun: { one: string; many: string };
  onClearAll?: () => void;                      // default: call each onChange with its first option
}
export function FilterSheet(props: FilterSheetProps): JSX.Element
```

- [ ] **Step 1: Write the failing tests** (mock `useUI` as in Task 3; test data: `status` with 4 options, `division` with 9)

```tsx
it('draws drop-downs on a computer', () => {
  expect(screen.getByRole('combobox', { name: 'Filter by status' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Filter/ })).not.toBeInTheDocument();
});
it('on a phone opens a sheet with buttons for a short list and a picker for a long one', () => {
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  const sheet = within(screen.getByRole('dialog', { name: 'Filter' }));
  expect(within(sheet.getByRole('group', { name: 'Filter by status' })).getAllByRole('button')).toHaveLength(4);
  expect(sheet.getByRole('combobox', { name: 'Filter by division' })).toBeInTheDocument();
});
it('applies a choice at once and keeps the sheet open', () => { /* onChange called with the value; dialog still there; chosen button has aria-pressed="true" */ });
it('says how many filters are active', () => expect(screen.getByRole('button', { name: 'Filter, 1 active' })).toBeInTheDocument());
it('names the result', () => { /* count 1: 'Show 1 project'; 12: 'Show 12 projects'; undefined: 'Show results'; a click closes the sheet */ });
it('Clear all shows only with an active filter and uses onClearAll when given', () => { /* without it: each active filter's onChange gets its first option */ });
```

- [ ] **Step 2: Run** `npx vitest run src/components/ui/FilterSheet.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Add `side="bottom"` to `Sheet`.** Panel: `left-0 right-0 bottom-0 top-auto max-w-none max-h-[85vh] rounded-t-2xl border-t pb-[env(safe-area-inset-bottom)]`. It slides on `y` from `100%` to `0` with the same spring. Left and right stay the same. Drag: `useDragControls`, `drag="y"`, `dragListener={false}`, `dragConstraints={{ top: 0, bottom: 0 }}`, `dragElastic={{ top: 0, bottom: 1 }}`; in `onDragEnd`, call `onClose` when `sheetDragCloses(info.offset.y, info.velocity.y)`. Handle: a full-width strip, `h-7 touch-none`, with a centred `h-1 w-10 rounded-full bg-border` bar, `aria-hidden`; its `onPointerDown` starts the drag. Only the handle starts it, so the content can scroll.
- [ ] **Step 4: Implement `FilterSheet`.**
  - Computer and tablet: one drop-down per filter, with exactly the wrapper, icon and `<select>` classes that `src/pages/Projects.tsx` uses today, in a fragment, so the layout of each page stays the same.
  - Phone: one button, `min-h-11 w-full`, `SlidersHorizontal` icon, text "Filter", active count in a pill. The sheet title is "Filter". A filter with 6 options or fewer (with "all") shows wrap-around buttons, `min-h-11 rounded-full px-4`; chosen: `bg-terracotta text-ivory`. A longer one shows a full-width `<select>`, `min-h-11 text-base` (16 px stops the iPhone from zooming in).
  - Bottom of the sheet: "Clear all" as a text button, then the primary "Show N ..." button, full width, `min-h-12`.
- [ ] **Step 5: Run** the test (PASS) and `npm run build`.
- [ ] **Step 6: Commit:** `feat(mobile): filter sheet from the bottom of the screen`.

---

### Task 5: Use `FilterSheet` on six pages

**Files — Modify:** `src/pages/Projects.tsx`, `src/pages/HumanCapital.tsx`, `src/pages/PhDTracker.tsx`, `src/pages/Facilities.tsx`, `src/pages/committees/CommitteeList.tsx`, `src/pages/helpdesk/TicketList.tsx`

Replace only the filter `<select>` blocks. Keep the search box, the option texts, the values and their order.

| Page | Filters (label: state, "all" value) | `resultCount` | `noun` |
|---|---|---|---|
| Projects | status: `statusFilter`, `ALL` | `filteredProjects.length` | project / projects |
| HumanCapital | division: `selectedDivision`, `ALL` | `filteredStaff.length` | person / people |
| PhDTracker | status: `statusFilter`, `ALL` | `filteredStudents.length` | student / students |
| Facilities | status, division, AMC status (icon `CalendarClock`), all `ALL` | `filteredEquipment.length` | instrument / instruments |
| CommitteeList | type, status, both `All` | `filteredCommittees.length` | committee / committees |
| TicketList | status, urgency, category, all `All` | `loadingPage ? undefined : totalCount` | ticket / tickets |

- [ ] **Step 1: Change the first five pages.** Remove imports that are now unused.
- [ ] **Step 2: Change `TicketList`** and give it its own `onClearAll`. Its filters live in the address, and several `setSearchParams` calls in one tick overwrite each other:

```ts
const clearFilters = useCallback(() => {
  setPage(1);
  setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    for (const key of ['status', 'urgency', 'category']) next.delete(key);
    return next;
  });
}, [setSearchParams]);
```

The "All / Mine" switch and the age buttons stay on the page. Cast the value in each `onChange` (`v as TicketStatus | 'All'`).

- [ ] **Step 3: Test the Help desk case** in `FilterSheet.test.tsx`: a small test component inside `MemoryRouter initialEntries={['/?status=Open&urgency=High&scope=mine']}` uses `useSearchParams` and the same clear code. After "Clear all", the address is `?scope=mine`.
- [ ] **Step 4: Run** `npm run build`, `npm run lint`, `npm test`. Expected: no new failure against Task 0.
- [ ] **Step 5: Commit:** `feat(mobile): filter sheet on six list pages`.

---

### Task 6: Documents and a real check

- [ ] **Step 1: Update the documents.**
  - `DESIGN.md`: add a part "Phone": swipe always has a button and never decides; filters go in a bottom sheet; touch targets at least 44 px; the bar is Home, Work, Calendar, Menu. Add one line to the Decisions Log.
  - `docs/engineering/FEATURES.md`: the line "Mobile vs. Desktop Guard" still says "Home, Ask, Calendar, Menu". Correct it, and add swipe, Undo and the filter sheet.
- [ ] **Step 2: Check on the practice site** at 375 x 812, light and dark:

```powershell
npx vite --mode practice --port 5180 --strictPort
```

  Git does not copy `.env.practice.local`. Ask the owner to copy it from `C:\Users\HP\Desktop\Claude\Surya` into the worktree. Do not copy `.env`. The local practice database must run. If the site does not start, stop and tell the owner; never point it at the live database.

  - [ ] Bar shows Home, Work, Calendar, Menu; the count is the same as in My Work.
  - [ ] Scroll to the end of My Work: the round Ask button covers no Open button.
  - [ ] Long swipe right opens; short swipe returns; a decision does not move left.
  - [ ] Swipe left on an own task, then Undo: the item returns, also after a reload.
  - [ ] Scrolling up and down does not move cards sideways.
  - [ ] Filter sheet: choose, count changes, drag the handle down closes it, Clear all works on Help desk.
  - [ ] At 1280 px, all six pages and My Work look as before.
- [ ] **Step 3: The owner checks on a real phone**, iPhone and Android if possible. A mouse does not prove a real swipe. On an iPhone, a swipe from the very edge of the screen is the phone's own "back"; that is expected.
- [ ] **Step 4: Commit:** `docs: phone rules and features`. Open a pull request. If PR 59 is still open, its base is `feat/one-todo-list`. Do not merge.
