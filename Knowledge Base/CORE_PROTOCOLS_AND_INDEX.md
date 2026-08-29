# Digital Point — Core Protocols & Knowledge Base Index

**Consolidated Knowledge Base — Document 8 of 8**
Compiled 2026-08-07. **Read this document first.**

---

## PART I — MANDATORY OPERATING PROTOCOLS

These three protocols govern all engineering work on this system. They are
reproduced here in full because the Architect GPT must apply them to every
answer it gives, not merely be aware of them.

---

### PROTOCOL 1 — Forensic Variable Lifecycle

**Applies to:** any feature involving data creation, editing, or state
management.

Trace and verify all five points. A defect at any single point produces a
symptom that looks like a defect at another, which is why partial tracing
repeatedly failed on this codebase.

| # | Stage | Verify |
|---|---|---|
| 1 | **Form Capture** | UI inputs capture data with no silent omissions. |
| 2 | **The Hand-off** | Server utilities parse and forward request cookies so `auth.uid()` is hydrated. |
| 3 | **Database Persistence** | Mutations target columns that exist, with matching PostgreSQL types. |
| 4 | **The Read Path** | Fetches run under the authenticated context, pass RLS, and mapping utilities inject no static fallbacks. |
| 5 | **UI Presentation** | Downstream components handle the value gracefully without crashing. |

**Worked example — why all five matter.** A `due_date` that vanished on save
was traced to **five independent breaks** on one lifecycle: the type omitted
the field, the call site dropped it, the insert omitted the column, the row
interface omitted it, and the row-to-object mapper hardcoded `undefined`.
Fixing any one of them would have changed nothing observable. A second case:
`mapTaskRowToTask` set `projectId: undefined` because no such column exists,
so a UI filter comparing `t.projectId === activeProject` silently hid every
live task. **Point 4 is where fabricated fallbacks hide.**

---

### PROTOCOL 2 — Test-Driven Security ("Default-Deny")

**Objective:** gate every database deployment behind automated RLS validation.

1. **Mandatory RLS automation.** Every new or modified RLS policy MUST ship
   with an automated test (`pgTAP` or Supabase's native test framework).
2. **Authenticated context simulation.** Tests MUST NOT run as the `postgres`
   superuser — a superuser bypasses RLS and will pass a test suite against a
   table that is completely unreadable to real users. Explicitly simulate
   authenticated sessions by mocking JWT claims and injecting `auth.uid()`.
3. **The deployment gate.** If a simulated authenticated read for a valid user
   returns **0 rows**, the test **HARD FAILS**. No `db push` is permitted while
   the suite is failing.

> **Why this protocol exists — the PGRST116 incident.** `public.profiles` ran
> with RLS enabled and **no `SELECT` policy at all**. Deny-by-default made
> every row invisible; PostgREST truthfully returned 0 rows and `.single()`
> raised `PGRST116`. It survived undetected because every authorization helper
> in the codebase (`get_user_tier`, `is_finance_authorized`,
> `is_thread_participant`) is `SECURITY DEFINER` and bypasses RLS — so tier
> gating worked perfectly while **ten** direct read sites silently returned
> nothing. Rule 3 above is written precisely to catch this class of failure:
> a valid user reading their own row must never return 0 rows.

---

### PROTOCOL 3 — Real Schema & UUID Enforcement (Zero Mock IDs)

1. Never populate selection candidates from static mock arrays or mock IDs.
2. Every foreign-key field MUST resolve to a real database UUID obtained from
   a live query.
3. Verify each parameter against the actual PostgreSQL column type before use.

> **Why this protocol exists.** A ten-operator mock roster (`USERS`) used
> slug ids such as `'u-kwame'`. Those are structurally incapable of satisfying
> a `uuid` foreign key, so every delegation and every @mention carrying one
> failed at the database. The array has since been deleted outright, together
> with `getUserById()`, `selectAssignableUsers()`, `AVATAR_MAP`,
> `REVENUE_SHARES`, and `GLOBAL_WAR_CHEST`. **`public.profiles` is now the
> only roster.** Do not reintroduce a local roster for convenience.

**Corollary — never fabricate financial or statutory figures.** Invented tax
liabilities and profit-share percentages are the most dangerous mock data in
this product. Where the database has no value, render an em-dash and say the
allocation is unrecorded. `public.profiles` has **no** `profit_share` column;
rendering `0%` would read as a real allocation of zero.

---

### PROTOCOL 4 — Dependent Write-Path Audit

When refactoring a component surface, audit every child component, nested
modal, and sub-form connected to it. A parent migrated to live data while a
nested modal still writes mock ids produces a defect that only appears on
submit, far from the change.

---

## PART II — STANDING ARCHITECTURAL TRUTHS

Load-bearing facts that are expensive to rediscover. Verified against the live
database.

* **`profiles` columns:** `id`, `full_name`, `tier`, `department`,
  `created_at`, `avatar_url`, `emergency_contact`, `clearance`,
  `vault_access`. There is **no** `name`, `role`, `color`, `email`, or
  `profit_share` column. Referencing them yields `undefined` silently.
* **`tier` is an INTEGER** (1 / 2 / 3). Passing `'Tier 1 — Executive'` to it
  raises `ERROR 22P02` (invalid input syntax for integer).
* **`Department` is an EXHAUSTIVE closed union** — `software`, `design`,
  `data`, `comms`, `executive-ops`, `unassigned`. **There is no `Finance`
  department.**
* **RLS grants ROWS, not COLUMNS.** A "user can update own profile" policy
  would let anyone self-promote to Tier 1. Sensitive columns are protected by
  column-level `GRANT` plus a `SECURITY DEFINER` RPC with a double tier check.
* **Immutable Ledger Doctrine.** `audit_logs` and `dm_messages` are
  append-only. Never issue `UPDATE` or `DELETE` against them.
* **`'use server'` exports everything.** Every export in such a file becomes a
  network-callable Server Action. Never export a pure helper from one.
* **Task status is lowercase** (`backlog`, `in_progress`, `review`,
  `deployed`); priority is written **UPPERCASE** (`MEDIUM`). A Title-Case
  CHECK constraint on priority would reject every insert.

---

## PART III — KNOWLEDGE BASE INDEX

| # | File | Contents |
|---|---|---|
| 1 | `GOVERNANCE_AND_SOPS.md` | 5 master SOPs, verbatim |
| 2 | `DATABASE_SCHEMA_AND_POLICIES.sql` | Live schema: tables, functions, RLS policies |
| 3 | `TYPES_AND_INTERFACES.ts` | Complete `lib/types.ts` |
| 4 | `SERVER_ACTIONS_SIGNATURES.ts` | All Server Actions + Layer 1 security pattern |
| 5 | `VULNERABILITY_REGISTER_AND_DIRECTIVES.md` | 25 findings, STRIDE Rev1+Rev2, sprint, runbook |
| 6 | `ROUTING_AND_MIDDLEWARE.ts` | Auth hand-off, routing, CI gate |
| 7 | `DESIGN_SYSTEM_TOKENS.ts` | Humanist Depth tokens & doctrine |
| 8 | `CORE_PROTOCOLS_AND_INDEX.md` | This file — protocols and index |

### Source-fidelity statement

Every document in this Knowledge Base is a **verbatim, unabridged** copy of
its sources. No type, RLS policy, or Server Action signature was summarised or
truncated. Source files were opened read-only; none was altered, moved, or
deleted.


---

# APPENDIX A — Live Schema Truth Record

> **Source of truth:** `mission-control/docs/SCHEMA-TRUTH-20260804.md`
> Reproduced verbatim and unabridged.

---

# Schema Truth Pass — DP-DIR-002

Date: 2026-08-04. Read-only diagnostic. Zero writes made to the database or to
`app/`/`components/`/`lib/` during this pass.

## Evidence tiers used in this document

- **Tier A** — obtained directly from the live database or an authoritative
  API surface for it, with the exact command/response shown.
- **Tier B** — inferred indirectly (e.g., observed read behavior implying a
  security property, without seeing the property's definition directly).
- **UNAVAILABLE** — no read path existed in this environment to answer it
  at all. Reported as such rather than filled in with a plausible guess.

## 0. `supabase db pull` / `supabase db query` — blocked, not run as specified

The prescribed method could not execute. Verified by attempting it, not assumed:

```
$ npx supabase db pull
{"_tag":"Error","error":{"code":"LegacyProjectNotLinkedError","message":"Cannot find project ref. Have you run supabase link?"}}

$ npx supabase link --project-ref skamkklzatgrqjozgetu
{"_tag":"Error","error":{"code":"LegacyPlatformAuthRequiredError","message":"Access token not provided. Supply an access token by running `supabase login` or setting the SUPABASE_ACCESS_TOKEN environment variable."}}

$ npx supabase db query "SELECT 1;" --linked
{"_tag":"Error","error":{"code":"LegacyProjectNotLinkedError","message":"Cannot find project ref. Have you run supabase link?"}}
```

This project has never been linked via the CLI (`supabase/.temp` does not
exist), there is no `SUPABASE_ACCESS_TOKEN` in this environment, and no
`--db-url` (direct Postgres connection string) is available anywhere in
`.env.local` or the shell environment — only `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` (REST/API
credentials, not a Postgres connection string). None of the three CLI auth
paths (`link`, `--linked`, `--db-url`) are usable from here.

**Fallback used below:** the project's own PostgREST REST endpoint
(`${SUPABASE_URL}/rest/v1/...`), authenticated with the service-role key —
the same read-only technique used successfully in prior diagnostic passes
this session. This surface can answer E-1 authoritatively (Tier A, since
it's reading the live table directly) but cannot reach `pg_policies`,
`pg_class`, `information_schema`, or `pg_proc` at all — those aren't exposed
via PostgREST under any key. E-2, the `relrowsecurity` half of E-3, and the
live-database half of E-5 are UNAVAILABLE for that reason, not omitted by
choice.

## E-1 — Status Enum (Tier A)

Live query via REST (`GET /rest/v1/tasks?select=status`, service-role key,
bypasses RLS — full table, not a filtered view):

```json
Total rows: 3
Distinct status -> count: {
  "backlog": 3
}
```

**All 3 existing rows are `status = "backlog"`. Zero variation.** This is the
same finding as an earlier diagnostic pass in this session — no task has
ever been observed in `in_progress`, `review`, or `deployed` in the live
table.

## E-1 — Status Default (Tier A, via PostgREST OpenAPI introspection rather than `information_schema` directly)

`information_schema.columns` isn't reachable via REST, but the PostgREST
OpenAPI root document (`GET /rest/v1/`) reports the same fact about the
column:

```json
{
  "default": "backlog",
  "format": "text",
  "type": "string"
}
```
`status` is also in the table's `required` (NOT NULL) list.

**The column default is the lowercase `'backlog'` — matching the frontend's
own `TaskStatus` union directly**, not the uppercase `OPEN`/`IN_PROGRESS`/
`DONE` vocabulary that `lib/data.ts`'s `TASK_ROW_STATUS_MAP` and
`MissionBoard.tsx`'s `STATUS_TO_ROW_STATUS` assume on read and write. This
corroborates, again, the same status-vocabulary mismatch flagged before.

## E-2 — RLS Policies (`pg_policies`) — UNAVAILABLE

No read path in this environment reaches `pg_policies`. This requires either
a linked CLI session (blocked, see §0), a direct Postgres connection
(unavailable), or the Supabase Management API (requires
`SUPABASE_ACCESS_TOKEN`, unavailable). **The exact `qual`/`with_check`
expressions for any policy on any table cannot be produced by this pass.**
This is the single biggest gap in this document — closing it requires
either `supabase login` (interactive) or setting `SUPABASE_ACCESS_TOKEN`,
neither of which this agent can do unilaterally.

## E-3 — RLS Enabled Status (`pg_class.relrowsecurity`) — Tier B only (not Tier A)

Direct query unavailable, same reason as E-2. Substituted with an empirical
signal instead: anon-key vs. service-role-key reads against every table
currently in the schema.

| table | service-role read | anon read | inference |
|---|---|---|---|
| `tasks` | 1 row returned, HTTP 200 | `[]`, HTTP 200 | RLS almost certainly enabled and restrictive for `anon` |
| `profiles` | 1 row returned, HTTP 200 | `[]`, HTTP 200 | same |
| `invoices` | 1 row returned, HTTP 200 | `[]`, HTTP 200 | same |
| `expenses` | 1 row returned, HTTP 200 | `[]`, HTTP 200 | same |
| `project_budgets` | `[]`, HTTP 200 (table empty) | `[]`, HTTP 200 | inconclusive — empty either way, can't distinguish "no rows" from "RLS blocked" |
| `armory_documents` | **PGRST205 — table not found**, HTTP 404 | same | **table does not exist in the live database at all** |

An empty `[]` with HTTP 200 (not a 401/403) is consistent with RLS silently
filtering rows for a role, but it is not proof of `relrowsecurity = true` —
a table with zero matching rows for an unrelated reason would look
identical from this vantage point. This line item stays Tier B; do not
treat it as a substitute for actually reading `pg_class`.

**Separately important, and new information this pass surfaced:**
`public.armory_documents` — staged in
`supabase/migrations/20260803145338_armory_assets.sql` — **has not been
applied to the live database.** Anything built against it (the Knowledge
Vault live-wiring done earlier this session) will fail live until that
migration is actually run.

## E-5 — Digest Hunt — split result: repo-side Tier A, live-database side UNAVAILABLE

`pg_proc` (what's actually deployed) is unreachable, same reason as E-2/E-3.
What *is* directly checkable is this repository's own migration history:

```
$ grep -rn "digest(" supabase/migrations/
supabase\migrations\20260802014621_fix_pgcrypto_digest.sql:2,7,13,14,18,19
```

All six matches are explanatory SQL *comments* in that one file (written
during an earlier diagnostic pass), not an actual function or trigger body
calling `digest(...)`. **No migration file in this repository defines a
function, trigger, or column default that calls `digest()`.** Whether the
live database has such a function anyway (e.g., provisioned directly via
the Supabase dashboard, outside this repo's migration history — the same
situation `public.tasks` and `public.armory_documents` both turned out to
be in) cannot be determined without `pg_proc` access.

## Summary of what remains open

1. **E-2 fully, and the `pg_class` half of E-3** — need `SUPABASE_ACCESS_TOKEN`
   or a direct Postgres connection string to close. Not obtainable by this
   agent without one of those being provided.
2. **`armory_documents` does not exist live** — the migration is staged
   but unapplied.
3. **Status vocabulary mismatch is now confirmed twice** (default value and
   100% of live rows), independent of RLS — this is real data, not
   speculation, and doesn't require E-2 to already be actionable.


---

# APPENDIX B — Project README (State of the Union)

> **Source of truth:** `mission-control/README.md`
> Reproduced verbatim and unabridged.

---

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


---

# APPENDIX C — DP-MAN-T3-001 Tier 3 Operator User Manual

> **Source of truth:** `armory assets/DP-MAN-T3-001_Tier3_Operator_User_Manual.md`
> Reproduced verbatim and unabridged.

---

# Command Center — Operator User Manual

**Digital Point — Mission Control Panel · Tier 3 Contributors**

---

| Field | Value |
|---|---|
| **Document ID** | `DP-MAN-T3-001` |
| **Revision** | `1.0` |
| **Audience** | All Tier 3 contributors — engineers, designers, analysts |
| **Classification** | 🟢 **Internal — All Personnel.** Contains no restricted material. |
| **Owner** | Nadia — Head of Comms & PR |
| **Technical Reviewer** | Rodney — Head of Software |
| **Approver** | Duke Xorlali Hanyabui — Co-Founder & CTO |
| **Reading time** | About fifteen minutes |

---

## Welcome

You're reading this because you've been given access to the **Mission Control
Panel** — Digital Point's internal operations platform. It's where the firm's
work lives: what needs doing, who's doing it, where it stands, and the
procedures we follow to do it properly.

This manual gets you from your first sign-in to genuinely useful, in about
fifteen minutes. It assumes no prior knowledge of the system. It doesn't assume
you're a beginner at your actual job.

**A note on tone.** Some of what follows is written firmly, particularly around
security. That's not because we expect anything to go wrong. It's because
Digital Point's entire business rests on clients believing we handle their
systems carefully, and the most convincing evidence of that is how we handle our
own. You're now part of that evidence.

**If something in this manual doesn't match what you see on screen, the app is
right and the manual is wrong.** Tell Rodney. We'll fix the manual.

---

## Contents

- [1. What the Command Center Is](#1--what-the-command-center-is)
- [2. Signing In](#2--signing-in)
- [3. Your Desk and the Mission Board](#3--your-desk-and-the-mission-board)
- [4. The Armory](#4--the-armory)
- [5. When Something Looks Wrong](#5--when-something-looks-wrong)
- [6. Your Responsibilities](#6--your-responsibilities)
- [Quick Reference](#quick-reference)
- [Glossary](#glossary)

---

# 1 · What the Command Center Is

## 1.1 The Short Version

The Command Center replaces the scattered spreadsheets, chat threads, and
personal to-do lists we used to run the firm on. One place, one record, one
version of the truth.

For you, day to day, it does three things:

| | |
|---|---|
| **Shows you your work** | Every task assigned to you, what it involves, and where it stands |
| **Lets you move it forward** | Update status, add detail, mark things done |
| **Tells you how we do things** | The Armory — our library of standard procedures and shared assets |

## 1.2 Why It's Built the Way It Is

Digital Point works with corporate clients and government institutions on
security-sensitive systems. That shapes how this platform is built in one
specific way that you'll notice:

> **The system decides what you can see, and it decides at the database — not in
> the screen you're looking at.**

Most software hides things by not showing them. Ours goes further: information
outside your clearance isn't hidden from your screen, it's **never sent to your
computer in the first place.** There is nothing to stumble across.

That design has a practical consequence worth understanding early. **You will
sometimes see less than a colleague sitting next to you, and that is the system
working correctly, not a bug.** If you need something you can't see, the answer
isn't a workaround — it's a two-minute conversation with your department head.

## 1.3 Where You Sit

Digital Point runs three clearance levels. You're **Tier 3**.

| Tier | Who | What they see |
|---|---|---|
| **Tier 1** | Dylan, Duke | Everything |
| **Tier 2** | Rodney, Nadia, Kenneth, Kelvin | Their department, plus firm-wide delivery and finance |
| **Tier 3** | **You** | Your assigned work, and the shared resources everyone uses |

**Tier 3 is not a probationary status and it isn't a comment on your seniority.**
It's the clearance that matches the work. A principal engineer contributing to
delivery sits at Tier 3, and so does a first-week analyst. Access follows the
job, not the person.

## 1.4 What's Live Today

Phase 3 is complete and Phase 4 is underway. We'd rather tell you plainly what
works than let you discover the gaps yourself.

| Feature | Status |
|---|---|
| Sign-in and identity | ✅ Fully live |
| Mission Board — viewing and creating tasks | ✅ Fully live |
| Task status updates | ✅ Live *(see §5.2 for a known issue)* |
| The Armory | ⚠️ Browsable — content still being loaded |
| Direct messages | ⚠️ Interface only, no backend yet — it will show empty |
| Notifications | ⚠️ Same — empty is correct, not broken |
| File uploads | ⛔ Phase 4 |
| Live multi-user updates | ⛔ Phase 4 — refresh to see others' changes |

> **An empty screen in this platform means "there is nothing here," never "this
> failed to load."** We deliberately don't fill blank spaces with sample data.
> If a list is empty, that's the honest answer.

---

# 2 · Signing In

## 2.1 First Sign-In

You'll receive an invitation by email from Rodney or your department head.
Accounts are created for you — **there's no public sign-up page, and that's
deliberate.**

1. Open the invitation and set your password.
2. **Set up two-factor authentication when prompted.** Use an authenticator app rather than SMS.
3. Sign in at the Command Center URL your department head gave you.
4. You'll land on your dashboard, scoped to your clearance and department.

**On passwords:** use a password manager and a long, unique password. Don't
reuse one from anywhere else. If you don't have a password manager, ask Rodney —
the firm will provide one.

## 2.2 How Identity Sync Works

Two separate things have to line up before the Command Center will let you in:

```
   ┌──────────────────────┐        ┌──────────────────────┐
   │   YOUR CREDENTIAL    │        │  YOUR PERSONNEL      │
   │                      │  ───▶  │  RECORD              │
   │  Email, password,    │        │                      │
   │  two-factor code     │        │  Your name, clearance│
   │                      │        │  tier, department    │
   │  "Are you who you    │        │  "What are you       │
   │   say you are?"      │        │   entitled to see?"  │
   └──────────────────────┘        └──────────────────────┘
              │                               │
              └───────────────┬───────────────┘
                              ▼
                    ┌──────────────────┐
                    │  IDENTITY SYNC   │
                    │  Both matched →  │
                    │  you're in       │
                    └──────────────────┘
```

Proving who you are and establishing what you may see are **two separate
checks**, and both run again on every page you load. That's why your clearance
takes effect immediately when it changes — you don't need to sign out and back
in for a new department assignment to apply.

## 2.3 If Your Session Drops

Sessions expire. It's a security feature, not a fault. You'll be returned to the
sign-in page — sign in again and carry on. Nothing you'd saved is lost.

**Sign in again if:**
- You've been idle a while
- You're on a new device or browser
- You've cleared cookies
- You changed your password anywhere

**Tell Rodney immediately if:**
- You're signed out repeatedly over a short period
- You're signed out mid-task, more than once
- You receive a sign-in notification you don't recognise

That last one matters. **A sign-in you didn't perform is the single most
important thing you can report**, and reporting it costs nothing even if it
turns out to be your own phone. Nobody will mind.

## 2.4 The "Identity Sync Failure" Screen

Occasionally you may see a dark screen reading **Identity Sync Failure**.

**What it means:** your credential is valid — you really are signed in — but the
system can't find your personnel record. Usually this follows a database
maintenance window or an account that was only half set up.

**What to do:**

1. Press **Clear Session**. This signs you out properly and returns you to the sign-in page.
2. Sign in again.
3. If you see the same screen a second time, **stop and message Rodney.** Don't keep retrying — your account needs a fix that you can't apply from your side.

**What not to do:** don't clear your browser data, don't try a different browser,
and don't create a second account. None of those help, and the last one creates
work for someone.

> **This screen is the system being careful, not broken.** Rather than guess at
> your clearance when it can't confirm it, the platform stops and says so. Given
> what a wrong guess would mean, we think that's the right behaviour — and you
> should expect the same standard from anything we build for a client.

---

# 3 · Your Desk and the Mission Board

## 3.1 Your Desk

**My Desk** is your default view: the tasks assigned to you, and nothing else.
It's the screen to start the day on and the screen to end it on.

## 3.2 Reading a Task

Every task carries a permanent identifier — `DP-047`, `DP-112`. **Use it.** It's
how the whole firm refers to work: in stand-ups, in commit messages, in
messages to your department head. *"DP-047 is blocked on the client"* is
unambiguous. *"That auth thing"* isn't.

The ID is displayed in a monospaced typeface throughout the platform. That's a
deliberate signal you'll see everywhere: **monospaced type means the value came
from the system and is exact.** Regular type means a human wrote it. Once you
notice the convention you'll read the interface much faster.

Click any ID to copy it. IDs are never reused — `DP-047` means the same task
forever, including after it's closed.

A task card shows:

| Field | Meaning |
|---|---|
| **ID** | Permanent reference |
| **Title** | What it is |
| **Status** | Where it stands (§3.3) |
| **Priority** | Low, Medium, High, Critical |
| **Department** | Which team owns it |
| **Assignee** | Who's doing it |

Click the card to open the **detail drawer** on the right. Descriptions support
Markdown, with a formatting toolbar — and you can always toggle to the raw
source. Design references from Figma embed directly in the drawer, so you can
see the design beside the task rather than in another tab.

## 3.3 Statuses and How to Change Them

Four statuses, one flow:

```
   BACKLOG  ────▶  IN PROGRESS  ────▶  REVIEW  ────▶  DEPLOYED
   not started      being worked      awaiting        done and
                                      a check         shipped
```

**Two ways to change one:**

- **Drag** the card between columns on the board.
- **Open the task** and change the status in the detail drawer.

Both do exactly the same thing. **Use whichever you prefer — and if you use a
keyboard rather than a mouse, the drawer is fully keyboard-operable.** Drag isn't
the only route to anything, by design.

**Move the card when the work moves.** A board that reflects reality is worth
having; one that's updated in a rush before a stand-up isn't. If something's
stuck, move it to Review or leave a comment saying so. **Nobody has ever been
criticised at this firm for flagging a blocker early.**

## 3.4 The Topology View

The Mission Board has a second view: **Topology**, a three-dimensional map of
the work as a constellation of connected nodes.

**What you're looking at:** each node is a task. Connections between nodes show
relationships — parent tasks to sub-tasks, dependencies. Colour indicates status,
using the same four signal colours as the rest of the platform, and every node is
labelled, so you never have to rely on colour alone to read it.

**Why it exists:** the standard board answers *"what am I doing next?"* The
topology view answers *"how does this all hang together?"* — where the clusters
are, what's isolated, what's blocking a lot of other things. It's most useful
when you're planning or trying to understand an unfamiliar area.

**How to use it:** drag to rotate, scroll to zoom, click a node to open its
detail drawer. If the on-screen controls differ from that, trust the screen and
tell us.

**Two honest caveats:**

- **The standard board is authoritative.** Topology is a way of looking at the same data. If they ever disagree, believe the board and report it.
- **If you have any sensitivity to motion**, turn on "reduce motion" in your operating system's accessibility settings. The platform respects it and the view will stop moving on its own. You should never be moved by a screen you didn't ask to move. The standard board is always available and loses you nothing.

## 3.5 What You Can and Can't See

You'll see:

- ✅ Tasks assigned to you
- ✅ Tasks in your department, depending on how your department head has scoped things
- ✅ The Armory
- ✅ Your own profile

You won't see:

- ❌ Other departments' internal work
- ❌ Financial records — invoices, expenses, budgets
- ❌ The Executive Vault

**On the Executive Vault:** it holds board-level material — client commercial
terms, treasury position, compliance records. It isn't hidden from you in the
sense of being tucked away; **the system doesn't send it to your computer at
all.** You won't find it in a menu because, for your account, it doesn't exist.

That's the same architecture we build for clients handling regulated data, and
we hold ourselves to it because it would be strange not to.

**If you need something you can't see, ask your department head.** Access is
granted, not worked around. Nobody will think less of you for asking — and if it
turns out you should have had it all along, that's a scoping fix we want to know
about.

---

# 4 · The Armory

## 4.1 What It Is

The Armory is the firm's knowledge vault: how we do things, and the assets we
share. Two sections.

**Knowledge Vault** — standard operating procedures. Deployment runbooks, design
guidelines, data-handling protocols, communication standards. When you're unsure
how Digital Point does something, look here before asking. When you've worked it
out, tell your department head so we can write it down.

**Shared Assets** — logos, templates, brand files, reusable components.

## 4.2 Using It

Open **Armory** from the sidebar and search or browse by department. Documents
open in the reading view; assets can be previewed and downloaded.

**Search works on content, not just titles.** You don't need to know a document's
name — describe what you're trying to do.

## 4.3 Clearance in the Armory

Some documents are Tier 1 or Tier 2 only. They won't appear in your search
results, and that's correct rather than a search failure. **The clearance check
runs before the search, not after** — so restricted material isn't filtered out
of your results; it was never in scope.

You'll never be shown a document you can't open, and you'll never see a
frustrating "access denied" wall. Things either exist for you or they don't.

## 4.4 Current State

**The Armory's content is still being loaded.** The interface works; the library
is being filled through Phase 4, starting with the firm's foundational
procedures. If you search for something and find nothing, it very likely isn't
there yet.

**Tell your department head what you looked for and didn't find.** That list is
genuinely the best guide we have to what to write next.

---

# 5 · When Something Looks Wrong

## 5.1 How to Report

Message Rodney, or your department head, with:

1. **The task ID** if there is one — `DP-047`
2. **What you were doing** — "dragged it from In Progress to Review"
3. **What you expected**
4. **What happened instead**
5. **A screenshot** if you can

That's it. **We would much rather have five reports of the same thing than none,
and you will never be told you should have worked it out yourself.** A platform
this young stays reliable because people mention things.

## 5.2 A Known Issue — Please Report Sightings

**Occasionally a newly created task doesn't reappear after a page refresh.**

We know about this. The cause has been identified and a fix is scheduled for
Phase 4.

**If it happens:**

1. Refresh once. It often comes straight back.
2. If it doesn't, **don't create the task again** — you'll end up with duplicates.
3. Send Rodney the title and roughly when you created it. The record still exists in the database and can be recovered.

**Please do report it even though we know about it.** Knowing which tasks were
affected is what lets us recover them.

## 5.3 Report Immediately

Some things go straight to Rodney or your department head, without waiting:

- A sign-in you didn't perform
- Being signed out repeatedly
- **Seeing data you don't think you should have access to** — financial records, another department's work, anything from the Executive Vault
- An email asking for your Command Center password *(nobody at Digital Point will ever ask for it)*
- A lost or stolen laptop or phone with your account signed in

> **On the third item especially.** If you ever see something that looks above
> your clearance, tell us straight away. **You will not be in trouble.** You'll
> have found something genuinely important, and you'll have our thanks — we would
> vastly rather hear it from you than from a client.

---

# 6 · Your Responsibilities

Short, and none of it onerous.

## 6.1 Please Do

- ✅ **Use two-factor authentication.** Non-negotiable, and it takes thirty seconds.
- ✅ **Use a unique password**, kept in a password manager.
- ✅ **Lock your screen** when you step away.
- ✅ **Keep the board honest.** Move cards when work moves.
- ✅ **Ask when you're unsure.** Every time.
- ✅ **Report anything odd**, however small it seems.

## 6.2 Please Don't

- ❌ **Share your account.** If someone needs access, they get their own — it's a five-minute request. Shared accounts make it impossible to tell who did what, which matters more than the inconvenience it saves.
- ❌ **Put client credentials in the Command Center.** Not in a task, not in a description, not in a comment. Client secrets have their own handling process — ask your department head.
- ❌ **Paste client data into external AI tools**, including this class of assistant, without written authorisation naming the specific service. This is a contractual obligation, not a preference.
- ❌ **Screenshot Command Center content into external channels.** Personal WhatsApp, personal email, public repositories.
- ❌ **Try to reach data outside your clearance.** If you're curious about how the access control works, ask Rodney — genuinely, he'd enjoy the conversation. Probing it quietly looks identical to an attack in our monitoring, and that's an uncomfortable conversation neither of us wants.

## 6.3 Why We Ask

Digital Point holds client systems, architecture documents, and security
findings. That makes us a more attractive target than most of our clients
individually — one successful attack on us is a route into every engagement we
hold.

**None of that is your burden to carry.** It's the reason the rules above exist,
and the reason they're short: they're the small number of things that actually
matter, rather than a long list nobody reads.

Use two-factor. Don't share your account. Ask when you're unsure. That's most of
it.

---

# Quick Reference

```
╔══════════════════════════════════════════════════════════════════════╗
║  DIGITAL POINT COMMAND CENTER — TIER 3 QUICK REFERENCE               ║
╠══════════════════════════════════════════════════════════════════════╣
║  GETTING IN                                                          ║
║   Signed out?  ............  Sign in again. Normal. Nothing lost.    ║
║   "Identity Sync Failure"..  Press Clear Session → sign in.          ║
║                              Twice in a row → message Rodney.        ║
║                                                                      ║
║  DAILY USE                                                           ║
║   Your work  ..............  My Desk                                 ║
║   Move a task  ............  Drag the card, or use the detail drawer ║
║   Refer to a task  ........  Always by ID — DP-047                   ║
║   Find a procedure  .......  Armory → search by what you're doing    ║
║   See someone's change  ...  Refresh (live updates land in Phase 4)  ║
║                                                                      ║
║  READING THE INTERFACE                                               ║
║   Monospaced type  ........  A system value. Exact. Copyable.        ║
║   Regular type  ...........  Written by a person.                    ║
║   An empty list  ..........  There is nothing there. Not an error.   ║
║                                                                      ║
║  TELL SOMEONE NOW                                                    ║
║   ▸ A sign-in you didn't perform                                     ║
║   ▸ Repeated unexpected sign-outs                                    ║
║   ▸ Data above your clearance  (you will NOT be in trouble)          ║
║   ▸ Anyone asking for your password  (we never will)                 ║
║   ▸ Lost or stolen device                                            ║
║                                                                      ║
║  WHO TO ASK                                                          ║
║   Something broken  .......  Rodney (Software)                       ║
║   Access you need  ........  Your department head                    ║
║   How we do something  ....  Armory first, then your dept head       ║
║   Anything security  ......  Rodney or Duke. Always. No filter.      ║
╚══════════════════════════════════════════════════════════════════════╝
```

---

# Glossary

| Term | Meaning |
|---|---|
| **Clearance / Tier** | The level that determines what the system shows you. You're Tier 3. |
| **Command Center** | This platform. Also "Mission Control Panel." |
| **Detail drawer** | The panel that slides in from the right when you open a task. |
| **Identity Sync** | The two-part check — who you are, and what you may see — that runs on every page load. |
| **Mission Board** | The firm-wide task board. |
| **My Desk** | Your personal view — your assigned work only. |
| **Task ID** | The permanent reference for a task, e.g. `DP-047`. Never reused. |
| **The Armory** | The knowledge vault: procedures and shared assets. |
| **Topology view** | The 3D map of tasks and their relationships. |

---

## Document Control

| Rev | Date | Author | Change |
|---|---|---|---|
| 1.0 | 2026-08-03 | Comms & PR, with Software | Initial issue for Phase 3 Tier 3 onboarding. |

**Questions about this manual:** Nadia (Comms & PR).
**Questions about the platform:** Rodney (Software).
**Anything security-related:** Rodney or Duke, always, without hesitation.

---

*Digital Point — Ask when you're unsure. Every time. That's the whole rule.*
