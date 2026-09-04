# AI Architect SOP — 20260904

**DP-SOP-ENG-001 · Standing architectural doctrine.**  
**Freeze:** 2026-09-04.  
Read before the first edit. Rules exist because the alternative produced a named failure.

**Governance lock:** Core systemic changes require **Managing Director approval** before implementation or `db push`. See §8.

---

## 0. Facts agents get wrong

| Assumption | Reality |
|---|---|
| There is no `/finance` (etc.) route | **Obsolete.** Modules are App Router segments under `app/(dashboard)/`. |
| Views are only `?view=` | `?view=` is a **legacy bookmark**. Canonical hrefs: `/`, `/ops`, `/armory`, `/timeline`, `/messages`, `/finance`, `/vault`, `/recorder`. |
| There is a `src/` directory | **No.** `app/`, `components/`, `lib/`, `hooks/`, `types/` at root. |
| `Task.id` is the UUID | **No.** `Task.id` = `display_id` (`DP-041`). UUID is `Task.rowId`. |
| Roster is `from('profiles')` | **No.** Own-row RLS. Use `directory_profiles`. |
| Flight Recorder = Forensic | **No.** `system_logs` ≠ `system_audit_logs` ≠ `audit_logs`. |
| `revalidatePath('/executive-vault')` | Silent no-op. Always `revalidatePath('/', 'layout')`. |
| `tier === 1` | `User.tier` is `number \| string`. Use `tierAsString` / `isExecutive`. |

Component names: `Armory.tsx`, `MessagesView.tsx`, `OperationsLog.tsx` (Flight Recorder). Access control lives inside `ExecutiveVault.tsx`. There is no `AccessControl.tsx` or `TheArmory.tsx`.

---

## 1. Humanist Depth — design laws

Rev 2.0. Brutalist / Material Honesty is withdrawn.

| Law | Required | Forbidden |
|---|---|---|
| Elevation | Soft shadow on light surfaces | Hard 1px border as the only separator |
| Radius | `rounded-xl` / `rounded-2xl` | Sharp 90° chrome |
| Palette | Warm, muted. Dual theme | Harsh primaries; shipping one mode |
| Type | Hierarchy via weight/size | ALL-CAPS except small labels / pills |
| Light ground | `bg-zinc-50` page, `bg-white` + `shadow-sm` card | `bg-bgOffWhite` cards (darker than ground → recessed slab) |
| Dark | `bg-bgApp`, translucent zinc, `backdrop-blur` | Flat #000 slabs with no depth |
| Focus | Global `:focus-visible` cyan outline | Bare `outline-none` with no replacement |
| Hover | `hover:text-slate-900 dark:hover:text-white` | Bare `hover:text-white` (invisible in light) |
| Options | Colour `<option>` explicitly | Inherit from `<select>` (Windows/Linux unreadable) |
| Safe area | `pb-24 pb-[calc(6rem+env(safe-area-inset-bottom))]` | `pb-16` (tab bar is ~75px) |
| Height | `flex-1 min-h-0` | `h-screen` / `h-full` on a child of `<main>` |
| Empty states | loading ≠ empty ≠ error; padded `p-12 py-16` | Bare left-aligned `<p>` |
| Modals | `fixed inset-0 z-50 bg-black/60 backdrop-blur-sm` | One-off scrims |
| Numbers | `truncate tabular-nums` on currency | Unclamped `GH₵10,000,000,000.00` |
| Avatars | Hashed `AVATAR_TINTS` from id | Stored colour preference; one flat grey |

Token registry: Tailwind `theme.extend.colors` (`bgApp` `#0a0a0a`, `bgSidebar` `#0f0f0f`, `bgOffWhite` `#E4E4E2` for paper only). Nav motion respects `motion-reduce:transform-none`.

---

## 2. `next/image` avatar rules

Raw `<img>` for operator avatars is a defect.

1. Use `components/OptimizedAvatar.tsx` (or the same pattern in `ProfileModal`).
2. **Never mutate `src` in `onError`.** `next/image` owns src. Set `errored` state and render `fallback`.
3. Provide `width` + `height`, or `fill` inside a relatively positioned, sized parent with `sizes`.
4. `className` includes `aspect-square object-cover`.
5. Persist **storage paths**. Mint signed URLs server-side (`getSignedAvatarUrls`). A path is not an `<img src>`.
6. `next.config.mjs` `images.remotePatterns` **must** allow:
   - `https://<project>.supabase.co/storage/v1/object/sign/**`
   - `https://<project>.supabase.co/storage/v1/object/public/**`
7. Bucket `avatars` is **private**. `sign/` is the live path. `public/` remains for armory/legacy. Pathname-scoped — do not open the whole host.
8. Signed URLs carry a rotating `token` query. The optimizer caches the **optimized bytes**, not the token. Do not treat token expiry as a missing image if the optimized cache still holds.

Adding a new avatar host or path prefix is a **core systemic change** (§8).

---

## 3. Tier 2 ledger restrictions

Tier 2 = Department Head. Not an executive.

| Surface | Tier 2 |
|---|---|
| Nav `/finance` | Visible (`deptHeadOk`) |
| `financials` SELECT | Own department slug only. NULL/global rows hidden |
| `financials` INSERT/UPDATE/DELETE | **Denied.** RLS `financials_write_tier1` + `assertFinanceAuthorized` throws |
| Payroll runs / distributions | **Denied** (Tier 1 four-verb policies) |
| Vault `/vault` | Hidden; L2 rewrite to `/` |
| Flight Recorder `/recorder` | Hidden; L2 rewrite to `/` |
| Forensic `system_audit_logs` SELECT | Denied (`get_user_tier() = 1`) |
| CSV export | Exactly the on-screen (already scoped) rows |

Do not “helpfully” add a Tier 2 write path, a global ledger SELECT, or a payroll preview that reads other departments. Widening ledger access is a **core systemic change** (§8).

Overdue is derived (`isEntryOverdue` in `lib/finance.constants.ts`). Never persist `Overdue`.

Money writes use **integer pesewas** (`Math.round(val * 100)`). Empty → null/refuse, not `0`. `0` is a real zero allocation.

---

## 4. Data mutations

### 4.1 `useOptimisticAction` only

`hooks/useOptimisticAction.ts`. `rollbackUpdate` is required by the type. Capture the previous field **before** `optimisticUpdate`. Roll back that field, not an array snapshot.

### 4.2 Ghost writes

A handler that mutates React state and never calls a Server Action. Diagnose via **imports**. Occurred: Vault kanban drop, Timeline drag-to-date, Vault task create. `router.refresh()` makes the snap-back instant — it is not a cache bug.

### 4.3 Server Actions return refusals

`Promise<{ success: true } | { error: string }>`. `throw` = transport/session failure only.

### 4.4 `'use server'` exports

Async functions only. Values → `lib/*.constants.ts`.

### 4.5 Fail-silent secondary mutations

Flight Recorder and Forensic logs must not fail the primary write. Await inside `try/catch`. Log `console.error`. Return primary success. Call only on the success path. Stamp actor server-side. `system_logs.entity_id` is uuid — pass `tasks.id`.

---

## 5. Next.js caching + navigation

- `revalidatePath('/', 'layout')` only.
- `router.refresh()` after await, inside `startTransition`.
- Module switches: `startNavTransition(() => router.push(VIEW_HREF[id], { scroll: false }))`.
- Filters: URL only. `router.replace`, `{ scroll: false }`, clone existing `URLSearchParams`.
- `localStorage` in an effect, never during render. `try/catch` both read and write.
- `new Date()` in `useState` initializer is a hydration bug. Use a constant + `useEffect`.
- `useSearchParams` requires `<Suspense>`.
- `force-dynamic` on the dashboard layout is declared so a client swap cannot silently static-cache the task list.

---

## 6. Database

- Migrations are written, **never executed** by the agent.
- Idempotent: `IF NOT EXISTS`, `WHERE NOT EXISTS`, `DO $$` + `information_schema` / `pg_constraint` / `pg_roles`.
- Custom role grants (`mc_auditor`) **must** be conditional. Unconditional GRANT aborts fresh Docker / empty hosted projects.
- NOT NULL on a populated table: create ref → insert default → add nullable → backfill → guarded `SET NOT NULL`.
- Type change: DROP DEFAULT, DROP NOT NULL, `ALTER … TYPE … USING` with anchored regex. Pre-flight the discarded values.
- NULL ≠ 0 ≠ `''`.
- Views do not inherit columns. DROP + recreate + **re-GRANT**.
- Aggregates from the tier-filtered client array, never `COUNT(*)` over RLS-hidden rows. Zero visible rows → omit the department entry entirely.
- `auth.users` is GoTrue-owned.

---

## 7. Working method

1. Verify the named column / route / table exists before implementing.
2. Grep with comments stripped.
3. Measure, do not assert (“saturation 0.07 vs 0.41”).
4. Comments state why.
5. Validate: `npx tsc --noEmit`, `npm run lint`. `tsc` alone misses JSX and route failures.

---

## 8. Managing Director approval — mandatory

The following are **core systemic changes**. Do not implement, migrate, push, or widen them without explicit Managing Director approval recorded in the request:

- Schema: new tables, dropped tables, column type changes, NOT NULL on populated tables.
- RLS: any new permissive policy, any dropped restrictive policy, any change to `get_user_tier` / `can_access_*` / ledger / payroll / classification predicates.
- Auth / provisioning: `handle_new_user`, `provision_operator`, invite flow, middleware matcher.
- Money: finance write authority, pesewa storage, payroll split/retention, forensic ledger shape.
- Routing architecture: adding/removing App Router segments, changing `VIEW_HREF`, changing L2 `isViewPermitted`.
- Storage: bucket publicity, `next/image` `remotePatterns` host/path, avatar signing.
- Custom roles: creating `mc_auditor` (or any role) on an environment; unconditional grants.
- Executing `supabase db push` / applying migrations to production or a linked remote.

Additive UI inside an existing module, copy, and isolated styling are not core systemic changes.

If approval is absent: write the migration file, document the risk, **stop**. Do not apply.

---

## 9. Command palette + search

- Cmd/Ctrl+K. No Alt.
- Debounce 300ms. Sanitize `% _ , ( ) \` before `ilike`.
- `preventDefault` on ArrowUp/ArrowDown/Enter/Escape in capture phase.
- Never offer a `ViewId` Sidebar hides for that tier.

---

## 10. Validation gate

Every change that touches TS/TSX:

```
npm ci
npx tsc --noEmit
npm run lint
```

Exit 0 on all three. A typing error is an architectural violation.
