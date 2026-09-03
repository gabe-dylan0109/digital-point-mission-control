# Digital Point Mission Control — System Architecture

**Product:** Digital Point — Mission Control  
**Audience:** Executive leadership and auditors  
**Source of truth:** Live codebase (Next.js App Router, React, TypeScript, Supabase PostgreSQL)  
**Stack pin:** Next.js `14.2.35` · React 18 · Tailwind CSS 3.4 · `@supabase/ssr` `0.12.4`

This document is structured as presentation slides. Each `## Slide N:` heading is a slide title. Bullet lists are slide body copy. `> Speaker Notes:` blockquotes are presenter depth, not slide text.

---

## Slide 1: Mission Control at a Glance

- Enterprise operations platform for Digital Point — a multi-department agency running work, money, people, and records in one authenticated shell.
- Single-page application after login: modules switch via `?view=` inside `/`, not separate Next.js routes.
- Identity is a real Supabase session. There is no mock login overlay on the dashboard.
- Three clearance tiers (1 Executive, 2 Department Head, 3 Employee) govern what is mounted, what is listed, and what Postgres will return.

> Speaker Notes: `app/layout.tsx` titles the product “Digital Point — Mission Control” and describes it as an “Enterprise ERP operations platform.” `app/page.tsx` is a Server Component (`dynamic = 'force-dynamic'`) that validates the session, loads `profiles` + tasks, and hands a typed `User` into `DashboardShell`. Client views are `ViewId`: `board`, `ops`, `armory`, `timeline`, `messages`, `finance`, `vault`, `recorder`. Forbidden `?view=` values are rewritten to the Mission Board so a forged URL never mounts a restricted module.

---

## Slide 2: What the Platform Actually Runs

- **Work:** Kanban Mission Board, departmental ops, sequential workflow (`backlog → in_progress → review → deployed`).
- **Command:** Global Command Palette (Cmd/Ctrl+K) for module jump and task search.
- **Money:** Financial Ledger (GHS) and Vault treasury; writes remain Tier 1.
- **People & records:** Direct messages, Armory (assets + SOPs), compliance, CRM, access control.
- **Audit:** Two ledgers — `audit_logs` (task/notification telemetry) and `system_logs` (Flight Recorder operations log).

> Speaker Notes: Currency is Ghanaian Cedi via `Intl.NumberFormat('en-GH', { currency: 'GHS' })`. The US dollar sign is forbidden in product UI (`Knowledge Base/DESIGN_SYSTEM_TOKENS.ts`, `lib/finance.constants.ts`). Departments are a closed taxonomy: Global, Software, Design, Data, Comms & PR, Executive Ops, plus Unassigned as a fail-safe (`lib/types.ts`).

---

## Slide 3: Runtime Topology

- **Edge:** `middleware.ts` revalidates the JWT with `getUser()` (not cookie-only `getSession()`).
- **Public routes:** `/login` (sign-in + invite fragment interceptor) and `/update-password` (invite/recovery, reachable without a server-visible session).
- **Authenticated shell:** `/` only. All modules are client views inside `DashboardShell`.
- **Data plane:** Browser and Server Actions talk to Supabase with the caller’s anon key + session cookies. RLS is the authorization boundary.

> Speaker Notes: Unauthenticated requests (except `/login` and `/update-password`) 302 to `/login`. Signed-in users hitting `/login` bounce to `/`. Invite tokens arrive as URL fragments (`#access_token=…`); the server never sees the hash, which is why `/update-password` is exempted at the edge and `app/login/page.tsx` forwards invite/recovery types in the browser. Matcher excludes `_next/static`, `_next/image`, `favicon.ico`, and `api/socket`.

---

## Slide 4: Technology Stack (Empirical)

- **App:** Next.js 14.2 App Router, React 18, TypeScript strict, Tailwind CSS (`darkMode: 'class'`).
- **Auth & data:** `@supabase/ssr` + `@supabase/supabase-js`; PostgreSQL with Row Level Security on every sensitive table.
- **UI motion / 3D:** lucide-react icons; custom `NavIcons.tsx` SVGs; Three.js / `@react-three/fiber` for Workload Terrain and Activity Matrix (lazy, Vault-only for the matrix).
- **Content:** `react-markdown` for Armory SOP bodies.

> Speaker Notes: Server Actions live under `app/actions/` (`'use server'`). Runtime values shared with Client Components must not be exported from those files — they compile into action proxies. That is why `TRANSACTION_TYPE` lives in `lib/finance.constants.ts`, not `finance.actions.ts`. 3D (`ActivityMatrix`) is `dynamic(..., { ssr: false })` so WebGL never runs during SSR or in Tier 2/3 bundles that never mount the Vault.

---

## Slide 5: Pillar 1 — System Overview

- Mission Control is the operating system for Digital Point’s delivery, finance, and executive oversight.
- Operators authenticate once; the shell then shows only the modules their tier may see.
- The database, not the React tree, is the security control. UI predicates hide doors; RLS bars the room.
- 11th-hour integrations now in the tree: Flight Recorder, Command Palette, Humanist Depth visual language.

> Speaker Notes: New operators are inserted into `public.profiles` by `handle_new_user` at default **tier 3**. Display name is `full_name` (NOT NULL). There is no `color` column on profiles — person colour is derived from row id where needed. Avatar paths live in a private `avatars` bucket and are signed per render (`getSignedAvatarUrls`).

---

## Slide 6: Pillar 2 — Humanist Depth (Design Doctrine)

- **Rev 2.0 “Humanist Depth”** replaced the earlier brutalist treatment.
- Soft elevation via shadow, not a hard 1px border on every surface.
- Corners are `rounded-xl` / `rounded-2xl`. Sharp 90° corners are Rev 1.0.
- Warm, muted palette. Harsh saturated primaries are avoided.
- Typography carries hierarchy. ALL-CAPS is reserved for small labels (status pills, rail captions).
- Light and dark themes are first-class. Shipping one mode only is a defect.

> Speaker Notes: Token registry is in Tailwind `theme.extend.colors` (`bgApp` `#0a0a0a`, `bgSidebar` `#0f0f0f`, `bgOffWhite` `#E4E4E2` for light paper). Dark glass on executive surfaces uses translucent zinc, `backdrop-blur`, and deep shadows (see `OperationsLog` card tokens). Person tints (`AVATAR_TINTS` in `ExecutiveVault.tsx`) are hashed from id so the same person is the same colour on every device — never a stored preference, never one flat grey.

---

## Slide 7: Humanist Depth — Light Paper, Dark Glass

- **Light:** paper and ink — off-white canvas (`bg-bgOffWhite` / stone), ink text, soft structural shadows.
- **Dark:** dark glass — near-black shell (`bg-bgApp`), inset “debossed” active nav wells, translucent cards.
- Theme toggle lives in the sidebar (`role="switch"`). `document.documentElement.classList.toggle('dark', dark)`.
- Default first paint is dark (`<html className="dark">` in root layout).

> Speaker Notes: Sidebar active state is an inset shadow well (`shadow-[inset_0_2px_4px_…]`) plus a 1px rim — depth by recession, not a filled pill. Flight Recorder cards: light `bg-white/90` + `shadow-[0_8px_24px_rgba(28,25,23,0.08)]`; dark `bg-zinc-900/40 backdrop-blur-md` + `border-white/10`. Motion on nav icons respects `motion-reduce:transform-none`.

---

## Slide 8: Navigation Language (NavIcons)

- Custom 24×24 stroke icons, not a generic icon pack, for primary modules.
- Each icon has a small hover/focus animation (lift, hinge, sweep, 360° spin on Finance).
- Flight Recorder uses `NavRecorderIcon` — radar dish with a sweep arm that rotates on hover.
- Collapsed rail (64px) shows sighted `RailTip` tooltips on hover and focus-visible; native `title` is not enough for keyboard users.

> Speaker Notes: Implemented in `components/NavIcons.tsx`. Icons: Board (2×2 cells), Ops (stacked plates), Armory (crate lid hinge), Timeline (calendar day nudge), Messages (bubble strokes), Finance (dollar path full rotation), Vault (shackle lift), Recorder (concentric circles + sweep). Sidebar collapse key: `dp_sidebar_collapsed` in `localStorage`. Desktop is an in-flow left rail; mobile is a fixed bottom tab bar of the same `visibleNavItems`.

---

## Slide 9: Pillar 3 — Role-Based Access Control

- **Tier 1 — Executive:** all modules, all departments, Vault, Flight Recorder, finance writes, operator provisioning.
- **Tier 2 — Department Head:** departmental work, Financial Ledger **read** of own department, no Vault, no Flight Recorder.
- **Tier 3 — Employee:** Mission Board as “My Desk”, Armory, Timeline, Messages. No Ops, Ledger, Vault, or Recorder in the nav.
- Canonical UI check: `isExecutive(user)` → `tierAsString(user.tier).includes('Tier 1')`. Never `tier === 1` alone.

> Speaker Notes: `User.tier` is `number | string`. Live `profiles.tier` is integer 1/2/3; legacy strings like `'Tier 1 — Executive'` still exist in types. `tierAsString()` normalizes both. Database authority is `public.get_user_tier()` — `SECURITY DEFINER` SQL that selects `profiles.tier` for `auth.uid()`. It returns NULL with no profile, so `= 1` **fails closed**. New auth users default to tier 3 via `handle_new_user`.

---

## Slide 10: Defence in Depth — Three Layers

- **L1 — DOM exclusion:** Sidebar and Command Palette omit the nav item (`execOnly` / `hiddenForTier3`). The control is not rendered.
- **L2 — Mount / URL guard:** `isViewPermitted()` in `DashboardShell`. Vault and Recorder require Tier 1; finance requires Tier 1 or 2. Bad `?view=` is replaced with `board`.
- **L3 — RLS:** Postgres policies. A forged client still receives empty sets or insert denials. This is the only cryptographic boundary.
- Component fail-closed: `OperationsLog` and `ExecutiveVault` `return null` if `!isExecutive(currentUser)`.

> Speaker Notes: Hiding a nav item is not authorization. Comments in `Sidebar.tsx` call this the “ghost door”: if a Tier 2 user opened a Tier-1-only table, RLS would return `[]`, which looks like “no data yet.” The UI must agree with the database. Task classification uses a **RESTRICTIVE** policy (`tasks_classification_tier1_only`) so executive-classified tasks stay invisible unless the caller is Tier 1 or the assignee.

---

## Slide 11: Module Visibility Matrix

| Module | ViewId | Tier 1 | Tier 2 | Tier 3 |
| --- | --- | --- | --- | --- |
| Mission Board | `board` | Yes | Yes | Yes (“My Desk”) |
| Department Ops | `ops` | Yes | Yes | Hidden |
| Armory | `armory` | Yes | Yes | Yes |
| Timeline | `timeline` | Yes | Yes | Yes |
| Messages | `messages` | Yes | Yes | Yes |
| Financial Ledger | `finance` | Yes | Yes (dept-scoped read) | Hidden |
| Executive Vault | `vault` | Yes | Hidden | Hidden |
| Flight Recorder | `recorder` | Yes | Hidden | Hidden |

> Speaker Notes: Command Palette `ROUTES` mirrors this matrix (`execOnly` on vault and recorder; `hiddenForTier3` on ops and finance). Palette must never offer a view Sidebar structurally hides. Finance **writes** are still Tier 1 only (`financials_write_tier1`, re-checked in `finance.actions.ts`). Tier 2 sees their department’s rows via `financials_select_scoped`.

---

## Slide 12: Identity, Roster, and Masking

- Session user is resolved in `app/page.tsx` from `auth.getUser()` + `profiles`.
- Base table `profiles` SELECT is **own-row** (`profiles_select_own`) so a stray `from('profiles')` cannot leak the roster.
- Company-wide names, departments, and emails go through view `directory_profiles` (definer-rights, sensitive columns CASE-masked).
- Staged additive policy `profiles_select_tier1`: Tier 1 may SELECT every `profiles` row. Does not drop own-row policy.

> Speaker Notes: Masked on the view unless owner or Tier 1: `emergency_contact`, `clearance`, `vault_access`. Email is exposed on the directory as work identity. `get_user_tier()` / `auth.uid()` still evaluate as the requesting operator even though the view is definer-rights. Flight Recorder names are loaded from `directory_profiles`, not a PostgREST embed — `system_logs.actor_id` FKs to `auth.users`, not `profiles`.

---

## Slide 13: Pillar 4 — Core Modules

- **Mission Board** — global Kanban, project swimlanes, executive metric bar, Workload Terrain.
- **Department Ops** — department-scoped board and delegation (Tier 1/2).
- **Armory** — assets and SOP/knowledge documents, department-siloed, clearance-gated.
- **Timeline / Calendar** — due-date surface over the same `tasks` rows.
- **Messages** — DM threads, Realtime, attachments, presence/typing.
- **Financial Ledger** — invoices, expenses, budgets; GHS; CSV export.
- **Executive Vault** — treasury, compliance, clients, access control, exec ops, Activity Matrix.
- **Flight Recorder** — Tier 1 operations log UI (`OperationsLog.tsx`).
- **Command Palette** — Cmd/Ctrl+K over the same visibility rules.

> Speaker Notes: `DashboardShell` is the composition root: Sidebar + one mounted view + ProfileModal + CommandPalette. Tasks are server-fetched once per page load (`fetchTasks`) and held in client state; `revalidatePath('/', 'layout')` after mutations refreshes the tree. Delete is server-first (`deleteTask`) so a failed RLS delete cannot zombie-hide a row locally.

---

## Slide 14: Mission Board & Task Engine

- Kanban columns match workflow: Backlog, In Progress, Review, Deployed.
- Task identity in the UI is **display id** (`DP-041`), not the UUID. UUID is `Task.rowId` for FK writes.
- Every task **must** belong to a project (`project_id` NOT NULL). Titles are unique per project (case-insensitive, trimmed).
- Global (top-level) task create is Tier 1. Department Heads create **delegated** sub-tasks (`scope: 'delegated'`).
- Sequential transitions only — skip-a-column is refused server-side (`isValidTransition`).

> Speaker Notes: `createTask` / `updateTaskStatus` / `deleteTask` / `updateTaskDetails` live in `app/actions/task.actions.ts`. Current status for a drag is **read from the database**, never trusted from the client. Sub-tasks as child `tasks` rows (`parent_task_id`) are distinct from checklist `public.subtasks` (title + `is_completed` only). Board card roll-ups use `fetchSubtaskRollups()` against `subtasks`, not child tasks. Classification `'executive'` is RESTRICTIVE SELECT.

---

## Slide 15: Command Palette (Cmd/Ctrl+K)

- Global accelerator: Meta/Ctrl+K, no Alt. Mounted once at the dashboard root.
- Two result kinds: **routes** (modules the caller is allowed to see) and **tasks** (debounced ILIKE search, limit 8).
- Keyboard: arrow keys, Enter to activate, focus trap inside the dialog.
- Opening a task switches to the Mission Board and dispatches `dp:open-task`.
- Palette open/close is broadcast on `window` as `dp:command-palette-toggle` so the Vault’s 3D matrix can pause.

> Speaker Notes: `components/CommandPalette.tsx`. Task search sanitizes `% _ , ( ) \` before ILIKE so user input cannot become wildcards. Routes use the same `execOnly` / `hiddenForTier3` flags as Sidebar. This app has no Next.js sub-routes for modules — “navigate” means `onNavigate(viewId)` which writes `?view=`. There is nothing for `next/navigation` to push except that query string.

---

## Slide 16: Financial Ledger

- Visible to Tier 1 and Tier 2 (`deptHeadOk`). Hidden from Tier 3.
- **Read:** `financials_select_scoped` — Tier 1 all rows (including global/NULL department); others their department slug.
- **Write:** Tier 1 only (`financials_write_tier1` + `assertFinanceAuthorized` in `finance.actions.ts`).
- Statuses stored: Paid / Pending. **Overdue is derived** at render from dates, never persisted.
- Export CSV downloads exactly the rows already on screen.

> Speaker Notes: Department on ledger rows is a **slug** (`software`, `executive-ops`, …). Empty string means global/NULL, visible to Tier 1 only. Profiles store Title-Case labels; a naive string compare would match nothing — the scoped policy maps via `get_user_department()`. Overdue must not be a selectable status (`lib/finance.constants.ts` `isEntryOverdue`). Project budgets remain command information; write of budget totals is Tier 1.

---

## Slide 17: Executive Vault

- Tier 1 only. Entire subtree unmounted for anyone else (L1 + L2 + component `return null`).
- Tabs: Treasury & Ledger, Statutory Compliance, Client Intelligence, Access Control, Executive Ops.
- Access Control provisions operators (`provisionOperator`) and patches clearance / vault access — re-verified server-side.
- Activity Matrix (Three.js) is a fixed ambient backdrop, paused while the command palette is open or tabs are transitioning.
- Compliance and client deals are Vault-scoped tables with Tier 1 RLS.

> Speaker Notes: `components/ExecutiveVault.tsx`. `fetchAccessRecords` reads `directory_profiles` so sensitive columns stay masked for non-executives even if they invoke the action. Compliance dates are strict (`20260818120000_strict_compliance_dates.sql`). Client deals: stages NEGOTIATION / PENDING / CLOSED. Vault exec-ops task create still goes through `createTask` with the same project and due-date contracts.

---

## Slide 18: Department Ops, Armory, Timeline, Messages

- **Department Ops:** department switcher for Tier 1; Heads stay in their silo. Delegation writes real child tasks.
- **Armory:** assets + markdown SOPs. Document SELECT is `get_user_tier() <= minimum_tier` plus department/global audience rules. Storage buckets: `armory_assets`, plus private avatars.
- **Timeline:** calendar of the same tasks; reschedule is a real update, not local-only.
- **Messages:** DM threads, `is_thread_participant()` RLS, Realtime on `dm_messages` / `notifications`, message and task attachment buckets.

> Speaker Notes: Open messaging matrix: anyone can find anyone via `directory_profiles`; message **history** is still participant-only. Presence (`PresenceProvider`) tracks online ids and typing-in-thread via a Realtime channel. Notifications kinds: `task_assigned`, `task_comment`, `task_status`, `mention`, `dm_message`. Bell tray is per-recipient `notifications` rows plus a legacy derivation from `audit_logs`. Storage paths are scoped to `<auth.uid()>/…` (`isOwnedScopedPath`).

---

## Slide 19: Pillar 5 — Security & Audit Dual Ledger

- **`public.audit_logs`:** task telemetry that feeds mentions/notifications (`STATUS_UPDATE`, `ACCESS_DENIED`, `COMMENT_ADDED`, `TASK_ASSIGNED`, `MENTION`). Actor is session-stamped in `logSystemAction`.
- **`public.system_logs`:** Flight Recorder — operations log (`CREATED_TASK`, `UPDATED_TASK_STATUS`, `DELETED_TASK`, plus any future `logSystemEvent` tags).
- They are not interchangeable. Notification UX must not be wired to `system_logs`; executive forensics must not depend on mention rows.
- Both are append-oriented. Flight Recorder UPDATE/DELETE policies are explicit `USING (false)`.

> Speaker Notes: `audit_logs` SELECT is Tier 1 (`audit_logs_select_tier1`) plus own-mentions (`mentioned_user_id = auth.uid()`). `system_logs` SELECT is Tier 1 only — no own-row read-back. That is why operators can write events they cannot later list. `logSystemAction` vs `logSystemEvent` are separate Server Actions in `audit.actions.ts` and `system-log.actions.ts`.

---

## Slide 20: Flight Recorder — Executive Operations Log

- UI module: `components/OperationsLog.tsx`, nav label **Flight Recorder**, `ViewId` `'recorder'`.
- Visible only to Tier 1 (Sidebar `execOnly`, Command Palette `execOnly`, mount `isTier1`, component `isExecutive`).
- Lists newest-first: timestamp (en-GB, 24h), actor name, action chip, entity id, metadata key/value chips.
- Humanist Depth styling: paper/ink light, dark glass cards, filter field for actor/action/entity.
- Empty state is honest: “No operations recorded yet,” not a fake seed.

> Speaker Notes: Fetch path is `fetchSystemLogs()` (Server Action). Actor names come from `directory_profiles`. `entity_id` is the **task UUID**, because the column type is uuid — passing `DP-001` would fail the insert. UI truncates long UUIDs. Search is client-side over the already-authorized row set. Theme tokens are local to the component (`t.card`, `t.chip`, `t.meta`).

---

## Slide 21: Flight Recorder — Schema and RLS

- Table `public.system_logs`: `id uuid`, `created_at timestamptz`, `actor_id` → `auth.users`, `action text`, `entity_id uuid`, `metadata jsonb`.
- **INSERT:** `authenticated`, `WITH CHECK (actor_id = auth.uid())`. No impersonation.
- **SELECT:** `get_user_tier() = 1` only. NULL tier fails closed.
- **UPDATE / DELETE:** denied. Grants: SELECT+INSERT to `authenticated`; UPDATE/DELETE revoked.
- Migration file: `supabase/migrations/20260831065153_add_flight_recorder.sql` (apply with `npx supabase db push`).

> Speaker Notes: `logSystemEvent` never accepts `actorId` from the client; it stamps `user.id` from `getUser()`. Insert failure returns `{ error }`; missing session throws. Task mutations wrap this in `recordFlightEvent()` try/catch so a log outage cannot fail create/status/delete. Privilege GRANT SELECT to `authenticated` is still filtered by RLS; a future permissive SELECT policy would be the widening to watch.

---

## Slide 22: Flight Recorder — Task Lifecycle Feed

- Wired only on **successful** paths in `app/actions/task.actions.ts`.
- `createTask` → `CREATED_TASK` + `{ title }` after insert returning `id`.
- `updateTaskStatus` → `UPDATED_TASK_STATUS` + `{ title, old_status, new_status }`. Old status is the pre-update database value.
- `deleteTask` → `DELETED_TASK` + `{ title }` from RETURNING `id, title`.
- Log failure is `console.error` only. The operator’s mutation still returns success.

> Speaker Notes: `updateTaskDetails` (Task Panel save, including status pills) is **not** wired — only the sequential `updateTaskStatus` path. Subtask create/delete are not wired. If `system_logs` has not been pushed, inserts fail silently and work continues. `entity_id` is `tasks.id` (uuid). Display ids remain in `title` metadata and in the Kanban, not in the uuid column.

---

## Slide 23: Server Actions Map (Write Paths)

- **Tasks:** `createTask`, `updateTaskStatus`, `updateTaskDetails`, `deleteTask`, comments, subtasks, assignable profiles.
- **Projects:** `fetchProjects`, `createProject` (Tier 1 insert policy).
- **Finance:** overview, create entry, status/description patches (write re-asserted Tier 1).
- **Vault:** compliance CRUD, client deals, `updateUserAccess`, `provisionOperator`.
- **Comms:** DM threads/messages, notifications, armory documents/assets, profile/avatar.
- **Audit:** `logSystemAction` / `fetchAuditLogs`; `logSystemEvent` / `fetchSystemLogs`.

> Speaker Notes: Every action file constructs a cookie-bound `createServerClient` and calls `getUser()` first. Unauthorized throws. Domain errors return `{ error: string }` rather than throwing, except session absence. `revalidatePath('/', 'layout')` is the invalidation used after task and many other writes so Board, Vault, calendar, and Ops share one cache tree. There is no `/executive-vault` URL — revalidating that path would be a silent no-op.

---

## Slide 24: Data Model (Principal Tables)

- **Identity:** `auth.users`, `public.profiles`, view `directory_profiles`.
- **Work:** `projects`, `tasks` (classification, parent, assignee, project, attachments), `subtasks`, `task_comments`.
- **Money:** `financials`, `project_budgets`.
- **Vault:** `compliance_records`, `client_deals`.
- **Comms:** `dm_threads`, `dm_participants`, `dm_messages`, `notifications`.
- **Knowledge:** `armory_assets`, `armory_documents`.
- **Audit:** `audit_logs`, `system_logs` (+ `forensics.audit_logs` in remote schema for table DML forensics).

> Speaker Notes: Remote snapshot is `supabase/migrations/00000000000000_remote_schema.sql`. Subsequent timestamped files are additive. Notable: unique project-task titles (`20260829170657`), assignee visibility (`20260829173920`), attachments/armory storage RLS (`20260830053747`), Flight Recorder (`20260831065153`), profiles Tier 1 SELECT (`20260831075113`). Storage buckets include `avatars`, `armory_assets`, `message_attachments`, `task_attachments`.

---

## Slide 25: Storage and Attachments

- Private buckets. Paths are owned by `auth.uid()` prefix; policies match folder, not a client-supplied owner claim.
- Task attachments: `<uid>/<tasks.id>/…` appended onto `tasks.attachment_urls`.
- Message attachments: participant SELECT, own insert/update/delete.
- Avatars: signed URLs minted server-side; raw storage path is not a usable `<img src>`.

> Speaker Notes: `lib/storage-upload.ts` `isOwnedScopedPath` is the shared path predicate. Armory document `minimum_tier` is inverted privilege (lower number = more privilege). Global vs departmental audience tags in Knowledge Vault replace “Tier N Clearance” pills so the UI does not advertise a lattice the reader cannot reach.

---

## Slide 26: Realtime and Presence

- Notifications: Postgres Changes on `notifications` filtered by `user_id` — **bandwidth optimisation**, not the security control. RLS `notifications_select_own` is the control.
- DM inbox stays live on every view via a `dm_messages` INSERT listener on the Sidebar channel.
- PresenceProvider wraps the app: online set + typing map on a Realtime presence channel.
- Command palette and Vault 3D coordinate via `CustomEvent`, not prop drilling.

> Speaker Notes: Client-supplied Realtime filters are editable in DevTools. Comments in `Sidebar.tsx` state that explicitly. Deep links: `dp:open-task` (board + TaskPanel), `dp:open-thread` (messages). Viewing a thread dispatches `dp:thread-read` to clear pending DM tray rows. `markNotificationRead` is idempotent (`read_at` only where null).

---

## Slide 27: Authentication Journeys

- Password sign-in at `/login` (`LoginPage` + `auth.actions`).
- Invite / recovery: fragment lands on `/login` after middleware bounce; client forwards to `/update-password`.
- `/update-password` must work **without** a server-visible session (hash never sent to the server).
- Sign-out: `supabase.auth.signOut()` then `window.location.href = '/login'` so middleware re-evaluates with no cookie.

> Speaker Notes: A client-only `setLoggedIn(false)` is not sufficient — that was the old mock gate. `app/page.tsx` redirects to `/login` if `getUser()` is null. Profile row missing is treated as a broken provision, not a generic login failure. Password update uses `supabase.auth.updateUser()`; without a session the API refuses, so an empty visit cannot reset someone else’s password.

---

## Slide 28: Security Doctrine (Auditor Close)

- **Fail closed:** unknown tier, missing profile, unreadable parent task, invalid uuid, unknown creation scope — all refuse.
- **Session-stamped actors:** audit and system logs never take `actorId` from the client.
- **UI is not the boundary:** every sensitive SELECT/INSERT has an RLS policy named in migrations.
- **Least display:** Tier 2/3 never see Flight Recorder or Vault affordances. Empty RLS results are not presented as “no activity.”
- **Immutability:** Flight Recorder cannot be updated or deleted by `authenticated`.

> Speaker Notes: `get_user_tier()` is STABLE SECURITY DEFINER with `search_path = public`. Policies that inlined `profiles.tier` on `profiles` itself would recurse; the helper exists to avoid that. Restrictive policy on executive task classification stacks with scoped SELECT (AND). Finance write and project insert are `get_user_tier() = 1`. Operator provision is `admin.actions.ts` + server-side tier check.

---

## Slide 29: 11th-Hour Integrations — Status

- **Humanist Depth:** tokens, rounded elevation, dual theme, nav motion, Flight Recorder paper/glass — in code.
- **Command Palette:** shipped, Cmd/Ctrl+K, tier-mirrored routes, task search.
- **Flight Recorder:** UI, Server Actions, task create/status/delete hooks, migrations staged (`system_logs`, `profiles_select_tier1`).
- Apply outstanding SQL with `npx supabase db push` after review — this document does not execute it.

> Speaker Notes: Two migrations may still be pending on a given environment: `20260831065153_add_flight_recorder.sql` and `20260831075113_profiles_select_tier1.sql`. Until Flight Recorder SQL is applied, `logSystemEvent` insert errors are swallowed by task actions. Name resolution for other operators works via `directory_profiles` even before `profiles_select_tier1`, because the fetch no longer hits own-row `profiles`.

---

## Slide 30: Empirical Caveats (Do Not Idealize)

- Status changes saved from the Task Panel (`updateTaskDetails`) do not write `UPDATED_TASK_STATUS` today — only `updateTaskStatus`.
- Subtask checklist mutations are not Flight Recorder events.
- `DashboardShell` comments still mention historical local-only edits; status/delete/create paths are now server-backed — treat comments as history, code as truth.
- Privilege GRANT SELECT on `system_logs` to `authenticated` relies on RLS; do not add a second permissive SELECT.
- 3D Workload Terrain is available to every tier on the Board; Activity Matrix is Vault/Tier 1 only.

> Speaker Notes: Knowledge Base files under `Knowledge Base/` are excluded from `tsconfig` (`exclude`). They are design/protocol references, not compiled app code. `forensics.audit_logs` is table-level DML forensics (INSERT/UPDATE/DELETE on business tables), separate from both `audit_logs` and `system_logs`. Do not present those three as one product.

---

## Slide 31: Module File Map (For Engineers)

- **Shell:** `app/page.tsx`, `components/DashboardShell.tsx`, `components/Sidebar.tsx`, `components/NavIcons.tsx`
- **Modules:** `MissionBoard.tsx`, `DepartmentOps.tsx`, `Armory.tsx`, `TimelineCalendar.tsx`, `MessagesView.tsx`, `FinancialLedger.tsx`, `ExecutiveVault.tsx`, `OperationsLog.tsx`, `CommandPalette.tsx`
- **RBAC helpers:** `lib/data.ts` (`tierAsString`, `isExecutive`, `selectVisibleTasks`), `lib/types.ts` (`ViewId`, `SystemLogEntry`)
- **Actions:** `app/actions/*.ts` — one domain per file
- **Policies:** `supabase/migrations/*.sql`

> Speaker Notes: When briefing auditors, walk L1 (Sidebar NAV_ITEMS) → L2 (`isViewPermitted`) → L3 (named policy on the table). For Flight Recorder, the three names are `system_logs_insert_authenticated`, `system_logs_select_tier1`, `system_logs_no_update` / `system_logs_no_delete`. For identity, `profiles_select_own` + `directory_profiles` + optional `profiles_select_tier1`.

---

## Slide 32: Closing — What to Remember

- Mission Control is a **session-authenticated, RLS-enforced, single-shell ERP** for a Ghana-based agency.
- **Humanist Depth** is the visual contract: paper & ink, dark glass, dual theme, quiet type.
- **Cmd+K** is a first-class command surface with the same gates as the sidebar.
- **Flight Recorder** is the executive immutable operations log — anyone may write, only Tier 1 may read.
- The database remains the source of truth. If the UI and RLS disagree, that is a defect, not a feature.

> Speaker Notes: Recommended demo path for executives: sign in as Tier 1 → Mission Board → Cmd+K to Flight Recorder → create/move/delete a task → confirm `CREATED_TASK` / `UPDATED_TASK_STATUS` / `DELETED_TASK` with actor names. Then sign in as Tier 2 and show the Recorder link is absent and `?view=recorder` lands on the Board. For auditors, open the two SQL files and the `recordFlightEvent` helper; do not rely on screenshots alone.
