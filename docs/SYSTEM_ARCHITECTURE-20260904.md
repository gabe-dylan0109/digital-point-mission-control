# System Architecture — 20260904

**Product:** Digital Point — Mission Control  
**Audience:** Executive leadership, auditors, ingesting agents  
**Stack pin:** Next.js `14.2.35` App Router · React 18 · TypeScript strict · Tailwind 3.4 · `@supabase/ssr` `0.12.4`  
**Freeze:** 2026-09-04

Dense, slide-rigid. Each `##` is one claim set.

---

## 1. Product shape

- Enterprise ERP for a multi-department Ghana agency: work, money, people, records, audit.
- Identity is a real Supabase session. No mock login overlay.
- Three clearance tiers: **1 Executive**, **2 Department Head**, **3 Employee**.
- Currency: GHS via `Intl.NumberFormat('en-GH')`. USD `$` is forbidden in product UI.
- Departments (closed): Global, Software, Design, Data, Comms & PR, Executive Ops, Unassigned.

---

## 2. App Router layout (empirical)

There is **no** `src/` directory. Roots: `app/`, `components/`, `lib/`, `hooks/`, `types/`. `@/*` maps to repo root.

| Route | File | Audience |
|---|---|---|
| `/login` | `app/login/page.tsx` | Public. Invite-fragment interceptor. |
| `/update-password` | `app/update-password/page.tsx` | Public (hash never reaches the server). |
| `/` | `app/(dashboard)/page.tsx` | Mission Board |
| `/ops` | `app/(dashboard)/ops/page.tsx` | Department Ops |
| `/armory` | `app/(dashboard)/armory/page.tsx` | Armory |
| `/timeline` | `app/(dashboard)/timeline/page.tsx` | Timeline |
| `/messages` | `app/(dashboard)/messages/page.tsx` | Messages |
| `/finance` | `app/(dashboard)/finance/page.tsx` | Financial Ledger |
| `/vault` | `app/(dashboard)/vault/page.tsx` | Executive Vault |
| `/recorder` | `app/(dashboard)/recorder/page.tsx` | Flight Recorder |

Canonical hrefs live in `lib/view-routes.ts` → `VIEW_HREF`. `ViewId` = `board | ops | armory | timeline | messages | finance | vault | recorder`.

**Shell:** `app/(dashboard)/layout.tsx` is `dynamic = 'force-dynamic'`. It validates the session (`loadDashboardSession`), reads the theme cookie, and mounts `DashboardShell` once. Module bodies are `children`. Sidebar / profile / command palette **do not remount** on module change.

**Deep links:** `?taskId=DP-002`, `?chatId=<uuid>`. Legacy `?view=` is rewritten onto the real segment (`router.replace(VIEW_HREF[next])`). `revalidatePath('/', 'layout')` after mutations — never a phantom path.

**Forbidden historical assumptions:** `/mission-board`, `/executive-vault`, `/flight-recorder` are **not** routes. `revalidatePath` of those names is a silent no-op.

---

## 3. `useTransition` navigation

`DashboardShell.navigateToView`:

1. `isViewPermitted(view, isTier1, isTier2)` — L2 mount guard. Vault/Recorder require Tier 1. Finance requires Tier 1 or 2. Failure → `board`.
2. `startNavTransition(() => router.push(VIEW_HREF[next], { scroll: false }))`.

**Why the transition:** `router.push` / `router.refresh()` outside `startTransition` suspends the route segment and can blank `<main>`. Inside a transition the current chrome stays interactive until the next pane is ready. `loading.tsx` per module (`ModuleSkeleton`) is the fallback, not a full-shell remount.

`useOptimisticAction` (`hooks/useOptimisticAction.ts`) also wraps `router.refresh()` in `useTransition`. Fire refresh **after** the Server Action await — a refresh in-flight fetches pre-write state and stamps it over the optimistic UI.

Filters: URL is the store (`useSearchParams`). `router.replace` + `{ scroll: false }`. Build from existing params so `taskId` / `chatId` survive.

---

## 4. FOUC prevention

Three layers. All required.

| Layer | Mechanism |
|---|---|
| SSR class | `app/layout.tsx` reads `theme` cookie. `<html className={isDark ? "dark" : undefined} suppressHydrationWarning>`. Default dark (`DEFAULT_THEME`). |
| Blocking script | `ThemeScript` is the **first child of `<head>`**. No async/defer. Runs `THEME_BOOTSTRAP_SCRIPT` — reads `localStorage.theme`, toggles `documentElement.classList` + `colorScheme`, mirrors cookie — **before `<body>` parses**. |
| Client sync | `DashboardShell` `useLayoutEffect` re-reads `readStoredTheme()` and `applyThemeClass` before paint. Cookie `initialDark` seeds `useState` so the first React paint matches SSR. |

A render-time `localStorage` read is a hydration mismatch. Cookie + blocking script + `useLayoutEffect` is the contract. Theme toggle writes both `localStorage` and a 1-year `SameSite=Lax` cookie (`lib/theme.ts`).

---

## 5. Edge + auth

- `middleware.ts` revalidates JWT with `getUser()`, not cookie-only `getSession()`.
- Unauthenticated (except `/login`, `/update-password`) → 302 `/login`.
- Signed-in `/login` → `/`.
- Matcher excludes `_next/static`, `_next/image`, `favicon.ico`, `api/socket`.
- Invite tokens arrive as URL **fragments**. Server never sees the hash — that is why `/update-password` is public.
- Sign-out: `supabase.auth.signOut()` then `window.location.href = '/login'`. Client-only `setLoggedIn(false)` is insufficient.
- Missing `profiles` row: same-route Identity Sync Failure (not `redirect('/login')` — that 307-loops with middleware).

---

## 6. Defence in depth

| Layer | Control |
|---|---|
| L1 DOM | Sidebar / Command Palette omit `execOnly` / `hiddenForTier3` items. |
| L2 Mount | `isViewPermitted` + path rewrite to `/`. Components `return null` if `!isExecutive` (Vault, Flight Recorder). |
| L3 RLS | Named policies. Forged client gets `[]` or insert denial. |

Hiding a nav item is not authorization. An empty RLS result must not be presented as “no activity yet.”

| Module | T1 | T2 | T3 |
|---|---|---|---|
| Board `/` | Yes | Yes | Yes (“My Desk”) |
| Ops `/ops` | Yes | Yes | Hidden |
| Armory `/armory` | Yes | Yes | Yes |
| Timeline `/timeline` | Yes | Yes | Yes |
| Messages `/messages` | Yes | Yes | Yes |
| Finance `/finance` | Yes | Read, dept-scoped | Hidden |
| Vault `/vault` | Yes | Hidden | Hidden |
| Recorder `/recorder` | Yes | Hidden | Hidden |

Finance **writes** remain Tier 1. Tier 2 cannot INSERT/UPDATE/DELETE `financials`, payroll, or Vault tables.

Canonical UI check: `isExecutive(user)` → `tierAsString(user.tier).includes('Tier 1')`. Never `tier === 1` alone (`User.tier` is `number | string`).

---

## 7. Forensic vs Flight Recorder

Two executive logs. Different tables. Different writers. Different purposes.

| | Flight Recorder | Forensic ledger |
|---|---|---|
| Table | `public.system_logs` | `public.system_audit_logs` |
| UI | `OperationsLog.tsx` · ViewId `recorder` · `/recorder` | No operator UI. Server-only. |
| Writer | `logSystemEvent` → `recordFlightEvent` try/catch | `logForensicAuditAction` (swallows errors) |
| Typical actions | `CREATED_TASK`, `UPDATED_TASK_STATUS`, `DELETED_TASK` | Payroll execute, future Tier 1 money mutations |
| Columns | actor_id, action, entity_id **uuid**, metadata | operator_id, action_type, payload jsonb, ip_address |
| INSERT | authenticated, `actor_id = auth.uid()` | authenticated, `operator_id = auth.uid()` |
| SELECT | `get_user_tier() = 1` | `get_user_tier() = 1` |
| UPDATE/DELETE | `USING (false)` | `USING (false)` |
| Failure mode | Must not fail the primary task mutation | Must not roll back a successful payroll/ledger write |

**`public.audit_logs`** is a third stream: task mentions / status / comments feeding the notification tray. Do not wire Flight Recorder to the bell. Do not store payroll facts in `system_logs`.

`system_logs.actor_id` FKs `auth.users`, not `profiles`. Resolve names via `directory_profiles`, never `profiles!actor_id(full_name)`.

---

## 8. Server Actions map

`app/actions/*.ts` — `'use server'`. Cookie-bound client. `getUser()` first. Unauthorized throws. Domain refusal returns `{ error: string }`.

| Domain | File | Notes |
|---|---|---|
| Tasks | `task.actions.ts` | display_id in, UUID resolved server-side |
| Projects | `project.actions.ts` | Tier 1 insert |
| Finance | `finance.actions.ts` | Write re-asserts Tier 1 |
| Payroll | `payroll.actions.ts` | Pesewa integer math; forensic log |
| Vault CRM / compliance | `crm.actions.ts`, `compliance.actions.ts` | |
| Access / admin | `access.actions.ts`, `admin.actions.ts` | |
| DM / notify | `dm.actions.ts`, `notification.actions.ts` | |
| Armory / profile | `armory.actions.ts`, `profile.actions.ts` | |
| Flight Recorder | `system-log.actions.ts` | |
| Task telemetry + forensic | `audit.actions.ts` | Two functions, two tables |

A `'use server'` file may export **only async functions**. Runtime constants (`TRANSACTION_TYPE`, `isEntryOverdue`) live in `lib/*.constants.ts`.

Optimistic writes go through `useOptimisticAction`. `rollbackUpdate` is required. Capture previous field **before** the optimistic set. Roll back the field, not a whole-array snapshot. Ghost writes (local state, no Server Action) have shipped three times — diagnose via the import list.

---

## 9. Realtime, storage, 3D

- Notifications: Postgres Changes filtered by `user_id` — bandwidth only. RLS is the control.
- DM inbox: `dm_messages` INSERT listener on the sidebar channel.
- PresenceProvider: online set + typing map.
- Command Palette: Cmd/Ctrl+K, 300ms debounce, capture-phase arrows, `dp:command-palette-toggle` for Vault 3D pause.
- Activity Matrix: `dynamic(..., { ssr: false })`, Vault/Tier 1 only.
- Workload Terrain: Board, all tiers.
- Avatars: private bucket → signed URL → `OptimizedAvatar` (`next/image`).

---

## 10. Humanist Depth (runtime)

- Light: paper/ink (`bg-zinc-50` ground, `bg-white` + `shadow-sm` surface). Do not use `bgOffWhite` for cards (darker than ground).
- Dark: near-black `bg-bgApp`, translucent zinc, `backdrop-blur`.
- Radius `rounded-xl` / `rounded-2xl`. Dual theme is mandatory.
- Nav: custom `NavIcons.tsx`, inset active well, mobile safe-area `pb-[calc(6rem+env(safe-area-inset-bottom))]`.
- Never `h-screen` on a child of `<main>`.

---

## 11. File map

- Shell: `app/(dashboard)/layout.tsx`, `components/DashboardShell.tsx`, `Sidebar.tsx`, `NavIcons.tsx`
- Modules: `MissionBoard`, `DepartmentOps`, `Armory`, `TimelineCalendar`, `MessagesView`, `FinancialLedger`, `ExecutiveVault`, `OperationsLog`, `CommandPalette`
- Theme: `lib/theme.ts`, `components/ThemeScript.tsx`
- Routes: `lib/view-routes.ts`
- RBAC: `lib/data.ts` (`tierAsString`, `isExecutive`)
- Policies: `supabase/migrations/*.sql` + `20260904000000_production_baseline.sql`

---

## 12. Auditor close

- Fail closed on unknown tier, missing profile, invalid uuid, unknown creation scope.
- Session-stamped actors on every log.
- UI is not the boundary.
- Flight Recorder and Forensic ledgers are immutable for `authenticated`.
- `mc_auditor` is optional. Migrations must not require it.
- If UI and RLS disagree, that is a defect.
