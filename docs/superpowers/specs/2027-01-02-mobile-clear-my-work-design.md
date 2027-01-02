# Clear my work on a phone: design

Date: 2027-01-02 · Status: the owner asked for the build plan; built in Antigravity

## Why

Many staff read and act on a phone, but SURYA was designed on a desktop. The owner wants features
that suit a phone: sliding, motion and large controls. Big filters and reports stay strongest on a
computer. The owner saw sample screens of two directions and chose "Clear my work" first.

## Goals

1. One tap in the bottom bar opens the to-do list, with a count.
2. A to-do can be opened or put off until tomorrow with a swipe.
3. Filters on a phone open in a sheet from the bottom, with large controls.

## Non-goals

- "Look things up" (sliding number cards, quick search). It is the next piece.
- Phone alerts, app install and offline use. They need a trusted certificate on the office site.
- New access: no page that is computer-only today opens on a phone.
- Any change to the computer or tablet view. Exception: "Undo" after "Tomorrow" works there too.

## What would make it a failure

- A swipe approves, rejects or sends something.
- Something can be done only with a swipe.
- A sideways swipe starts while the user scrolls the list.

## Approaches

| Way | Good | Bad |
|---|---|---|
| **A. Add phone behaviour to the existing pages** (picked) | One set of pages, rules and tests. `framer-motion` is already installed | Shared parts must check the screen size |
| B. Separate phone pages | Full freedom in layout | Every change is made twice, and the two drift apart |
| C. A native app | Alerts, full phone features | New code base, app stores, much more work |

The owner approved the direction from the sample screens. A is the builder's pick.

## Design

"Phone" means `isMobile` from `useUI()` (below 768 px).

### 1. Work button

- Bottom bar on a phone: **Home · Work · Calendar · Menu**. Work opens `/work`.
- Work takes the place of Ask. The round Ask button already shows on each phone page, so Ask is
  not lost. A user who cannot open `/work` does not see Work.
- The count comes from `useNavBadges()['/work']`. Above 99 it shows `99+`. No count shows while the
  list loads or when it is empty. Screen readers hear "Work, 3 to do".

### 2. Swipe cards in My Work

- On a phone, each row in `TodoList` is a card with its **Open** and **Tomorrow** buttons (at least 44 px high).
- Swipe right: open the item. Swipe left: Tomorrow.
- Only the user's own tasks can wait until tomorrow, as today (`canSnoozeForTomorrow`).
  Requests from seniors, decisions, and tasks due today or late cannot. Those cards do not move left
  and show no Tomorrow button. The sample screen showed Tomorrow on decisions; that was wrong.
- The word behind the card ("Open", "Tomorrow") shows while it moves. A swipe counts after about a
  quarter of the card width. A shorter swipe returns the card and does nothing.
- The drag locks to one direction, so scrolling up and down stays normal.
- After Tomorrow, a message shows for about 6 seconds: "Moved to tomorrow · Undo".
- Undo deletes the user's own row in `home_snoozes`. It waits for the save to end first, so the two
  cannot cross. If Undo fails, the item stays hidden and an error message says so. If the first save
  fails, the item returns and a message says so (today this is silent).

### 3. Bottom sheet for filters

- `Sheet` gets `side="bottom"`: it slides up, is at most 85% of the screen high, and scrolls inside.
  It closes with the close button, a tap outside, Escape, or a drag down on the handle. Only the
  handle starts the drag, so scrolling inside is safe.
- New shared part `FilterSheet`. Each page gives it a list of filters: label, value, choices, and
  what "all" means. On a computer and tablet it draws the same drop-down lists as today.
- On a phone it draws one **Filter** button with the number of active filters. In the sheet, a filter
  with 6 choices or fewer shows large buttons. A longer one shows the phone's own picker.
- A choice works at once. The bottom button says "Show 12 projects" and closes the sheet.
  "Clear all" shows when a filter is active.
- The search box stays on the page, outside the sheet.
- Pages in this piece: Projects, Staff, PhD students, Help desk tickets, Facilities, Committees.

### 4. Motion and access

- Use the existing springs in `src/utils/motion.ts` and the colours in `DESIGN.md`.
- `MotionConfig reducedMotion="user"` is already on. Cards and sheets must work with motion off.
- `DESIGN.md` gets a short "Phone" part: swipe always has a button, and never decides.

## Database

No new table, column or function is planned. `home_snoozes_self` lets a user delete their own rows.
The baseline grants table rights to signed-in users, so no migration is expected. A database test checks it: the user can delete
their own row and cannot delete the row of another user. The live database was not checked.

## Tests

- Bottom bar: Work shows with its count; hidden without access; Ask not in the bar.
- Swipe: a long left swipe puts off an own task; a short one does nothing; a decision never goes to
  tomorrow; both buttons work without a swipe.
- Undo: the item returns; a failed save and a failed Undo each show a message.
- `FilterSheet`: drop-downs on a computer; button, count and sheet on a phone; Clear all.
- `npm run build`, `npm run lint`, `npm test`. Then a check at 375 px in the browser pane on the
  practice site, and a check by the owner on a real phone. Mouse clicks do not prove a real swipe.

## Order and dependencies

- This needs the one to-do list (PR 59), which is open and not on `main`. Merge PR 59 first, or start
  this branch from `feat/one-todo-list`.
- Build in a separate worktree and branch. The admin role work is active in the main folder.
- Three parts, each useful alone: Work button, then swipe and Undo, then filters.

## Left to the builder

Exact swipe distance and speed, card spacing, and how the message carries its Undo button.
