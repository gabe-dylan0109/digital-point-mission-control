[Insert Digital Point Logo]

# Pre-Backend Critical Remediation

**Sprint Directive Chain — Digital Point / Mission Control Panel**

---

| Field | Value |
|---|---|
| **Sprint ID** | `DP-SPRINT-000` |
| **Revision** | `1.0` |
| **Authorizing Human** | Duke Xorlali Hanyabui — Co-Founder & CTO |
| **Executive Sponsor** | Dylan (Gabriel Dylan) — Executive Director |
| **Classification** | Internal — Tier 1 authorization required to execute |
| **Governing Documents** | `DP-SOP-ENG-001` (protocols, Appendix C format), `DP-SOP-EXEC-001`, `DP-SOP-DSN-001`, `DP-SOP-DAT-001` |
| **Status** | 🔴 **STAGED — NOT AUTHORIZED FOR EXECUTION** |

> **This document is Stage 1 of the three-stage agent chain** (`DP-SOP-ENG-001`
> §1.3). Each directive below is a hardened human-authored scope. **None is
> executable as written until an authorizing human signs it and Stage 2
> (architect review) has interrogated it.** Handing any of these directly to an
> IDE agent skips the stage that exists to catch what the directive assumes.

---

## Sprint Objective

Close the seven critical findings that block backend go-live, in an order where
**each directive's preconditions are satisfiable at the moment it runs.**

The register is not a to-do list. Four of the seven criticals cannot be
correctly scoped today, because the facts required to scope them do not yet
exist. `DP-DIR-002` produces those facts. Everything downstream of it is
deliberately staged rather than specified.

## The Seven Criticals

| ID | Finding | Directive | Gate |
|---|---|---|---|
| `DP-FIND-01` | Master schema reset armed in live migration path | `DP-DIR-001` | 🟢 Executable now |
| `DP-FIND-02` | Executive Vault mount lacks tier predicate | `DP-DIR-003` | 🟢 Executable now |
| `DP-FIND-03` | `tasks.status` enum contradiction | `DP-DIR-004` | 🔴 Blocked on `DIR-002` |
| `DP-FIND-04` | `public.tasks` RLS not confirmed symmetric | `DP-DIR-005` | 🔴 Blocked on `DIR-002` |
| `DP-FIND-08` | Tripwires not armed — 0/10 detection coverage | `DP-DIR-007` | 🔴 Blocked on `DIR-006` |
| `DP-FIND-10` | Audit log is client-state only | `DP-DIR-006` | 🔴 Blocked on `DIR-002` |
| `DP-FIND-23` | Cannot honestly issue a "no evidence" statement | — | ⛓️ Closes when `-08` + `-09` + `-10` close |

## Dependency Graph

```
  DP-DIR-001  ──▶  quarantine the reset file
   (5 min, zero risk, removes the standing hazard)
        │
        ▼
  DP-DIR-002  ──▶  SCHEMA TRUTH PASS — read-only introspection
   (writes nothing; produces the evidence every later directive requires)
        │
        ├──────────────┬──────────────┬──────────────┐
        ▼              ▼              ▼              ▼
  DP-DIR-004      DP-DIR-005     DP-DIR-006     [reprioritize
  status enum     tasks RLS      audit log       -17→-22 with
                                 + hash chain    real schema]
        │                             │
        │                             ▼
        │                        DP-DIR-007
        │                        telemetry + tripwires
        │                             │
        └─────────────┬───────────────┘
                      ▼
              GO-LIVE GATE (§Exit Criteria)

  DP-DIR-003  ──▶  Vault tier predicate     ┐ independent of DIR-002;
  DP-DIR-008  ──▶  pre-push hook + CI gates ┘ run in parallel from day 1
```

## Sprint-Wide Out of Scope

Applies to **every** directive below. Restating per-directive is deliberate
redundancy; this is the master list.

- ❌ No feature work of any kind. No V9 candidates. No UI additions.
- ❌ No token migration (`DSN-001` Appendix D) — separate sprint, `DP-FIND-13`/`-16`
- ❌ No dependency changes (`package.json`) — F-6
- ❌ No `npx next build` output committed
- ❌ No refactoring not named in a directive's §2
- ❌ **No `SUPABASE_SERVICE_ROLE_KEY` use outside the audited admin module**
- ❌ No agent may run `supabase db push` under any directive here

## Exit Criteria — Go-Live Gate

- [ ] `DP-FIND-01`, `-02`, `-03`, `-04`, `-08`, `-10` closed and verified
- [ ] Full RBAC matrix (`ENG-001` §6.4) passes — all 11 rows, plus **R-12** (`DAT-001` §4.4)
- [ ] R-05 confirmed returning `[]` against production
- [ ] Execution Contract green: `npm ci`, `npx tsc --noEmit`, `npm run lint`, `npx next build`
- [ ] CI Stages 3 and 4 present and passing
- [ ] Detection coverage ≥ 8/10 tripwires armed
- [ ] Audit-log hash chain verifies clean
- [ ] `DP-FIND-23` phrasing constraint lifted by the Comms Lead in writing

---

# DP-DIR-001 — Quarantine the Destructive Migration

**Closes:** `DP-FIND-01` · **Duration:** ~10 minutes · **Risk:** None
**Executor:** Human. **No agent.**

## 1. Objective

Remove `99999999999999_master_schema_reset.sql` from the executable migration
path. Its timestamp sorts last, so any `supabase db push` runs
`DROP SCHEMA public CASCADE` as the final act against the target project. The
file is well-commented and labelled "STAGED ONLY" — that is not protection.
Protection is structural.

## 2. In Scope — exhaustive

- `supabase/migrations/99999999999999_master_schema_reset.sql` → move only
- `.github/workflows/execution-contract.yml` → add Stage 4

## 3. Out of Scope

- ❌ Do not open, edit, or "improve" the file's contents
- ❌ Do not delete it — its RLS analysis and enum reasoning are reference material
- ❌ Do not run it against anything, including a branch database
- ❌ No other migration is touched

## 4. Preconditions

- [ ] Working tree clean, branched from current `main`
- [ ] Confirm the file's current path: `ls supabase/migrations/`

## 5. Execution

```bash
mkdir -p supabase/migrations/_staged
git mv supabase/migrations/99999999999999_master_schema_reset.sql \
       supabase/migrations/_staged/99999999999999_master_schema_reset.sql.QUARANTINED
```

Supabase's runner ignores subdirectories and non-`.sql` extensions. **Both**
changes are applied — either alone is a single point of failure.

Then add CI Stage 4 (`ENG-001` §4.2):

```yaml
- name: Stage 4 — Destructive migration quarantine
  run: |
    if git grep -ln "DROP SCHEMA" -- 'supabase/migrations' | grep -v '_staged/'; then
      echo "::error::Destructive migration outside quarantine. HARD STOP."
      exit 1
    fi
```

## 6. Acceptance Criteria

- [ ] `git grep -l "DROP SCHEMA" -- supabase/migrations | grep -v _staged/` → **empty**
- [ ] `supabase migration list` no longer shows the reset file as pending
- [ ] CI Stage 4 present and passing
- [ ] Execution Contract green

## 7. Reporting

Diff summary + `supabase migration list` output.

---

# DP-DIR-002 — Schema Truth Pass

**Unblocks:** `DP-FIND-03`, `-04`, `-05`, `-17` → `-22` · **Duration:** ~1 hour
**Risk:** None — **read-only. This directive writes nothing.**
**Executor:** Rodney or Duke. **No agent.**

> ### The keystone directive
>
> Four criticals cannot be scoped until this runs. Every attempt to "just fix the
> status enum" without this output is a guess, and `ENG-001` §2.4 documents
> exactly why guessing here either corrupts stored rows or rejects every write.
>
> **This is the Stop-Loss Clause resolving itself.** A halt is a deliverable; this
> is the deliverable that ends the halt.

## 1. Objective

Produce authoritative Tier A/B evidence (`ENG-001` §1.2) of the live schema.
Change nothing. The output is a document, not a migration.

## 2. In Scope — exhaustive

- Read-only queries against the **live** `dp-mc-prod` schema
- `supabase db pull` to materialize the true schema into the repo
- One new artifact: `docs/SCHEMA-TRUTH-<date>.md`

## 3. Out of Scope

- ❌ **No writes. No DDL. No migration authored or applied.**
- ❌ No `supabase db push`
- ❌ No code changes anywhere in `app/`, `components/`, or `lib/`
- ❌ No conclusions acted upon — findings are recorded, not remediated
- ❌ No service role key — the anon/authenticated path is what needs measuring

## 4. Preconditions

- [ ] Supabase project linked; `supabase migration list` runs clean
- [ ] Read access to the live project confirmed
- [ ] Duke authorizes read access to production in writing

## 5. Required Evidence — every query's output pasted verbatim

```sql
-- E-1 — THE STATUS ENUM. Settles DP-FIND-03 permanently.
SELECT conname, pg_get_constraintdef(oid)
FROM   pg_constraint WHERE conrelid = 'public.tasks'::regclass;

SELECT DISTINCT status, count(*) FROM public.tasks GROUP BY status;
SELECT column_name, column_default, is_nullable, data_type
FROM   information_schema.columns
WHERE  table_schema='public' AND table_name='tasks';

-- E-2 — RLS SYMMETRY. Settles DP-FIND-04.
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM   pg_policies WHERE schemaname='public' ORDER BY tablename, cmd;

-- E-3 — TABLES WITH RLS OFF, or ON WITH NO POLICY.
SELECT c.relname, c.relrowsecurity
FROM   pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE  n.nspname='public' AND c.relkind='r';

-- E-4 — THE GRANT LAYER BENEATH RLS.
SELECT table_name, grantee, privilege_type
FROM   information_schema.role_table_grants
WHERE  table_schema='public' AND grantee IN ('anon','authenticated');

-- E-5 — THE digest() HUNT. Settles DP-FIND-05 either way.
SELECT n.nspname, p.proname, p.prosecdef, pg_get_functiondef(p.oid)
FROM   pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE  pg_get_functiondef(p.oid) ILIKE '%digest(%'
  AND  n.nspname NOT IN ('pg_catalog','information_schema','extensions');

SELECT event_object_schema, event_object_table, trigger_name, action_statement
FROM   information_schema.triggers
WHERE  trigger_schema NOT IN ('pg_catalog','information_schema');

-- E-6 — ALL SECURITY DEFINER FUNCTIONS. Each must pin search_path.
SELECT p.proname, p.prosecdef, p.proconfig, pg_get_functiondef(p.oid)
FROM   pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE  n.nspname='public' AND p.prosecdef;

-- E-7 — SCHEMAS AND TABLES ACTUALLY PRESENT. Is there an `audit` schema?
SELECT schema_name FROM information_schema.schemata;
SELECT table_schema, table_name FROM information_schema.tables
WHERE  table_schema NOT IN ('pg_catalog','information_schema');

-- E-8 — INDEXES. Settles DP-FIND-21.
SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public';

-- E-9 — FINANCIAL COLUMN REALITY. Settles DP-FIND-17/-18/-20.
SELECT table_name, column_name, data_type, column_default
FROM   information_schema.columns
WHERE  table_schema='public'
  AND  table_name IN ('invoices','expenses','project_budgets')
ORDER  BY table_name, ordinal_position;
```

```bash
# E-10 — materialize the true schema. Diff it against the repo's migrations.
supabase db pull
git diff --stat
```

## 6. Known Unknowns — Stop-Loss territory

- If E-1 shows a CHECK constraint **and** stored rows violating it, the table is already inconsistent. **HALT.** File a `DP-BUG` and escalate. Do not remediate under this directive.
- If E-5 returns nothing, no forensic audit log exists and `DP-DIR-006` is a build-from-zero project, not an extension. **Record it; do not begin building.**
- If E-7 shows an `audit` schema already present, `DP-DIR-006`'s scope changes materially. **HALT and re-scope.**

## 7. Acceptance Criteria

- [ ] `docs/SCHEMA-TRUTH-<date>.md` created, containing E-1 → E-10 output verbatim
- [ ] The `tasks.status` vocabulary is **stated as a fact**, with its evidence
- [ ] Every RLS policy documented with its `cmd` and predicate
- [ ] `digest()` call site either located or confirmed absent
- [ ] `DP-FIND-17` → `-22` each confirmed, corrected, or withdrawn against reality
- [ ] Nothing in the database changed — verifiable from Postgres logs

## 8. Reporting

The artifact **is** the report. `DP-DIR-004`, `-005`, and `-006` are then written
as full Appendix C directives against it — **they cannot be written before it.**

---

# DP-DIR-003 — Executive Vault Tier Predicate

**Closes:** `DP-FIND-02` · **Duration:** ~2 hours · **Risk:** Low
**Depends on:** nothing. **Runs in parallel with `DIR-002` from day 1.**

## 1. Objective

`DashboardShell.tsx` mounts `<ExecutiveVault />` on view state alone. Add the L2
route guard so a Tier 2 or Tier 3 operator cannot mount the Vault subtree by any
path — `CommandPalette`, DevTools state manipulation, a future deep link, or a
regression in `Sidebar`'s L1 exclusion.

**Standing constraint:** Tier 2 must never have access to or visibility of the
Executive Vault in the DOM.

## 2. In Scope — exhaustive

- `components/DashboardShell.tsx` — tier predicate at the Vault mount; fail-closed effect
- `components/Sidebar.tsx` — **verify only** that L1 exclusion is present. Report if absent; do not fix under this directive.
- `lib/data.ts` — **read only**, to confirm the `AuditLogEntry` shape

## 3. Out of Scope

- ❌ No SQL. No RLS. No `is_executive()` function. **L0 is `DP-DIR-005`.**
- ❌ No changes to `ExecutiveVault.tsx` itself
- ❌ No `middleware.ts` changes — F-7
- ❌ No `dark` prop refactor (`DP-FIND-13`) — separate sprint
- ❌ No full-file rewrite of `DashboardShell.tsx` — targeted edits only, F-5

## 4. Preconditions

- [ ] Confirm `User` in `lib/types.ts` carries `tier` as an integer — **paste the type definition as evidence**
- [ ] Confirm `AuditLogEntry`'s actual field names in `lib/data.ts` — **paste it.** The reference code below uses `type`/`detail`/`actorId`/`timestamp` as an illustration and **will not compile** if the real shape differs. Adapt to the real shape; do not invent fields.

## 5. Verified Facts

- `DashboardShell.tsx` already receives `currentUser: User` — no new prop needed
- `handleAddAuditEntry` already exists and appends to local state
- Tier 1 = Executive; only Dylan and Duke hold it

## 6. Reference Implementation

```tsx
/**
 * L2 ROUTE GUARD — Executive Vault mount boundary.
 *
 * Deliberately duplicates Sidebar's L1 exclusion. L1 removes the navigation
 * affordance; L2 refuses the mount. Neither is trusted alone — a single
 * missing check must not be sufficient to expose the Vault subtree.
 *
 * This is NOT the enforcement boundary. Every table the Vault reads requires
 * an RLS policy gating on tier = 1 independently. See DP-DIR-005.
 */
const isTier1 = currentUser.tier === 1;

// A non-Tier-1 currentView === 'vault' is an anomalous state, not a benign
// one. Fail closed AND emit telemetry — this is tripwire TW-07.
useEffect(() => {
  if (currentView === 'vault' && !isTier1) {
    setCurrentView('board');
    handleAddAuditEntry({ /* ← real AuditLogEntry shape, per §4 */ });
  }
}, [currentView, isTier1]);

{currentView === 'vault' && isTier1 && (
  <ExecutiveVault currentUser={currentUser} /* ...existing props unchanged */ />
)}
```

## 7. Known Unknowns

- If `User.tier` is typed as a string union rather than an integer, **HALT** and report. Do not coerce.
- If `AuditLogEntry` has no field suitable for an RBAC violation, **HALT** and report. Do not extend the type under this directive.

## 8. Acceptance Criteria

- [ ] `npx tsc --noEmit` clean
- [ ] `npm run lint` clean
- [ ] `npx next build` succeeds
- [ ] **R-03** passes: forcing `currentView='vault'` as Tier 2 via DevTools produces no mount, redirects to `board`, emits an audit entry
- [ ] **R-01 / R-02** pass: Vault nav absent from Tier 2 and Tier 3 DOM
- [ ] **R-09** passes: Tier 1 access unimpaired
- [ ] Sidebar L1 status reported, whether present or absent

---

# DP-DIR-004 — Status Enum Unification *(STAGED)*

**Closes:** `DP-FIND-03` · **Blocked on:** `DP-DIR-002` E-1

> 🔴 **NOT WRITEABLE YET.** Two migrations in this repo assert contradictory
> vocabularies and both claim verification. `ENG-001` §2.4 records this as the
> canonical Stop-Loss precedent. **Writing this directive before E-1 output
> exists reproduces exactly the failure the Stop-Loss Clause exists to prevent.**

**Scope once unblocked, in this order:**

1. Adopt the vocabulary E-1 proves is stored. Not the one either migration claims.
2. Add a `CHECK` constraint matching it, verified against `SELECT DISTINCT status` first.
3. **Delete the translation layers** — `TASK_ROW_STATUS_MAP` (`lib/data.ts`) and `STATUS_TO_ROW_STATUS` (`MissionBoard.tsx`). Pass status straight through. Per `DAT-001` §3.2, a mapping between storage and display vocabularies is a defect, not a design.
4. Add the AQ-04 enum drift assertion to CI.
5. Re-verify smoke tests **S-05**, **S-06**, **S-07** — the "saves but does not reappear" symptom.

**Pre-authorized out of scope:** no `priority` changes (uppercase is settled and
verified two ways), no other column, no `sub_tasks` table.

---

# DP-DIR-005 — Tasks RLS Symmetry *(STAGED)*

**Closes:** `DP-FIND-04` · **Blocked on:** `DP-DIR-002` E-2, E-3, E-4

> 🔴 **NOT WRITEABLE YET.** The remediation depends entirely on which policies
> exist today, which E-2 has not yet reported.

**Scope once unblocked:**

1. Policies symmetric across SELECT / INSERT / UPDATE / DELETE on `public.tasks`.
2. `is_executive()` per `ENG-001` §6.2 — `SECURITY DEFINER`, **`SET search_path = public`** (E-6 checks every existing definer function for this; a missing pin is hijackable).
3. `profiles.tier` immutable to the row owner — **test R-08**.
4. Confirm `is_finance_authorized()` intact on all three financial tables — **test R-05**.
5. Verify the grant layer beneath RLS (E-4). A broad grant with no policy is an open door; a missing grant beats a missing policy.

**Mandatory:** staged on `dp-mc-staging` first. Rollback statements written
**before** the forward migration. Dual authorization (Rodney + Duke) plus a
verified backup within the preceding 60 minutes.

---

# DP-DIR-006 — Forensic Audit Log *(STAGED)*

**Closes:** `DP-FIND-10`, `-05` · **Blocked on:** `DP-DIR-002` E-5, E-7

> 🔴 **NOT WRITEABLE YET — and the scope is bimodal.**
>
> **If E-5 locates a hash-chained trigger:** this is verification and extension.
> Days.
>
> **If E-5 returns nothing:** no forensic audit log exists and this is a
> build-from-zero project. Weeks.
>
> These are not the same directive. Writing one before E-5 runs means writing
> the wrong one.

**Architecture once unblocked** — `DAT-001` §5.3:

| Property | Requirement |
|---|---|
| Schema | `audit`, **not exposed to PostgREST** |
| Write path | Unconditional `AFTER` triggers — cannot be bypassed by the app layer |
| Mutability | Append-only. **No UPDATE policy, no DELETE policy, for any role.** |
| Integrity | SHA-256 hash chain, each row hashing its content plus the prior row's hash |
| Read path | Tier 1 only, `SECURITY DEFINER` with pinned `search_path` |

**Minimum coverage:** every write to `tasks`, `profiles`, `invoices`, `expenses`,
`project_budgets`; **every `profiles.tier` change without exception**; every auth
event; every Executive Vault access.

---

# DP-DIR-007 — Telemetry & Tripwires *(STAGED)*

**Closes:** `DP-FIND-08`, `-09` — and unblocks `DP-FIND-23`
**Blocked on:** `DP-DIR-006`

**Scope once unblocked** — `DAT-001` §5.2, §5.4:

1. Scheduled export of `auth_logs`, `postgres_logs`, `edge_logs` to durable WORM storage. **12-month retention floor.** A failed export is a SEV-2.
2. **30-day baseline before a single tripwire is armed.** An alert without a baseline is noise (`DAT-001` §5.4).
3. Arm `TW-01` → `TW-10` (`EXEC-001` §2.1). **`TW-01` — the automated daily R-05 probe — is first.**
4. Quarterly restore-and-query verification under audit `A-6`.

> **This directive is what lets Nadia stop using the `DP-FIND-23` constrained
> phrasing.** Detection coverage is not only a forensic control — it is the
> precondition for being able to reassure a client honestly.

---

# DP-DIR-008 — Execution Contract Enforcement

**Closes:** `DP-FIND-06` · **Duration:** ~1 hour · **Risk:** None
**Depends on:** nothing. **Run on day 1 alongside `DIR-001` and `DIR-003`.**

## 1. Objective

Automate the Execution Contract locally. Manual discipline decays, and this
repository has **no test runner** — `tsc` and `eslint` are the entire automated
safety net.

## 2. In Scope

- `.husky/pre-push` (or `.git/hooks/pre-push`, `chmod +x`) — `ENG-001` §3.2
- `.github/workflows/execution-contract.yml` — Stages 0–5, `ENG-001` §4.2
- Branch protection on `main` — `ENG-001` §2.1

## 3. Out of Scope

- ❌ No `package.json` changes — **no Husky dependency.** Use a plain git hook.
- ❌ No new lint rules — `DSN-001` §11.1 design gate is a separate sprint
- ❌ No changes to existing `eslint-config-next` behaviour

## 4. Acceptance Criteria

- [ ] Pre-push hook blocks a push with a deliberate type error
- [ ] Hook blocks a push with a deliberate lint error
- [ ] CI Stage 3 catches a planted JWT-shaped literal
- [ ] CI Stage 4 catches a planted `DROP SCHEMA` outside `_staged/`
- [ ] `main` rejects a direct push and a force push
- [ ] Required checks: `typecheck`, `lint`, `build`

---

# Sequencing

| Day | Parallel track A | Parallel track B |
|---|---|---|
| **1** | `DP-DIR-001` — quarantine (10 min) | `DP-DIR-008` — hook + CI |
| **1** | `DP-DIR-002` — schema truth pass | `DP-DIR-003` — Vault predicate |
| **2** | **Write** `DIR-004`, `-005`, `-006` against E-1 → E-10 | Stage 2 architect review of each |
| **3–4** | `DP-DIR-004` — status enum | — |
| **4–5** | `DP-DIR-005` — RLS symmetry | — |
| **5+** | `DP-DIR-006` — audit log *(duration set by E-5)* | — |
| **After** | `DP-DIR-007` — telemetry + tripwires | — |
| **Final** | Go-live gate | — |

> **Day 1 is four directives, one of which takes ten minutes and removes the
> single most dangerous file in the repository.** `DP-DIR-001` should not wait
> for this sprint to be authorized in full.

## Stage 2 Handoff

Each directive above goes to architect review before any IDE agent sees it.
Interrogation targets:

1. Does every precondition have a **verifiable** proof method, or does one rest on assumption?
2. Is the out-of-scope list exhaustive enough that an agent cannot reasonably wander?
3. Does any acceptance criterion require a judgement call an agent would have to make alone?
4. Which Stop-Loss condition is most likely to fire, and is the halt path stated?

---

## Document Control

| Rev | Date | Author | Change |
|---|---|---|---|
| 1.0 | 2026-08-03 | Operations Architecture | Initial issue. Sequences seven criticals into eight directives. `DIR-001`, `-002`, `-003`, `-008` fully specified; `DIR-004` → `-007` deliberately staged pending `DIR-002` evidence. |

---

*Digital Point — Scope from evidence, not from intent.*
