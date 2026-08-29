# AI Architect SOP — Mission Control

**DP-SOP-ENG-001 · Standing architectural doctrine for agents working in this codebase.**

This is not a style guide. Every rule below exists because the alternative was tried and produced a specific, diagnosed failure. Where a rule looks arbitrary, the failure it prevents is named — read that before deviating.

**Read this before your first edit.** Most rules here cannot be inferred from the surrounding code, because the code they govern looks correct without them.

---

## 0. Facts about this repository that agents get wrong

These are load-bearing and repeatedly mis-assumed. Verify against the build manifest, not against intuition.

| Assumption | Reality |
|---|---|
| There is a `/mission-board` route | **No.** Routes are `/`, `/login`, `/update-password`. |
| There is an `/executive-vault` route | **No.** Same three. |
| There is a `/messages` route | **No.** Same three. |
| There is a `src/` directory | **No.** `app/`, `components/`, `lib/`, `hooks/`, `types/` sit at the root. `@/*` maps to the root. |
| Views are routes | **No.** Every view is a client-side `ViewId` inside `DashboardShell`. |

**Consequence:** `revalidatePath('/mission-board')` is a *silent no-op*. It reports no error and changes nothing. Deep links are `/?taskId=DP-002` and `/?chatId=<uuid>`, never a path segment.

Component names also differ from the obvious guess: the access-control table lives inside `ExecutiveVault.tsx`; there is no `AccessControl.tsx`, `TheArmory.tsx`, or `Messages.tsx` (they are `Armory.tsx` and `MessagesView.tsx`).

---

## 1. Data mutations

### 1.1 Every optimistic mutation goes through `useOptimisticAction`

`hooks/useOptimisticAction.ts`. Do not hand-roll optimistic state in a component.

```tsx
const statusAction = useOptimisticAction();

void statusAction.execute({
  optimisticUpdate: () => setTasks(prev => prev.map(t => t.id === id ? { ...t, status: next } : t)),
  action:           () => updateTaskStatus(id, next),
  rollbackUpdate:   () => setTasks(prev => prev.map(t => t.id === id ? { ...t, status: previous } : t)),
});
```

`rollbackUpdate` is **required by the type**, not optional. Every hand-rolled optimistic handler gets the happy path right; the rollback is what gets forgotten, and its absence is invisible in testing because the failure it covers is rare. A caller with genuinely nothing to revert passes a no-op — an explicit statement rather than an omission.

### 1.2 The ghost write — the failure this prevents

A **ghost write** is a handler that mutates local React state and never calls a Server Action. The UI moves, the database never hears about it, and the change reverts on refresh.

This has occurred **three times** in this codebase:

| Site | Symptom |
|---|---|
| `ExecutiveVault.handleDropOnExecColumn` | Kanban drag reverted on refresh |
| `TimelineCalendar.handleDropOnDate` | Drag-to-reschedule reverted on refresh |
| `ExecutiveVault` task creation (historical) | Created task vanished on refresh |

It is diagnosed by reading the handler's **import list**: if the component imports no write action, it cannot be persisting. `TimelineCalendar` imported only `fetchAssignableProfiles` — that single line was the whole diagnosis.

⚠️ **A ghost write is not a caching bug.** `force-dynamic` and `router.refresh()` both make the server payload *fresher*, and the fresh payload is already correct. `router.refresh()` alone makes the symptom *worse*: the card snaps back instantly rather than on refresh, reading as a new bug.

### 1.3 Capture the previous value before the optimistic update

```tsx
const previousStatus = moving.status;   // BEFORE optimisticUpdate runs
```

Reading it inside the rollback closure reads the already-mutated value and "reverts" to the state it was supposed to undo.

### 1.4 Roll back the field, not an array snapshot

Revert the specific record's changed field. A whole-array snapshot taken before the write also undoes any unrelated record that changed while the request was in flight.

### 1.5 Server Actions return, they do not throw, for refusals

```ts
Promise<{ success: true } | { error: string }>
```

A `throw` means transport or runtime failure — never a business refusal. The hook rolls back on both, but only the return path carries a message worth showing.

### 1.6 A `'use server'` file may only export async functions

Every export becomes a network-callable Server Action. A non-async value export **breaks the build**. Constants belong in `lib/*.constants.ts` — see `lib/finance.constants.ts`, which exists solely because `TRANSACTION_TYPE` and `isEntryOverdue` could not live in `finance.actions.ts`.

---

## 2. Next.js caching

### 2.1 Always `revalidatePath('/', 'layout')`

Never the bare page form. The `'layout'` variant purges the whole tree beneath `/`, which is what actually reaches every surface rendering the mutated entity — board, Vault, calendar, and Department Ops all read the same server-fetched array.

### 2.2 Never revalidate a path that is not a route

See §0. `revalidatePath('/executive-vault')` fails silently and looks like a fix.

### 2.3 `router.refresh()` — after the await, inside a transition

`useOptimisticAction` already does this. If you write it by hand:

- **Order:** `refresh()` re-requests the server payload. Fired while the write is in flight, it fetches the **pre-write** state and stamps the stale value back over the optimistic one.
- **Transition:** outside `startTransition`, refresh suspends the route segment and React may blank the subtree. Inside one, the current UI stays interactive and swaps when ready.

### 2.4 `force-dynamic` on `app/page.tsx` is declared, not load-bearing

The route already reads `cookies()` through `createServerClient`, which opts it out of static rendering automatically. The directive is there so the guarantee survives a refactor that swaps the client for one that does not touch cookies.

---

## 3. UI/UX doctrine

### 3.1 Mobile safe area

```tsx
<main className="… pb-24 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0">
```

Two padding utilities on purpose. `pb-24` is the floor for browsers without `env()` support; the arbitrary value adds the device inset and, being arbitrary, is emitted later in Tailwind's output so it wins where supported.

`pb-16` (64px) is **not enough** — the fixed bottom bar measures ~75px before any home-indicator inset.

### 3.2 Never put `h-screen` or `h-full` on a child of `<main>`

`h-screen` forces 100vh regardless of the parent, overriding both `<main>`'s height *and* its bottom padding — the mobile tab bar then covers content that cannot be scrolled into view. `flex-1` already sizes correctly. Add `min-h-0` when the child must shrink so an inner list can own the scroll.

### 3.3 `.no-scrollbar`

```css
.no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
.no-scrollbar::-webkit-scrollbar { display: none; }
```

Three declarations because no single property covers Firefox, legacy Edge, and Chromium. macOS hides overlay scrollbars by default, which is why this reads as a Windows/Linux-only defect and is easy to miss in review.

**Scrolling is unaffected** — this hides the indicator, not the overflow. Apply only where another affordance exists (a visibly clipped row, a snap strip). On a container whose only cue is the bar, hiding it hides the fact that there is more content.

### 3.4 Light-mode layering

```
Ground   (shell / page)   bg-zinc-50      dark:bg-bgApp
Surface  (cards, modals)  bg-white        dark:bg-bgPanel
                          shadow-sm       dark:shadow-none
                          border-zinc-200 dark:border-zinc-800
```

⚠️ **Do not use `bgOffWhite` (#E4E4E2) for cards.** It is *darker* than the `bg-zinc-50` (#fafafa) ground, so the card reads as a recessed slab and a harsh `border-zinc-400` has to do all the separation work. That combination — near-white page, grey cards, hard lines — is what "flat and blinding" describes. In light mode elevation comes from a **shadow**, not a border.

### 3.5 Global `:focus-visible`

```css
@layer base {
  *:focus-visible {
    outline: 2px solid theme('colors.cyan.500');
    outline-offset: 2px;
  }
}
```

82 elements carried `outline-none` with no replacement. `:focus-visible` (not `:focus`) only matches keyboard focus, so a mouse click still paints nothing — which is why authors reach for `outline-none` in the first place. `outline` (not `box-shadow`) never participates in layout and cannot be clipped by an `overflow-hidden` parent. In `@layer base`, so component-level `focus:ring-*` still wins.

### 3.6 Theme forking

`darkMode: "class"` is configured, `<html className="dark">` ships by default, and `DashboardShell` toggles `documentElement.classList` in sync with the `dark` boolean. **Both** paradigms work:

- `${dark ? 'a' : 'b'}` — dominant in this codebase
- `dark:` variants — valid, and correct for `hover:` states

Never write a bare `hover:text-white`. In light mode that is white-on-white and the control vanishes under the cursor. Always `hover:text-slate-900 dark:hover:text-white`. (24 instances of this defect have been fixed; 19 were hidden inside template literals where a static-className grep missed them.)

### 3.7 `<option>` elements need their own colours

They are rendered by the platform and do **not** inherit background or colour from the parent `<select>` on Windows or Linux. Styling only the select leaves the open list at OS defaults — white background, inherited light-grey text, unreadable.

Every `<select>` also carries `dp-select` (appearance-none + inline-SVG caret) from `globals.css`.

### 3.8 Truncation on user-generated text

- Titles in cards: `line-clamp-2` + `title={…}` for the full text
- Table text cells: `truncate`
- **Currency and numeric cells: `truncate tabular-nums`** — `GH₵10,000,000,000.00` is ~165px in a ~130px column, and `tabular-nums` additionally stops digit jitter as figures update

Kanban columns are `align-items: stretch`, so one unclamped title inflates every sibling column in the swimlane.

### 3.9 Empty and loading states are mandatory, and generously padded

A view with no data must never be visually identical to a failed fetch. Distinguish three states: **loading**, **empty**, **error**. Target the tablet viewport — `p-12 py-16`, centre-aligned, with an icon, a bold line, and an explanatory line. A bare left-aligned `<p>` reads as a stray caption at 1024px.

### 3.10 Modal scrims

`fixed inset-0 z-50 bg-black/60 backdrop-blur-sm`. All ten overlays are identical; do not introduce a variant.

---

## 4. State management

### 4.1 Filters live in the URL

```tsx
const searchParams = useSearchParams();
const selectedProjectId = searchParams.get('projectId') ?? '';
```

**There is deliberately no local `useState` mirror.** A `useState` synced from `searchParams` via `useEffect` is two stores for one fact, with a render in between where they disagree — browser Back updates the URL but not the state until the effect flushes, so the control briefly shows the wrong value.

### 4.2 Always build from the existing params

```tsx
const params = new URLSearchParams(searchParams.toString());
```

This route also carries `?taskId=` and `?chatId=` deep links from the notification tray. A fresh `URLSearchParams` silently drops them mid-session.

### 4.3 `router.replace`, never `push`, and always `{ scroll: false }`

A filter change is not a navigation step — with `push`, five filter changes need five Back presses to leave the page. Without `scroll: false`, Next scrolls to top and yanks a scrolled board back to the first row.

### 4.4 `localStorage` is read in an effect, never during render

The server has no `localStorage`. A render-time read produces markup the client cannot reproduce and React throws a hydration mismatch on the whole tree.

```tsx
useEffect(() => {
  if (hydrated.current) return;        // router.replace re-runs this effect
  hydrated.current = true;
  if (searchParams.get('projectId')) return;   // an explicit URL always wins
  try { stored = window.localStorage.getItem(KEY); } catch { return; }
  …
}, [router, pathname, searchParams]);
```

- **`try/catch` on both read and write.** `localStorage` *throws* rather than returning null in Safari private mode and on quota exhaustion. An unhandled throw in the write path aborts the URL update too, freezing the control.
- **Write only on deliberate change**, never on the hydration path — otherwise opening a shared link overwrites the recipient's remembered filter.

### 4.5 Any `new Date()` in initial state is a hydration bug

The server renders with its clock and timezone, the client with the user's. They disagree routinely — the server runs UTC, and any user west of it is on the previous day for part of every day. Near a month boundary that is a different month entirely.

```tsx
const [month, setMonth] = useState(EPOCH_MONTH);           // fixed constant
useEffect(() => { setMonth(currentMonth()); }, []);        // client only
```

`useEffect` flushes before the browser paints, so the placeholder is never visible.

### 4.6 `useSearchParams` requires a `<Suspense>` boundary

Next 14 refuses to build a route containing an unsuspended `useSearchParams` unless the route opts out of static rendering.

---

## 5. Database and strict typing

### 5.1 Migrations are written locally and **never executed**

Standing constraint. Create the file under `supabase/migrations/`; do not run `supabase db push`. Every migration must be **idempotent and re-runnable** — guard with `IF NOT EXISTS`, `WHERE NOT EXISTS`, or a `DO $$` block that checks `information_schema` first.

### 5.2 Adding a NOT NULL column to a populated table takes five ordered steps

Not interchangeable:

1. create the referenced table
2. insert the default row — must exist before anything points at it
3. add the column **nullable** — existing rows tolerate this
4. backfill
5. `SET NOT NULL` — succeeds only because (4) ran

Guard step 5 so an unexpected NULL reports rather than aborting and leaving 1–4 applied.

### 5.3 Changing a column type is three statements, not one

```sql
ALTER TABLE t ALTER COLUMN c DROP DEFAULT;    -- '' is not a valid date
ALTER TABLE t ALTER COLUMN c DROP NOT NULL;   -- nullification needs it
ALTER TABLE t ALTER COLUMN c TYPE date
  USING (CASE WHEN c ~ '^\d{4}-\d{2}-\d{2}$' THEN c::date ELSE NULL END);
```

The `USING` clause alone **aborts before touching a row**: `ALTER TYPE` validates the existing `DEFAULT ''` against the new type first (`22007`), and the clause's own nullification violates `NOT NULL` (`23502`).

Anchor the regex at both ends — unanchored, `'31 Dec 2026-01-01'` matches and then fails the cast inside the same statement.

Run a **pre-flight report** naming the values that will be discarded. After the migration they are unrecoverable.

### 5.4 NULL and empty string are different, and both differ from zero

| Value | Meaning |
|---|---|
| `NULL` | not recorded |
| `0` | a real zero allocation |
| `''` | invalid for a `date` column — `22007` |

Coercing an unspecified budget to `0` renders `GH₵0.00` and asserts a decision nobody made. A write path sending `''` to a date column fails outright — use `value?.trim() \|\| null`.

### 5.5 Views do not inherit new columns

`CREATE OR REPLACE VIEW` cannot *add* a column. Adding one to a base table requires **dropping and recreating** any view over it — and **grants do not survive the drop**, so reissue `GRANT SELECT … TO authenticated` or every authenticated read fails.

### 5.6 RLS is the boundary; application checks produce messages

- Permissive policies **OR** together — adding one *widens* access
- `AS RESTRICTIVE` policies **AND** — they are how `tasks_classification_tier1_only` withholds executive rows even where `tasks_select_scoped` would grant them
- `SECURITY DEFINER` bypasses RLS, but `auth.uid()` still resolves per-caller. Always pin `SET search_path = public` — a definer function without it is hijackable
- Fail **closed**: `get_user_tier()` returns NULL for an unreadable profile, and `NULL = 1` is NULL, not true

Never re-filter in application code what a policy already filters. Two expressions of one rule drift.

### 5.7 Aggregates leak through arithmetic

Compute every aggregate from the **tier-filtered array the client already holds**, never from a server-side `COUNT(*)`. RLS filters rows; a count over rows the caller cannot see still returns a number they should never have.

A department with zero visible rows must have **no entry at all** — not a zero-valued one. A zero-valued entry confirms the department exists and has hidden work.

### 5.8 `Task.id` is the display key, not the UUID

`mapTaskRowToTask` sets `id: row.display_id || row.id`. `Task.rowId` carries the real UUID.

Server Actions taking a task identifier expect the **display key** (`DP-041`) and resolve the UUID server-side. This conflation (DP-FIND-81) produced `22P02 invalid input syntax for type uuid` on writes and comparisons that were silently always false on reads.

### 5.9 `auth.users` cannot be written from SQL

GoTrue owns it. An RPC that INSERTs there produces un-loginable accounts. Use the admin API (`inviteUserByEmail`), and pass `data: { full_name }` so the profile constraint is satisfied at creation.

---

## 6. Working method

1. **Verify the premise before implementing it.** A directive naming a column, route, or table that does not exist is common. Check `information_schema`, the build manifest, or the import list first — several hours of this codebase's history are premises that were wrong.
2. **Grep with comments stripped.** A raw grep matched a `frameloop="demand"` mentioned in a comment while the actual prop had been deleted, and the regression shipped.
3. **Measure rather than assert.** "The midpoint desaturates" became actionable only as *"saturation 0.07 vs 0.41"*.
4. **Comments state why, not what.** A comment naming a deleted file is worse than none — it teaches readers to distrust the rest.
5. **Validate with `npx tsc --noEmit`, `npm run lint`, `npx next build`.** All three, every time. `tsc` alone misses JSX and route-level failures.
