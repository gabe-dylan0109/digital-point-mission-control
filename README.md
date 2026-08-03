# Digital Point ERP Command Center

An internal operations platform built for Digital Point, an IT/cybersecurity
consultancy, to run its own back office: task and project delivery, department
rosters and personnel access, and financial operations (invoicing, expenses,
project budgets). It is not itself an OSINT or penetration-testing tool — it's
the operations layer (tasking, delivery tracking, billing, access control)
that sits underneath consultancy work of that kind, built with the same
security-conscious posture the company's client work demands.

Phase 3 of development: the original client-only UI mockup is being replaced
piece by piece with a real Supabase (Postgres + Auth + RLS) backend. Some
modules are fully live; others are documented below as still running on
placeholder content. This README reflects the actual current state of each,
not the target state — see "Known Gaps" for what's not done yet.

## Tech Stack

- **Next.js 14** (App Router) — Server Components, Server Actions, middleware-based session handling
- **React 18**
- **Tailwind CSS 3** — Digital Point Industrial Concrete / Neo-Brutalist design language (sharp borders, material-honest surfaces), with a deliberate vibrant-gradient departure in the Financial Ledger specifically
- **Supabase** — `@supabase/supabase-js` + `@supabase/ssr` for Auth (cookie-based sessions, validated in both `middleware.ts` and Server Components via `getUser()`), Postgres, and Row Level Security
- **React Three Fiber** (`@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`) + **three.js** — the Mission Board's 3D Topology view, an interactive task-node constellation
- **lucide-react** — iconography

No test runner, ORM, or state-management library is present; data flows through Server Actions and plain React state.

## Security Architecture

**Tier model.** Every `profiles` row carries an integer `tier` (1, 2, or 3), the single source of truth for authorization decisions across the app:

- **Tier 1 — Executive.** Full visibility across departments and tasks; the only tier with Executive Vault access; can reassign tasks across departments.
- **Tier 2 — Department Head.** Scoped to their own department.
- **Tier 3 — Employee/Contributor.** Scoped to their own assigned work.

Client-side view filtering (`lib/data.ts`'s `selectVisibleTasks`, `selectAssignableUsers`, etc.) mirrors this model for UI purposes, but per this project's own doctrine it is never the enforcement boundary — Row Level Security on the underlying tables is.

**RLS enforcement.** `invoices`, `expenses`, and `project_budgets` are gated by a single `is_finance_authorized()` Postgres function, checked in each table's policy, restricting all access to Tier 1 and Tier 2. `public.tasks` visibility is intended to follow the same tier/department (and, where relevant, task-creator) model; hardening that table's exact policy set is ongoing and is called out explicitly in "Known Gaps" below rather than presented as finished.

**`SECURITY DEFINER` and why it's used.** Several of these policies need to check the calling user's own `tier` by reading their `profiles` row from inside another table's RLS check. Done naively, that read is itself subject to `profiles`'s own RLS — which can deadlock a policy against itself (can't verify tier without reading the row that proves it, can't read the row without already having been verified). Functions like `is_finance_authorized()` are declared `SECURITY DEFINER`, executing with the privileges of the function's owner rather than the calling user, which sidesteps that recursion. This is a targeted fix for a specific class of RLS self-reference, not a general-purpose security bypass — each such function is narrowly scoped to the one check it performs.

## Implemented Modules

**Identity Sync (Auth ↔ Profile alignment).** `app/page.tsx` validates the Supabase Auth session server-side, then resolves the authenticated user's `profiles` row. A valid session with no matching profile (e.g. after a schema change or incomplete provisioning) no longer forces a redirect to `/login` — that pattern previously collided with `middleware.ts`'s own rule (any valid session on `/login` is bounced back to `/`), producing an HTTP 307 redirect loop. Instead, this state now renders an in-place "Identity Sync Failure" screen with an explicit "Clear Session" action that signs the user out (invalidating the session) before redirecting, so the redirect middleware sees no session to conflict with.

**Global Mission Board & Department Ops.** Task creation, status updates, and department-scoped assignee lookups run through real Server Actions (`app/actions/task.actions.ts`: `createTask`, `updateTaskStatus`, `fetchTasks`, `fetchAssignableProfiles`) against `public.tasks` and `public.profiles`, with `revalidatePath('/')` on mutation and client-side re-sync of server-fetched props on the dashboard shell. Department Ops and the Executive Vault's own task views still layer additional client-side scoping on top of this for their respective audiences.

**Financial Ledger.** Fully live: `invoices`, `expenses`, and `project_budgets` are read and written through `app/actions/finance.actions.ts`, backed by RLS-gated tables, with currency rendered via `Intl.NumberFormat('en-GH', { currency: 'GHS' })`. All legacy mock financial arrays have been removed from this module; empty states render honestly when a table has no rows rather than falling back to placeholder figures.

**The Armory.** Functional today as a UI — Shared Assets and a Knowledge Vault sub-tab both render and navigate correctly — but its content (`ARMORY_ASSETS`, `SOP_DOCUMENTS`) is still locally curated placeholder data, not yet backed by a live table. Tier-based clearance filtering for Knowledge Vault documents is implemented and defaults to the least-privileged tier when the caller's identity isn't available, rather than leaking restricted content.

## Known Gaps

Documented here deliberately, rather than omitted, since this file is meant to reflect actual state:

- `public.tasks` RLS is not yet confirmed symmetric across SELECT/INSERT/UPDATE — this has been a live source of tasks appearing to save but not reappearing after a refresh, and is the current priority for hardening.
- The Executive Vault's Access Control, Client Deals, Compliance Records, and treasury ("War Chest") figures are still entirely mock data.
- The Executive Vault's own task board and Department Ops' sub-task delegation create tasks in local client state only (via `utils/taskUtils.ts`'s `mintTaskId`/`mintSubTaskId`), independent of the real `createTask` Server Action — these do not currently persist across a refresh.
- Company Directory, DM threads, and the notification feed correctly default to an empty state (no live backend behind them yet) rather than mock content.

## Engineering Constitution

Operating rules for anyone — human or AI agent — making changes in this repository:

- **The Strict Isolation Doctrine.** No autonomous backend wiring, schema changes, or Supabase migrations without explicit human authorization for that specific change. Verify a table/column/policy actually exists before writing code that assumes it does.
- **The Stop-Loss Clause.** If a required file, identifier, or piece of context is missing or ambiguous, stop and ask rather than guessing. Protect against confidently-stated but unverified claims.
- **The Execution Contract.** Every change must pass `npm run lint` and `npx tsc --noEmit` before being considered complete.

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Requires `.env.local` with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and (server-side only) `SUPABASE_SERVICE_ROLE_KEY`.

## Validation

```bash
npx tsc --noEmit
npm run lint
npx next build
```
