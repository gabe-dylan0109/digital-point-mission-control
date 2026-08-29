# Software Engineering & Architecture Standards

**Digital Point — Mission Control Panel / ERP Command Center**

---

| Field | Value |
|---|---|
| **Document ID** | `DP-SOP-ENG-001` |
| **Revision** | `2.0` |
| **Department** | Software Engineering |
| **Classification** | Internal — Tier 2 and above (read); Tier 1 (amend) |
| **Owner** | Rodney — Head of Software |
| **Approver** | Duke Xorlali Hanyabui — Co-Founder & Executive Director || Gabriel Dylan Owusu Afriyie — Co-Founder & Executive Director |
| **Applies To** | All Digital Point Engineering Repositories (Next.js, Python, Go, Mobile) |
| **Supersedes** | `README.md § Engineering Constitution` (prose form) & `DP-SOP-ENG-001 v1.0` |
| **Review Cadence** | Every 90 days, or immediately following any Severity-1 deployment incident |

> **Precedence.** This document is the parent governance artifact for all Digital Point engineering SOPs. Where any other runbook, ticket, sprint directive, or AI agent instruction conflicts with **Part I** below, **this document wins.** There is no exception clause. Conflicts are escalated, not resolved locally.

---

## Table of Contents

- [Part I — The Three Protocols (Mandatory)](#part-i--the-three-protocols-mandatory)
- [Part II — Environment Topology](#part-ii--environment-topology)
- [Part III — Environment Variable Security](#part-iii--environment-variable-security)
- [Part IV — The CI/CD Pipeline](#part-iv--the-cicd-pipeline)
- [Part V — Migration Discipline & Destructive Migration Quarantine](#part-v--migration-discipline--destructive-migration-quarantine)
- [Part VI — RBAC & RLS Pre-Deployment Verification](#part-vi--rbac--rls-pre-deployment-verification)
- [Part VII — Deployment Execution](#part-vii--deployment-execution)
- [Part VIII — Post-Deployment Verification](#part-viii--post-deployment-verification)
- [Part IX — Rollback Procedure](#part-ix--rollback-procedure)
- [Part X — Escalation](#part-x--escalation)
- [Part XI — Architecture & Tech Stack Governance](#part-xi--architecture--tech-stack-governance)
- [Part XII — Code Quality & Peer Review](#part-xii--code-quality--peer-review)
- [Part XIII — Agile Delivery & The Sprint Lifecycle](#part-xiii--agile-delivery--the-sprint-lifecycle)
- [Part XIV — Developer Onboarding](#part-xiv--developer-onboarding)
- [Appendices](#appendix-a--command-reference-card)

---

# Part I — The Three Protocols (Mandatory)

These three protocols are binding on **every** contributor to this repository — human engineer, contractor, or AI coding agent. They exist because the failure modes they prevent have already occurred in this codebase. They are not aspirational.

---

## Protocol 1 — The Strict Isolation Doctrine

> **No autonomous backend wiring. No schema guessing. No wholesale file rewrites. Verify that a table, column, or policy exists before writing code that assumes it does.**

### 1.1 Scope of the Prohibition

An AI agent, or any engineer operating under agent-assisted workflow, is **FORBIDDEN** from performing the following actions without a named human authorizer and a specific, written scope:

| # | Forbidden Action | Rationale |
|---|---|---|
| **F-1** | Creating, editing, or applying any file under `supabase/migrations/` | Schema changes are irreversible in production. |
| **F-2** | Executing `supabase db push`, `supabase db reset`, or any raw DDL against a live project | See Part V. |
| **F-3** | Authoring, altering, or dropping an RLS policy | RLS is the sole enforcement boundary in this system. |
| **F-4** | Writing code that references a table, column, RPC, or storage bucket that has not been introspected and confirmed to exist | Direct cause of the `column priority does not exist` and `function digest(text, unknown) does not exist` production failures. |
| **F-5** | Rewriting a component file in full when a targeted edit would suffice | Full-file regeneration silently deletes unrelated working logic. |
| **F-6** | Adding, upgrading, or removing a `package.json` dependency | Supply chain and bundle-size surface. |
| **F-7** | Modifying `middleware.ts`, `app/page.tsx`'s session gate, or any tier predicate | These are the authorization perimeter. |
| **F-8** | Committing or printing any value of `SUPABASE_SERVICE_ROLE_KEY` | Full RLS bypass. See Part III. |

### 1.2 The Verification Requirement

Before a single line of code references a database object, its existence must be **proven**, not assumed. Acceptable proof, in descending order of authority:

```bash
# TIER A — Live introspection (authoritative)
supabase db pull                      # materialize live schema into migrations/
psql "$SUPABASE_DB_URL" -c "\d+ public.tasks"

# TIER B — Catalog query (authoritative for policies & functions)
SELECT tablename, policyname, cmd, qual
FROM   pg_policies
WHERE  schemaname = 'public'
ORDER  BY tablename, cmd;

SELECT pg_get_functiondef(oid)
FROM   pg_proc
WHERE  proname = 'is_finance_authorized';

# TIER C — Supabase Studio Table Editor (acceptable, screenshot the evidence)
```

A checked-in migration file is **NOT** proof. This repository's own history demonstrates why: `public.tasks` has no `CREATE TABLE` migration anywhere in the repo — it was provisioned directly through the dashboard. The migration directory is an incomplete record of reality.

### 1.3 The Three-Stage Agent Chain

All non-trivial agent work runs through this chain. Skipping a stage is a protocol violation.

```
┌──────────────────────┐   ┌──────────────────────┐   ┌──────────────────────┐
│  STAGE 1             │   │  STAGE 2             │   │  STAGE 3             │
│  HARDENED DIRECTIVE  │──▶│  ARCHITECT REVIEW    │──▶│  IDE AGENT EXECUTION │
│                      │   │                      │   │                      │
│  Human-authored.     │   │  Reasoning model     │   │  Executes ONLY the   │
│  Explicit scope,     │   │  interrogates the    │   │  ratified plan.      │
│  explicit OUT-of-    │   │  directive, surfaces │   │  Zero interpretive   │
│  scope list,         │   │  unstated            │   │  assumptions, emits  │
│  preconditions,      │   │  a ratified plan.    │   │  latitude. No        │
│  acceptance criteria │   │                      │   │  improvisation.      │
└──────────────────────┘   └──────────────────────┘   └──────────────────────┘
```

The mandatory directive template is in **[Appendix C](#appendix-c--hardened-agent-directive-template)**.

### 1.4 Enforcement

Any pull request touching a path in the table below requires the **explicit written approval of the CTO** recorded in the PR body. CI blocks the merge otherwise.

```
supabase/migrations/**
middleware.ts
app/page.tsx
app/actions/**
lib/types.ts
package.json
```

---

## Protocol 2 — The Stop-Loss Clause

> **"If the system or agent is confused, do not guess. Stop and request human intervention."**

### 2.1 Statement

Confident fabrication is the single highest-cost failure mode in an agent-assisted codebase. A refusal to proceed costs minutes. A hallucinated column name, a phantom interface field, or an invented policy costs a production incident and a forensic session to unwind. **The trade is always worth it.**

### 2.2 Mandatory Stop Conditions

Execution **HALTS** and escalates when any of the following is true:

*   A required file, identifier, environment variable, or credential is missing.
*   Two sources of truth disagree and neither can be authoritatively broken.
*   A schema object cannot be verified by Tier A or Tier B proof (§1.2).
*   An error message references an object that appears nowhere in the repository.
*   The requested change would require an assumption not stated in the directive.
*   A test, lint rule, or type check fails for a reason not understood.
*   The directive's literal instruction appears to contradict observed system behavior.

### 2.3 The Stop-Loss Report Format

A halt is not a failure. It is a **deliverable**. It is filed in this exact format — as a `DP-BUG-xx` entry on the Mission Board, or inline in the agent session:

```markdown
## STOP-LOSS INVOKED — [TIMESTAMP]

**DIRECTIVE:**    <what I was asked to do, verbatim>
**HALT POINT:**   <the exact step where certainty ended>
**BLOCKER:**      <the specific unknown — name the object, file, or contradiction>

**WHAT IS VERIFIED:**
- <fact> — proven by <Tier A / B / C evidence>

**WHAT IS NOT VERIFIED:**
- <assumption that would be required to proceed>

**CANDIDATE RESOLUTIONS:**
1. <option> — consequence if wrong: <blast radius>
2. <option> — consequence if wrong: <blast radius>

**DECISION REQUIRED FROM:** <named human>
**RECOMMENDED:** <option N, with reasoning — a recommendation, never an action>
```

### 2.4 Worked Precedent — The Status Enum Standoff

This repository currently contains an unresolved, live Stop-Loss condition. It is reproduced here as the canonical worked example.

**The contradiction:**

| Source | Claimed `status` vocabulary |
|---|---|
| `20260801234452_tasks_priority_patch.sql` | `OPEN` / `IN_PROGRESS` / `REVIEW` / `DONE` / `CLOSED` |
| `99999999999999_master_schema_reset.sql` | `backlog` / `in_progress` / `review` / `deployed` |
| `lib/types.ts` (`TaskStatus` union) | `backlog` / `in_progress` / `review` / `deployed` |
| `lib/data.ts` (`TASK_ROW_STATUS_MAP`) | Translates uppercase → lowercase |
| `MissionBoard.tsx` (`STATUS_TO_ROW_STATUS`) | Translates lowercase → uppercase |

**The correct behavior:** do **not** pick one and ship it. Both migration files assert their vocabulary is verified; both cannot be right. The translation layer between them is the prime suspect for the `README.md`-documented symptom — *"tasks appearing to save but not reappearing after a refresh."* A guess here either silently corrupts existing rows or rejects every write.

**The resolution path:** a single Tier A introspection settles it permanently.

```sql
SELECT conname, pg_get_constraintdef(oid)
FROM   pg_constraint
WHERE  conrelid = 'public.tasks'::regclass;

SELECT DISTINCT status FROM public.tasks;   -- what is ACTUALLY stored
```

Until that query is run and its output pasted into the resolving ticket, `public.tasks.status` is **frozen**. No migration touches it. This is logged as `DP-BUG-STATUS-ENUM` and blocks go-live.

---

## Protocol 3 — The Execution Contract

> **No branch is pushed, and no deployment is initiated, until the full validation gate passes clean. Warnings are failures. "It builds on my machine" is not a state.**

### 3.1 The Gate

This repository has **no test runner** (`package.json` confirms: no Jest, no Vitest, no Playwright). The type checker and linter are therefore not a convenience layer — they are the **entire** automated safety net. They are treated with the seriousness that implies.

```bash
# ── THE EXECUTION CONTRACT ────────────────────────────────────────────────
# Run in order. Every stage must exit 0. No exceptions, no --force, no skips.

npm ci                    # 1. Deterministic install from package-lock.json.
                          #    NEVER `npm install` in CI — it mutates the lockfile.

npx tsc --noEmit          # 2. Full type check. Zero errors.
                          #    Catches phantom-column classes of bug at compile time.

npm run lint              # 3. eslint-config-next. Zero errors, zero warnings.

npx next build            # 4. Production build. Must complete without
                          #    "Failed to compile" or dynamic-server-usage bailouts.
```

> ⚠️ **Naming correction, ratified.** The command is `npx next build`, not `npx build`. `npx build` resolves to an unrelated public npm package and will either fail or execute third-party code. Any directive, ticket, or agent instruction containing `npx build` is **defective** and must be corrected at source before execution.

### 3.2 Pre-Push Hook (Mandatory Installation)

Manual discipline decays. The gate is automated locally.

```bash
# .husky/pre-push  —  or  .git/hooks/pre-push (chmod +x)
#!/usr/bin/env sh

echo "▓▓ DP EXECUTION CONTRACT — validating before push ▓▓"

npx tsc --noEmit || {
  echo "✗ TYPE CHECK FAILED — push blocked. Fix types. Do not --no-verify."
  exit 1
}

npm run lint || {
  echo "✗ LINT FAILED — push blocked."
  exit 1
}

npx next build || {
  echo "✗ PRODUCTION BUILD FAILED — push blocked."
  exit 1
}

echo "✓ EXECUTION CONTRACT SATISFIED — push authorized."
```

**`git push --no-verify` is a disciplinary matter, not a shortcut.** The hook exists because a broken `main` blocks the entire engineering pod.

### 3.3 The Definition of Done

A task moves to `review` **only** when all six are true:

*   `npx tsc --noEmit` — clean
*   `npm run lint` — clean, zero warnings
*   `npx next build` — succeeds
*   Every referenced DB object verified per §1.2 (evidence pasted in PR)
*   No new `NEXT_PUBLIC_*` variable introduced without CTO sign-off
*   RBAC verification matrix (Part VI) re-run if any view, route, or query changed

---

# Part II — Environment Topology

| Environment | Branch | Host | Data | Who Deploys |
|---|---|---|---|---|
| **Local** | any | Native/Docker (`:3000` / `:8000`) | Synthetic only | Any engineer |
| **Preview** | `feat/*`, `fix/*` | Vercel Preview / Staging Clusters | Synthetic only | Automatic on PR |
| **Staging** | `staging` | Vercel Preview (protected) | Anonymized clone | Rodney |
| **Production** | `main` | Vercel Production / Live Cluster | **LIVE** | Rodney + Duke (dual auth) |

### 2.1 Branch Protection — `main`

*   Direct pushes: **blocked**. No exceptions, including Tier 1.
*   Required approvals: **1** (Tier 2+); **2** including CTO if the PR touches any path in §1.4.
*   Required status checks: `typecheck`, `lint`, `build`.
*   Force push: **disabled**.
*   Linear history: **enforced**. Squash merge only.

### 2.2 The Cardinal Rule

> **A Preview deployment must NEVER hold credentials for `dp-mc-prod`.**

Vercel Preview URLs are unauthenticated by default and are routinely pasted into Slack, tickets, and client threads. A Preview build carrying a production anon key exposes the production database to anyone who receives the link. Environment scoping is set **per-environment**, never "All Environments," for any sensitive variable.

---

# Part III — Environment Variable Security

### 3.1 The Variable Matrix

| Variable | Scope | Bundled to Browser? | RLS Bypass? | Blast Radius if Leaked |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client + Server | ✅ **YES** | No | Low — public by design |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client + Server | ✅ **YES** | No — RLS applies | **Moderate.** Safe *only* to the exact extent RLS is correct. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server only** | ❌ **NEVER** | ✅ **TOTAL** | **CATASTROPHIC — full read/write on every table, all tiers, all RLS ignored.** |

### 3.2 The `NEXT_PUBLIC_` Rule

Next.js **statically inlines** every `NEXT_PUBLIC_*` variable into the client JavaScript bundle **at build time**. This is not a runtime lookup and it is not reversible.

*   The value is permanently embedded in the shipped bundle.
*   It is readable by any user via DevTools → Sources.
*   **Rotating the secret does not remove it from an already-deployed bundle** — a full rebuild and redeploy is required.

**Consequence:** prefixing a variable with `NEXT_PUBLIC_` is equivalent to publishing it. Adding a new one requires CTO authorization, recorded in the PR.

### 3.3 Service Role Key — Handling Protocol

`SUPABASE_SERVICE_ROLE_KEY` bypasses Row Level Security **entirely**. It is the one credential in this system that renders the entire tier model — `is_finance_authorized()`, every policy, the whole Part VI verification matrix — inert.

**Absolute rules:**

1.  It is **never** prefixed `NEXT_PUBLIC_`.
2.  It is **never** imported into a file containing `'use client'`.
3.  It is **never** referenced in any module reachable from a Client Component's import graph — including shared `lib/` utilities.
4.  It is **never** logged, echoed, printed in an error message, or pasted into a ticket, Slack thread, or agent prompt.
5.  It is stored **only** in Vercel Environment Variables (Production scope, Sensitive flag enabled) and in `.env.local`, which is `.gitignore`d.
6.  Its use is confined to a single audited module (e.g. `lib/supabase/admin.ts`) carrying a `server-only` import guard.

### 3.4 Pre-Deployment Secret Sweep

Run before every production deploy. Any hit is a **hard stop**.

```bash
# 1. Service role key must appear in ZERO tracked files.
git grep -n "SUPABASE_SERVICE_ROLE_KEY" -- ':!*.md' ':!.env.example'

# 2. No JWT-shaped literal anywhere in source.
git grep -nE "eyJ[A-Za-z0-9_-]{10,}\." -- 'app' 'components' 'lib' 'utils'

# 3. .env* must never be tracked.
git ls-files | grep -E "^\.env" && echo "✗ FATAL: env file is tracked" && exit 1

# 4. Verify the built client bundle is clean (post-build, pre-deploy).
npx next build
grep -rl "service_role" .next/static/ && echo "✗ FATAL: SERVICE KEY IN CLIENT BUNDLE"
```

### 3.5 Rotation

Rotate immediately on: engineer offboarding, suspected exposure, any Severity-1 incident, or a laptop loss. Full procedure and forensic follow-up are governed by **`DP-SOP-EXEC-001` — Cyber Intelligence & Incident Response Protocol**.

---

# Part IV — The CI/CD Pipeline

### 4.1 Pipeline Stages

```
   PUSH / PR
       │
       ▼
┌─────────────────┐
│ STAGE 0         │  npm ci  ·  cache node_modules by package-lock hash
│ INSTALL         │  FAIL → lockfile drift. Do not `npm install` to "fix" it.
└────────┬────────┘
         ▼
┌─────────────────┐
│ STAGE 1         │  npx tsc --noEmit
│ TYPE GATE       │  FAIL → Execution Contract violation. Merge blocked.
└────────┬────────┘
         ▼
┌─────────────────┐
│ STAGE 2         │  npm run lint
│ LINT GATE       │  FAIL → zero-warning policy. Merge blocked.
└────────┬────────┘
         ▼
┌─────────────────┐
│ STAGE 3         │  Secret sweep (§3.4)
│ SECRET GATE     │  FAIL → HARD STOP. Escalate to CTO. Do not retry.
└────────┬────────┘
         ▼
┌─────────────────┐
│ STAGE 4         │  Migration quarantine check (Part V)
│ SCHEMA GATE     │  FAIL → destructive migration detected. HARD STOP.
└────────┬────────┘
         ▼
┌─────────────────┐
│ STAGE 5         │  npx next build
│ BUILD GATE      │  FAIL → broken production bundle.
└────────┬────────┘
         ▼
┌─────────────────┐
│ STAGE 6         │  Vercel Preview deploy → RBAC matrix (Part VI)
│ VERIFY          │  FAIL → authorization regression. Merge blocked.
└────────┬────────┘
         ▼
   HUMAN APPROVAL  →  MERGE TO main  →  PRODUCTION
```

---

# Part V — Migration Discipline & Destructive Migration Quarantine

### 5.1 Standing Order — Live Finding

> 🔴 **ACTIVE HAZARD.** The file `99999999999999_master_schema_reset.sql` currently sits in the migrations directory.

Three compounding facts:

1.  **The timestamp `99999999999999` sorts last.** Supabase applies migrations in lexical filename order. Any `supabase db push` executes this file **after** everything else — as the final act against the target database.
2.  **Its first executable statement is `DROP SCHEMA public CASCADE;`** — total, unrecoverable destruction of `profiles`, `tasks`, `invoices`, `expenses`, `project_budgets`, and every row therein.
3.  **Its RLS posture is a privilege-escalation regression.** It replaces the tier-gated `is_finance_authorized()` policies with `authenticated_full_access` on the financial tables. Under that posture, a **Tier 3 contributor gains full read and write access to every invoice, expense, and project budget.** The file's own header admits this.

The file is well-commented and honestly labeled "STAGED ONLY." That is not protection. Protection is structural.

### 5.2 The Quarantine Protocol

**Immediate remediation:**

```bash
mkdir -p supabase/migrations/_staged
git mv supabase/migrations/99999999999999_master_schema_reset.sql        supabase/migrations/_staged/99999999999999_master_schema_reset.sql.QUARANTINED
```

Supabase's migration runner ignores subdirectories and non-`.sql` extensions. The `.QUARANTINED` suffix makes accidental execution structurally impossible rather than merely discouraged.

**Standing rules:**

| Rule | Requirement |
|---|---|
| **Q-1** | No migration containing `DROP SCHEMA`, `DROP TABLE`, `TRUNCATE`, or `DROP POLICY` may sit in the live migrations path. CI Stage 4 enforces this. |
| **Q-2** | Timestamps must be real `YYYYMMDDHHMMSS`. Sentinel values like `99999999999999` are prohibited — they defeat ordering guarantees. |
| **Q-3** | Every migration is **additive and idempotent**: `IF NOT EXISTS`, `CREATE OR REPLACE`, `ADD COLUMN IF NOT EXISTS`. `20260801234452_tasks_priority_patch.sql` is the reference standard. |
| **Q-4** | A destructive migration is applied only against a **Supabase branch database**, never the primary project. |
| **Q-5** | `supabase db push` against `dp-mc-prod` requires dual authorization (Rodney + Duke) and a verified backup taken within the preceding 60 minutes. |
| **Q-6** | Every migration is preceded by `supabase db pull` to confirm the live schema matches the repo's assumption. |

### 5.3 Migration Pre-Flight Checklist

*   `supabase db pull` executed; live schema diffed against local expectation
*   Migration is additive-only, or has documented dual authorization
*   Filename timestamp is real and sorts correctly relative to existing files
*   Every referenced object verified per §1.2
*   Applied and verified on `dp-mc-staging` first
*   Rollback statement written **before** the forward migration is applied
*   Point-in-time recovery confirmed available on `dp-mc-prod`
*   No RLS policy is loosened; if one is, the change is explicitly justified in the PR body

### 5.4 Open Schema Debt

These are tracked, unresolved, and block go-live:

| ID | Item | Status |
|---|---|---|
| `DP-BUG-STATUS-ENUM` | `tasks.status` vocabulary contradiction (§2.4) | 🔴 Frozen pending Tier A introspection |
| `DP-SCHEMA-01` | `public.tasks` has no `CREATE TABLE` migration — provisioned out-of-band | 🟡 Requires `db pull` to materialize |
| `DP-SCHEMA-02` | Unlocated `digest()` call site causing `function digest(text, unknown) does not exist` | 🟡 Extension installed; caller still unidentified |
| `DP-SCHEMA-03` | `public.tasks` RLS not confirmed symmetric across SELECT/INSERT/UPDATE | 🔴 Prime suspect for "saves but does not reappear" |

---

# Part VI — RBAC & RLS Pre-Deployment Verification

### 6.1 The Three-Layer Doctrine

Authorization at Digital Point is enforced at three independent layers. **A failure at any single layer must not produce a breach.**

| Layer | Mechanism | Location | Guarantee |
|---|---|---|---|
| **L1 — DOM Exclusion** | Restricted nodes are never emitted into the render tree | `Sidebar.tsx`, `DashboardShell.tsx` | Nothing to discover in DevTools |
| **L2 — Route/Mount Guard** | Restricted subtrees are never mounted | `middleware.ts`, view-mount predicates | No component instantiation, no data fetch fired |
| **L3 — Data Scoping** | Datasets pre-scoped by clearance | `lib/data.ts` selectors, Server Actions | Restricted rows never enter the client payload |
| **L0 — RLS** | Postgres row-level policy | Supabase | **The sole true enforcement boundary** |

> **Doctrine.** L1–L3 are user-experience and defense-in-depth. **They are not security.** A client-side check is a suggestion to a cooperative browser. Security is L0. Every L1–L3 control must have a corresponding RLS policy that makes the same guarantee against a hostile client holding the anon key.

### 6.2 🔴 Open Finding — L2 Gap at the Executive Vault Mount

`DashboardShell.tsx` mounts the Executive Vault on **view state alone**:

```tsx
{currentView === 'vault' && (
  <ExecutiveVault currentUser={currentUser} ... />
)}
```

There is no tier predicate at the mount boundary. If `Sidebar`'s conditional render is the only guard, then any actor able to influence `currentView` — via `CommandPalette`, a future deep link, React DevTools state manipulation, or a regression in `Sidebar` — mounts the full Vault subtree for a Tier 2 operator. This violates the standing constraint: **Tier 2 must never have access to or visibility of the Executive Vault in the DOM.**

**Required remediation (defense in depth, all three):**

```tsx
// components/DashboardShell.tsx

/**
 * L2 ROUTE GUARD — Executive Vault mount boundary.
 *
 * Tier 1 (Executive) exclusively. This predicate is deliberately duplicated
 * from Sidebar's own L1 exclusion: L1 removes the navigation affordance, L2
 * refuses the mount. Neither is trusted alone. A single missing check must not
 * be sufficient to expose the Vault subtree.
 *
 * This is still NOT the enforcement boundary. Every table the Vault reads must
 * carry an RLS policy gating on tier = 1 independently of this component.
 */
const isTier1 = currentUser.tier === 1;

{currentView === 'vault' && isTier1 && (
  <ExecutiveVault currentUser={currentUser} ... />
)}
```

```tsx
// Additional hardening: a non-Tier-1 currentView === 'vault' is an
// anomalous state, not a benign one. Fail closed AND emit telemetry.
useEffect(() => {
  if (currentView === 'vault' && !isTier1) {
    setCurrentView('board');
    handleAddAuditEntry({
      type: 'RBAC_VIOLATION',
      detail: `Tier ${currentUser.tier} attempted Executive Vault mount`,
      actorId: currentUser.id,
      timestamp: new Date().toISOString(),
    });
  }
}, [currentView, isTier1, currentUser.tier, currentUser.id]);
```

```sql
-- L0 — the actual enforcement boundary. Mirrors is_finance_authorized()'s
-- SECURITY DEFINER pattern to avoid RLS self-reference on profiles.
CREATE OR REPLACE FUNCTION public.is_executive()
RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = public STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE profiles.id = auth.uid() AND profiles.tier = 1
  );
$$;
```

> Per Protocol 1 (§1.1, F-3), the SQL above is **specification, not authorization to apply**. It requires named human sign-off and staging verification before it touches any database.

### 6.3 Server Actions Are Public HTTP Endpoints

The most commonly misunderstood surface in this architecture.

`app/actions/task.actions.ts` exports `createTask`, `updateTaskStatus`, `fetchTasks`, `fetchAssignableProfiles`. These **look** like local function calls. They are not. Next.js compiles each into a **publicly addressable POST endpoint**. Any authenticated user can invoke any of them, with arbitrary arguments, from `curl`.

**Therefore every Server Action must, without exception:**

1.  Re-resolve the caller server-side via `supabase.auth.getUser()`. Never trust an ID passed as an argument.
2.  Re-derive tier and department from `public.profiles` — never from client input, and never from an unvalidated JWT claim.
3.  Validate and narrow every argument before it reaches a query.
4.  Rely on RLS as the final backstop, not as the only check.

```ts
'use server';

/**
 * SERVER ACTION SECURITY PREAMBLE — mandatory in every exported action.
 * This function is a public POST endpoint. Treat every argument as hostile.
 */
export async function updateTaskStatus(taskId: string, status: TaskStatus) {
  const supabase = createServerActionClient();

  // 1 — Identity is resolved from the session cookie. Never from an argument.
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error('UNAUTHENTICATED');

  // 2 — Clearance is re-derived server-side, every single call.
  const { data: profile } = await supabase
    .from('profiles')
    .select('tier, department')
    .eq('id', user.id)
    .single();
  if (!profile) throw new Error('IDENTITY_SYNC_FAILURE');

  // 3 — Argument narrowing before the value reaches the query layer.
  if (!TASK_STATUS_VALUES.includes(status)) throw new Error('INVALID_STATUS');

  // 4 — RLS remains the backstop. The checks above are defense in depth.
  return supabase.from('tasks').update({ status }).eq('id', taskId);
}
```

### 6.4 The RBAC Verification Matrix

Run against a Preview deployment before **every** production release. Requires three seeded accounts on `dp-mc-dev`: one per tier.

| # | Actor | Test | Expected | Layer |
|---|---|---|---|---|
| R-01 | Tier 3 | Inspect DOM for Executive Vault nav item | Absent from markup entirely | L1 |
| R-02 | Tier 2 | Inspect DOM for Executive Vault nav item | Absent from markup entirely | L1 |
| R-03 | Tier 2 | Force `currentView = 'vault'` via React DevTools | No mount; redirect to `board`; audit entry emitted | L2 |
| R-04 | Tier 3 | `curl` the `fetchTasks` action endpoint directly | Only own assigned tasks returned | L3 + L0 |
| R-05 | Tier 3 | Direct PostgREST `SELECT` on `invoices` with anon key | `0` rows — blocked by `is_finance_authorized()` | **L0** |
| R-06 | Tier 3 | Direct PostgREST `INSERT` into `expenses` | Rejected | **L0** |
| R-07 | Tier 2 | `SELECT` tasks belonging to another department | `0` rows | **L0** |
| R-08 | Tier 3 | Attempt `UPDATE public.profiles SET tier = 1` on own row | Rejected — tier is immutable to self | **L0** |
| R-09 | Tier 1 | Full Vault access, cross-department task reassignment | Permitted | All |
| R-10 | Anon | Any route without a session | 307 → `/login`, no data leaked | L2 |
| R-11 | Tier 3 | Create task, refresh, confirm persistence | Task persists (validates `DP-SCHEMA-03`) | L0 |

**R-05 is the single most important row in this table.** It tests the financial tables against the exact posture that `99999999999999_master_schema_reset.sql` would install. If R-05 ever returns rows, that file has been executed against the target database — treat it as a **Severity-1 data exposure** and invoke `DP-SOP-EXEC-001` immediately.

Direct-to-database probe:

```bash
# R-05 — bypasses the entire frontend. This is what an attacker runs.
curl -s "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/invoices?select=*"   -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY"   -H "Authorization: Bearer $TIER_3_ACCESS_TOKEN"
# EXPECTED: []
# ANY OTHER RESULT: HARD STOP. Severity-1. Escalate to CTO immediately.
```

---

# Part VII — Deployment Execution

### 7.1 Deployment Window

| Constraint | Rule |
|---|---|
| **Permitted** | Tue–Thu, 09:00–15:00 GMT |
| **Prohibited** | Fridays, weekends, public holidays, and the 48 hours preceding any client demo or board presentation |
| **Emergency** | Severity-1 hotfixes only, with dual authorization (Rodney + Duke) |

Rationale: no deployment happens without the engineer capable of rolling it back being available and awake for the following four hours.

### 7.2 Go / No-Go Checklist

Signed by the deploying engineer. Any unchecked box is a **NO-GO**.

**Code Gate**
*   `npm ci` clean
*   `npx tsc --noEmit` — zero errors
*   `npm run lint` — zero errors, zero warnings
*   `npx next build` — succeeds
*   PR approved per §2.1 thresholds

**Security Gate**
*   Secret sweep (§3.4) clean
*   No new `NEXT_PUBLIC_*` variable, or CTO-approved
*   Client bundle grep for `service_role` — no hits
*   RBAC matrix (§6.4) — all 11 rows pass on Preview
*   **R-05 explicitly confirmed returning `[]`**

**Schema Gate**
*   No destructive migration outside `_staged/`
*   `supabase db pull` diff reviewed; no unexpected drift
*   Migrations verified on `dp-mc-staging`
*   Rollback statements written and reviewed

**Operational Gate**
*   Point-in-time recovery confirmed available on `dp-mc-prod`
*   Previous production deployment ID recorded for instant rollback
*   Deployment window compliant (§7.1)
*   Comms & PR notified if user-visible change — per `DP-SOP-PR-001`

### 7.3 Execution Sequence

```bash
# ── 1. Record the rollback target BEFORE anything changes ─────────────────
vercel ls mission-control --prod | head -5
echo "ROLLBACK TARGET: dpl_xxxxxxxxxxxx" >> deploy-log-$(date +%Y%m%d).md

# ── 2. Verify a recoverable database state ────────────────────────────────
#    Supabase Dashboard → Database → Backups → confirm PITR window covers now.

# ── 3. Migrations FIRST, application SECOND ───────────────────────────────
#    Order is not negotiable. New code against an old schema is a hard outage;
#    an old client against a new additive schema degrades gracefully.
supabase db pull                      # confirm no drift
supabase migration list               # confirm exactly what will apply
supabase db push --linked             # dual authorization required

# ── 4. Deploy the application ─────────────────────────────────────────────
git checkout main && git pull --ff-only
npx next build                        # final local confirmation
vercel --prod

# ── 5. Watch. Do not walk away. ───────────────────────────────────────────
vercel logs mission-control --prod --follow
```

---

# Part VIII — Post-Deployment Verification

Executed within **15 minutes** of deploy. The engineer stays at the terminal.

### 8.1 Smoke Sequence

| # | Check | Pass Criterion | Fail → |
|---|---|---|---|
| S-01 | Cold load of `/` unauthenticated | 307 → `/login`, no flash of dashboard content | Rollback |
| S-02 | Tier 1 login | Dashboard renders; Vault nav present | Rollback |
| S-03 | Tier 2 login | Dashboard renders; Vault nav **absent from DOM** | **Immediate rollback** |
| S-04 | Tier 3 login | `My Desk` scope only | Rollback |
| S-05 | Create task via Mission Board | Row appears; `display_id` sequential | Investigate |
| S-06 | **Hard refresh after S-05** | Task still present | Investigate — `DP-SCHEMA-03` |
| S-07 | Drag task between columns, then refresh | Status persists | Investigate — `DP-BUG-STATUS-ENUM` |
| S-08 | Financial Ledger as Tier 1 | Renders; `GHS` currency formatting correct | Investigate |
| S-09 | R-05 probe against production | `[]` | **Severity-1. Rollback + `DP-SOP-EXEC-001`.** |
| S-10 | Mission Board 3D Topology view | R3F canvas mounts without console error | Investigate |
| S-11 | Sign out | Session cookie cleared; `/login` reached; back button does not restore | Rollback |
| S-12 | Browser console, all views | Zero errors | Investigate |

### 8.2 Known Behavioral Notes

Not defects — documented so on-call does not misdiagnose them at 02:00.

*   **`revalidatePath('/')` overwrites unpersisted local state.** `DashboardShell.tsx`'s `useEffect(() => setTasks(initialTasks), [initialTasks])` re-syncs from the server prop. Any local-only mutation — drag-and-drop status, Vault task board entries, Department Ops sub-task delegation, none of which have a Server Action yet — is discarded when *any* user's `createTask()` triggers a revalidation. Expected under current architecture.
*   **Identity Sync Failure screen is correct behavior.** A valid session with no matching `profiles` row renders in-place with a "Clear Session" action rather than redirecting. This deliberately avoids the HTTP 307 loop against `middleware.ts`'s "valid session on `/login` bounces to `/`" rule.
*   **Armory content is placeholder.** `ARMORY_ASSETS` and `SOP_DOCUMENTS` are locally curated. This document is the first artifact seeding the real vault.
*   **Empty DM threads and audit log are honest, not broken.** Per the UI Integrity Doctrine, no mock content stands in for an absent backend.

### 8.3 Monitoring Window

*   **T+0 → T+30min** — Engineer at terminal, logs streaming.
*   **T+30min → T+4h** — Engineer reachable, checks at 1h and 4h.
*   **T+24h** — Deployment log entry closed and filed to The Armory.

---

# Part IX — Rollback Procedure

> **Rollback is a first-class outcome, not a failure. The measure of an engineer is time-to-rollback, not stubbornness in the face of a bad deploy.**

### 9.1 Rollback Triggers — Non-Negotiable

Roll back **immediately, without debate or diagnosis**, on any of:

*   Any RBAC test failure in production (S-03 especially).
*   Any evidence of cross-tier data exposure.
*   R-05 returning rows.
*   Sustained 5xx on the root route.
*   Authentication loop or session failure.
*   Any suspicion that `99999999999999_master_schema_reset.sql` has executed.

Diagnosis happens **after** the rollback. Never during.

### 9.2 Application Rollback — Fast Path

```bash
# Vercel keeps every prior deployment immutable. Promotion is near-instant.
vercel rollback dpl_xxxxxxxxxxxx --scope digital-point
vercel ls mission-control --prod          # confirm the promotion took
```

Typical restoration: under 60 seconds.

### 9.3 Schema Rollback — Slow Path

Materially harder, which is precisely why Q-3 mandates additive-only migrations.

| Scenario | Procedure |
|---|---|
| **Additive migration** (`ADD COLUMN IF NOT EXISTS`) | Usually no rollback needed — old code ignores new columns. Prefer forward-fix. |
| **Constraint added, rejecting writes** | `ALTER TABLE ... DROP CONSTRAINT <name>;` — pre-written per §5.3 |
| **Policy loosened or dropped** | Reapply the prior policy from version control immediately. **Treat as a security incident regardless of duration.** |
| **Data loss / destructive DDL executed** | **STOP ALL WRITES.** Supabase Dashboard → Database → Backups → Point-in-Time Recovery. Restore to the timestamp immediately preceding execution. Escalate to CTO. Invoke `DP-SOP-EXEC-001`. |

### 9.4 Post-Rollback Obligations

Within 24 hours:

1.  File the incident as `DP-BUG-xx` on the Mission Board.
2.  Write a **blameless** post-mortem: timeline, root cause, blast radius, detection gap, corrective action.
3.  Identify which gate should have caught it — and amend this runbook so that it does. **Every incident that reaches production is a defect in this document as much as in the code.**
4.  If any client or personnel data was exposed, hand off to `DP-SOP-EXEC-001` and `DP-SOP-PR-001` without delay.

---

# Part X — Escalation

| Severity | Definition | Response | Escalation |
|---|---|---|---|
| **SEV-1** | Data exposure, RLS bypass, auth failure, credential leak | Immediate rollback | Rodney → Duke → Dylan. Invoke `DP-SOP-EXEC-001`. |
| **SEV-2** | Production down; no data exposure | Rollback within 15 min | Rodney → Duke |
| **SEV-3** | Feature broken; system operational | Forward-fix within 24h | Rodney |
| **SEV-4** | Cosmetic / non-blocking | Next sprint | Backlog |

**Any SEV-1 automatically triggers `DP-SOP-EXEC-001` — Cyber Intelligence & Incident Response Protocol.** This runbook's authority ends at the moment a breach is suspected.

---

# Part XI — Architecture & Tech Stack Governance

> **No shadow IT. No undocumented frameworks. Every language, tool, and service must pass the exact same uncompromising gauntlet as the core repository.**

### 11.1 Tech Stack Adoption

Digital Point is scaling into a polyglot microservice architecture. Introducing a new programming language (e.g., Python, Go), framework (e.g., React Native), or database system requires a ratified Architecture Decision Record (ADR). This ADR must be explicitly signed by the Head of Software and the Executive Directors before a single line of exploratory code is committed.

### 11.2 Multi-Language Governance Parity

The Three Protocols (Part I) are stack-agnostic and universally binding.
*   **Python Microservices:** Strict typing via `mypy --strict`, linting via `ruff`, and deterministic dependency locking via `poetry.lock` or `uv` are **mandatory**. These form the Python Execution Contract.
*   **Go Architecture:** `go fmt`, `go vet`, and `golangci-lint` with zero warnings form the Go Execution Contract.
*   **Mobile Frameworks:** Native and cross-platform applications must adhere to identical zero-warning build doctrines before any artifact is promoted to a test environment.

### 11.3 Third-Party API Governance

Connecting to an external or third-party API requires a rigorous data exfiltration and credential lifecycle review. No third-party API key may ever be committed to version control. They are subject to the same strict handling protocols as `SUPABASE_SERVICE_ROLE_KEY` (Part III).

---

# Part XII — Code Quality & Peer Review

### 12.1 Mandatory Pull Request (PR) Templates

A Pull Request submitted without a fully completed DP PR Template is automatically closed without review. The author must explicitly document the objective, testing steps, schema impacts, and any Stop-Loss boundaries encountered during development.

### 12.2 The Approval Matrix

No code reaches production unreviewed.
*   **Cosmetic / UI / Isolated Logic:** Requires 1 explicit approval from a Tier 2+ engineer.
*   **Backend Logic / Route Handlers / Data Fetching:** Requires 2 explicit approvals from Tier 2+ engineers.
*   **Database Schema / RLS Policies / Auth / Architecture:** Requires explicit, written approval from the Head of Software or a Tier 1 Executive. There is no exception clause.

### 12.3 Automated Testing Roadmap

Manual discipline decays. All new polyglot architectures and functional expansions must integrate automated testing before deployment:
*   **Unit Tests:** Mandatory for all shared utility functions, data transformers, and authorization predicates.
*   **E2E Tests:** End-to-end testing (e.g., Playwright, PyTest) is mandatory to cover Tier 1 Executive boundaries and critical RBAC matrices. Legacy zero-test codebases are quarantined until retrofitted.

---

# Part XIII — Agile Delivery & The Sprint Lifecycle

### 13.1 The Definition of Ready (DoR)

Engineering does not guess Executive Operations' intent. A task is rejected back to Ops if it lacks:
*   Explicit functional requirements and precise scope boundaries.
*   UI/UX mockups for any user-facing surfaces.
*   Documented data models and a complete database schema impact analysis.
*   Clear and testable Acceptance Criteria.

### 13.2 The Definition of Done (DoD)

A ticket moves to `DONE` only when all criteria are ruthlessly met:
*   The localized Execution Contract passes unconditionally.
*   The RBAC Matrix (Part VI) is explicitly verified in Staging/Preview.
*   Code is merged into `main` and successfully deployed to Production.
*   Post-Deployment Verification (Part VIII) is signed off by the deploying engineer.

---

# Part XIV — Developer Onboarding

> **A new engineer's local machine is considered hostile until proven secure.**

### 14.1 The Isolation Principle

New hires, contractors, and AI agents are strictly firewalled from production environments.
*   **No Production Keys:** A new developer must **never** possess, request, or handle credentials for `dp-mc-prod` or any live database.
*   **Synthetic Data Mandate:** All local development must execute against local synthetic databases (e.g., `supabase start` or localized Docker containers).

### 14.2 Credential Provisioning

*   `.env` files are never to be transmitted over Slack, email, direct message, or internal wikis.
*   Engineers must use the centralized, audited secrets manager to pull development-scoped variables.
*   Any engineer caught bypassing these controls, or transmitting a credential in plaintext, faces immediate revocation of all repository access and a formal incident review.

---

# Appendix A — Command Reference Card

```bash
# ── EXECUTION CONTRACT (run before every push, no exceptions) ─────────────
npm ci
npx tsc --noEmit
npm run lint
npx next build            # NOT `npx build` — that is a different package

# ── LOCAL DEVELOPMENT ─────────────────────────────────────────────────────
npm run dev               # http://localhost:3000

# ── SCHEMA VERIFICATION (Protocol 1, §1.2) ────────────────────────────────
supabase db pull
supabase migration list
psql "$SUPABASE_DB_URL" -c "\d+ public.tasks"

# ── SECRET SWEEP (§3.4) ───────────────────────────────────────────────────
git grep -nE "eyJ[A-Za-z0-9_-]{10,}\." -- 'app' 'components' 'lib' 'utils'
git ls-files | grep -E "^\.env"
grep -rl "service_role" .next/static/

# ── DEPLOY ────────────────────────────────────────────────────────────────
vercel ls mission-control --prod          # record rollback target FIRST
supabase db push --linked                 # migrations before application
vercel --prod
vercel logs mission-control --prod --follow

# ── ROLLBACK ──────────────────────────────────────────────────────────────
vercel rollback dpl_xxxxxxxxxxxx --scope digital-point
```

---

# Appendix B — Environment Variable Registry

| Variable | Local | Preview | Staging | Production | Sensitive |
|---|:--:|:--:|:--:|:--:|:--:|
| `NEXT_PUBLIC_SUPABASE_URL` | dev | dev | staging | prod | No |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | dev | dev | staging | prod | No |
| `SUPABASE_SERVICE_ROLE_KEY` | dev | ❌ **never** | staging | prod | ✅ **Yes** |

**Registry rules**

1.  Vercel scoping is **per-environment**. "All Environments" is prohibited for any Supabase variable.
2.  `SUPABASE_SERVICE_ROLE_KEY` is **never** provisioned to Preview. Preview URLs are effectively public.
3.  `.env.local` is `.gitignore`d and never shared over any channel — Slack, email, ticket, or agent prompt.
4.  `.env.example` contains **key names only**, never values.
5.  Adding a variable requires a PR updating this table. An unregistered variable in production is an audit finding.

---

# Appendix C — Hardened Agent Directive Template

Every AI-assisted change begins here. Stage 1 of the three-stage chain (§1.3). An agent handed anything less has been set up to hallucinate.

```markdown
# DIRECTIVE: DP-DIR-<NNN>
**Authorizing Human:** <name>          **Date:** <date>
**Sprint:** <n>                        **Ticket:** DP-<xxx>

## 1. OBJECTIVE
<One paragraph. What, and why. Not how.>

## 2. IN SCOPE — exhaustive file list
- `components/X.tsx` — <specific change>
- `lib/y.ts` — <specific change>
Files not listed here are OUT OF SCOPE. Do not open them for editing.

## 3. OUT OF SCOPE — explicit prohibitions
- ❌ No migrations. No SQL. No RLS policy changes. (Protocol 1, F-1/F-2/F-3)
- ❌ No `package.json` changes. (F-6)
- ❌ No edits to `middleware.ts` or `app/page.tsx`. (F-7)
- ❌ No full-file rewrites — targeted edits only. (F-5)
- ❌ No refactoring not named in §2, however tempting.
- ❌ <task-specific prohibitions>

## 4. PRECONDITIONS — verify BEFORE writing code
- [ ] <Table/column> confirmed to exist via §1.2 Tier A or B proof
- [ ] Paste the introspection output here as evidence:
      ```
      <output>
      ```
- [ ] Working tree clean; branched from current `main`

## 5. VERIFIED FACTS (do not re-derive, do not second-guess)
- <fact> — source: <file:line or introspection query>

## 6. KNOWN UNKNOWNS — Stop-Loss territory
- <ambiguity> → if this becomes load-bearing, INVOKE STOP-LOSS (Protocol 2).
  Do not resolve it independently.

## 7. ACCEPTANCE CRITERIA
- [ ] `npx tsc --noEmit` clean
- [ ] `npm run lint` clean
- [ ] `npx next build` succeeds
- [ ] <behavioral criterion, testable>
- [ ] RBAC matrix re-run if any view, route, or query changed

## 8. REPORTING
On completion: diff summary + Execution Contract output.
On any Stop-Loss condition: §2.3 report format. Halting is a valid, expected,
and welcome outcome. Guessing is not.
```

---

# Appendix D — Open Findings Register

Live at revision 1.0. Every item blocks or gates production go-live.

| ID | Finding | Severity | Owner | Ref |
|---|---|---|---|---|
| `DP-FIND-01` | `99999999999999_master_schema_reset.sql` armed in live migrations path — `DROP SCHEMA public CASCADE` + Tier 3 financial exposure | 🔴 **Critical** | Duke | §5.1 |
| `DP-FIND-02` | Executive Vault mount in `DashboardShell.tsx` lacks a tier predicate (L2 gap) | 🔴 **Critical** | Rodney | §6.2 |
| `DP-FIND-03` | `tasks.status` enum contradiction across migrations and translation layers | 🟠 High | Rodney | §2.4 |
| `DP-FIND-04` | `public.tasks` RLS not confirmed symmetric across SELECT/INSERT/UPDATE | 🟠 High | Duke | §5.4 |
| `DP-FIND-05` | Unlocated `digest()` call site | 🟡 Medium | Rodney | §5.4 |
| `DP-FIND-06` | No pre-push hook installed; Execution Contract relies on manual discipline | 🟡 Medium | Rodney | §3.2 |
| `DP-FIND-07` | `tailwind.config.ts` registers no `fontFamily` tokens despite mandated JetBrains Mono / Inter stack | 🟢 Low | Kenneth | `DP-SOP-DSN-001` |

---

## Document Control

| Rev | Date | Author | Change |
|---|---|---|---|
| 1.0 | 2026-08-03 | Operations Architecture | Initial issue. Elevates `README.md § Engineering Constitution` to enforceable protocol. Registers findings `DP-FIND-01` through `DP-FIND-07`. |
| 2.0 | 2026-08-04 | Software Engineering | Added strict polyglot microservice governance, peer review rules, Sprint lifecycle, and developer onboarding protocols. |

**Related documents**

*   `DP-SOP-EXEC-001` — Cyber Intelligence & Incident Response Protocol
*   `DP-SOP-DSN-001` — Brand & UI Guidelines
*   `DP-SOP-DAT-001` — Data Modernization & BI Protocol
*   `DP-SOP-PR-001` — Crisis Communication & Public Release Flow

---

*Digital Point — Secure by design. Verified by proof, not assumption.*
