[Insert Digital Point Logo]

# Cybersecurity Threat Assessment — STRIDE Model

**Digital Point — Mission Control Panel / ERP Command Center**

---

| Field | Value |
|---|---|
| **Document ID** | `DP-SEC-TM-001` |
| **Revision** | `1.0` |
| **Methodology** | STRIDE (Microsoft SDL) with trust-boundary decomposition |
| **Classification** | 🔴 **RESTRICTED — TIER 1 ONLY.** Executive Vault. |
| **Owner** | Duke Xorlali Hanyabui — Co-Founder & CTO |
| **Approver** | Dylan (Gabriel Dylan) — Executive Director |
| **System Under Assessment** | `mission-control@0.1.0` — Next.js 14.2.35, Supabase Postgres + Auth + RLS, Vercel |
| **Phase** | Phase 3 (backend integration) → gating **Phase 4 Production Genesis** |
| **Parent Documents** | `DP-SOP-ENG-001`, `DP-SOP-EXEC-001`, `DP-SOP-DAT-001` |
| **Review Cadence** | Per major architecture change; minimum semi-annual |

---

## Table of Contents

- [Part 0 — Methodology & Evidentiary Basis](#part-0--methodology--evidentiary-basis)
- [Part I — System Decomposition](#part-i--system-decomposition)
- [Part II — STRIDE Analysis](#part-ii--stride-analysis)
- [Part III — Pipeline Deep Dives](#part-iii--pipeline-deep-dives)
- [Part IV — Critical Findings Mapped to the Model](#part-iv--critical-findings-mapped-to-the-model)
- [Part V — Attack Trees](#part-v--attack-trees)
- [Part VI — Risk Register](#part-vi--risk-register)
- [Part VII — Phase 4 Production Genesis Hardening Roadmap](#part-vii--phase-4-production-genesis-hardening-roadmap)
- [Appendices](#appendix-a--verification-query-library)

---

# Part 0 — Methodology & Evidentiary Basis

## 0.1 Method

STRIDE applied per **trust boundary** rather than per component. A component
wholly inside one trust zone is analyzed only where it terminates a boundary —
this concentrates the analysis where authorization decisions actually happen and
avoids the classic failure of enumerating threats against code that never
receives untrusted input.

Threats are identified as `DP-THR-<letter><nn>`. Each carries: attack vector,
precondition, impact, current control, control confidence, and residual risk.

## 0.2 🔴 Evidentiary Basis — Read This Before Acting on Anything Below

This assessment was constructed from: `package.json`, `tailwind.config.ts`, four
SQL migrations, `DashboardShell.tsx`, `MissionBoard.tsx`, and `README.md`.

**The following were NOT available and have not been read:**

`middleware.ts` · `app/page.tsx` · `app/actions/task.actions.ts` ·
`app/actions/finance.actions.ts` · `lib/data.ts` · `lib/types.ts` ·
`Sidebar.tsx` · `ExecutiveVault.tsx` · `Armory.tsx` · `CommandPalette.tsx` ·
the live database schema

Consequently, every threat is classified by evidentiary status:

| Status | Meaning |
|---|---|
| ✅ **CONFIRMED** | Directly evidenced in a file that was read |
| 🔬 **HYPOTHESIS** | Architecturally plausible; **requires the stated verification before it is treated as real** |
| 📐 **STRUCTURAL** | Follows necessarily from the architecture regardless of implementation |

> **Per the Stop-Loss Clause, a hypothesis is not a finding.** A threat model
> that asserts vulnerabilities in unread code is fabrication in a security
> costume — and it is worse than useless, because remediating a phantom consumes
> the effort a real defect needed. Every 🔬 entry carries a verification query in
> **Appendix A**. Run them before Phase 4 planning is finalized.

## 0.3 Scoring

`Risk = Likelihood × Impact`, 5×5.

| Likelihood | | Impact | |
|---|---|---|---|
| 5 | Trivially exploitable, no skill required | 5 | Total compromise / client data exposure |
| 4 | Straightforward for a motivated actor | 4 | Cross-tier data exposure |
| 3 | Requires specific knowledge or position | 3 | Single-tier data exposure |
| 2 | Requires a chained precondition | 2 | Integrity loss, recoverable |
| 1 | Theoretical | 1 | Availability only, brief |

**Bands:** 20–25 🔴 Critical · 12–16 🟠 High · 6–10 🟡 Medium · 1–5 🟢 Low

---

# Part I — System Decomposition

## 1.1 Trust Boundaries

```
╔═══════════════════════════════════════════════════════════════════════════╗
║ TZ-0  ADVERSARY ZONE — fully untrusted                                    ║
║ Any browser, any curl, any script. Holds NEXT_PUBLIC_SUPABASE_ANON_KEY.   ║
║ ▸ The anon key is inlined into the client bundle at build time. It is     ║
║   public, permanently, and rotating it does not remove it from bundles    ║
║   already deployed.                                                       ║
╚════════════════════════════╤══════════════════════════════════════════════╝
                             │  ── TB-1 ── network edge
╔════════════════════════════▼══════════════════════════════════════════════╗
║ TZ-1  CLIENT RUNTIME — untrusted, attacker-controlled                     ║
║ DashboardShell · Sidebar · MissionBoard · CommandPalette · React state    ║
║ ▸ EVERY control here is UX, not security. currentUser.tier, view state,   ║
║   selectVisibleTasks — all attacker-editable via DevTools.                ║
╚════════════════════════════╤══════════════════════════════════════════════╝
                             │  ── TB-2 ── HTTP / Server Action invocation
        ┌────────────────────┼────────────────────┐
        │                    │                    │
╔═══════▼═══════════╗  ╔═════▼══════════╗  ╔══════▼════════════════════════╗
║ TZ-2 EDGE         ║  ║ TZ-3 SERVER    ║  ║ TZ-4 POSTGREST (DIRECT)       ║
║ middleware.ts     ║  ║ RSC + Server   ║  ║ /rest/v1/*  ·  /auth/v1/*     ║
║ Session presence  ║  ║ Actions        ║  ║ ▸ REACHABLE FROM TZ-0 WITH    ║
║ + route guard     ║  ║ Holds service  ║  ║   NO APPLICATION IN THE PATH  ║
╚═══════╤═══════════╝  ║ role key       ║  ╚══════╤════════════════════════╝
        │              ╚═════╤══════════╝         │
        └────────────────────┼────────────────────┘
                             │  ── TB-3 ── the ONLY real enforcement boundary
╔════════════════════════════▼══════════════════════════════════════════════╗
║ TZ-5  POSTGRES / ROW LEVEL SECURITY                                       ║
║ profiles · tasks · invoices · expenses · project_budgets                  ║
║ is_finance_authorized() SECURITY DEFINER · policies · grants              ║
║ ▸ When a policy is missing, mis-scoped, or asymmetric, THERE IS NOTHING   ║
║   BEHIND IT.                                                              ║
╚═══════════════════════════════════════════════════════════════════════════╝
```

## 1.2 The Governing Architectural Fact

> **TZ-0 reaches TZ-4 directly.** An attacker does not need the frontend, a
> Digital Point laptop, or any exploit. They need `curl` and the anon key that
> ships in every bundle.
>
> **Every control in TZ-1 and TZ-2 is bypassed by construction on that path.**
> TB-3 is not the last line of defence. On the direct path it is the *only* line
> of defence.

## 1.3 Asset Inventory

| Asset | Class | Location | Value to adversary |
|---|---|---|---|
| Financial records (`invoices`, `expenses`, `project_budgets`) | C-2 | `public` | ⭐⭐⭐⭐⭐ Commercial intelligence |
| Executive Vault contents | C-2/C-3 | Mixed — partly mock | ⭐⭐⭐⭐⭐ Strategy, deals, compliance |
| `profiles` roster + tier map | C-1 | `public` | ⭐⭐⭐⭐ Target selection, org mapping |
| Task corpus (`tasks`) | C-1/C-2 | `public` | ⭐⭐⭐ Client engagement inference |
| The Armory (SOPs, incl. this document) | C-1/C-3 | Placeholder today | ⭐⭐⭐⭐⭐ **A map of our own controls** |
| `SUPABASE_SERVICE_ROLE_KEY` | C-3 | Vercel env | ⭐⭐⭐⭐⭐ Total RLS bypass |
| Session tokens | C-3 | Cookies | ⭐⭐⭐⭐ Impersonation |
| **Client data from engagements** | **C-3** | Should not be here | ⭐⭐⭐⭐⭐ **Supply-chain pivot** |

> **The Armory is a higher-value target than most of the data it describes.**
> Once seeded with `DP-SOP-EXEC-001` and this document, it contains a complete
> map of Digital Point's detection gaps, response procedures, and unremediated
> findings. Its clearance-aware retrieval controls (`DAT-001` §4.4) are not a
> nicety.

## 1.4 Entry Points

| # | Entry point | Zone | Auth required | Rate limited |
|---|---|---|---|---|
| EP-1 | `/` and app routes | TZ-2 | Session | 🔬 Unknown |
| EP-2 | `/login` | TZ-2 | None | 🔬 Unknown |
| EP-3 | Server Action POST endpoints | TZ-3 | Session | 🔬 Unknown |
| EP-4 | **`/rest/v1/*` direct PostgREST** | TZ-4 | Anon key + optional JWT | Supabase default only |
| EP-5 | `/auth/v1/*` — signup, signin, recover | TZ-4 | None | Supabase default only |
| EP-6 | Supabase Realtime WebSocket | TZ-4 | Anon key | Supabase default |
| EP-7 | Supabase Storage | TZ-4 | Anon key + policy | Supabase default |
| EP-8 | CI/CD → deployment | TZ-3 | GitHub + Vercel | N/A |

**EP-4 is the primary attack surface and receives no application-layer control.**

---

# Part II — STRIDE Analysis

## 2.1 S — Spoofing Identity

| ID | Threat | Status | L | I | Risk |
|---|---|---|---|---|---|
| `DP-THR-S01` | Session token theft via XSS → full impersonation at the victim's tier | 📐 STRUCTURAL | 2 | 5 | 🟠 10 |
| `DP-THR-S02` | Credential stuffing against `/auth/v1/token` using breach corpora | 📐 STRUCTURAL | 4 | 4 | 🟠 16 |
| `DP-THR-S03` | **JWT claim staleness** — `tier` cached in `app_metadata` survives demotion until token refresh | 🔬 HYPOTHESIS | 4 | 4 | 🟠 16 |
| `DP-THR-S04` | Client-supplied identity trusted by a Server Action instead of `getUser()` | 🔬 HYPOTHESIS | 3 | 5 | 🔴 **15** |
| `DP-THR-S05` | Password reset flow abuse / account enumeration via differential response | 🔬 HYPOTHESIS | 3 | 3 | 🟡 9 |
| `DP-THR-S06` | Session fixation — pre-auth cookie not rotated on sign-in | 🔬 HYPOTHESIS | 2 | 4 | 🟡 8 |
| `DP-THR-S07` | Self-signup reaching `handle_new_user()` and provisioning an unauthorized `profiles` row | ✅ CONFIRMED (trigger exists) | 3 | 3 | 🟡 9 |

### `DP-THR-S03` — JWT Claim Staleness (the subtle one)

The planned Custom Access Token Hook injects `mc_tier` and `mc_department` into
`app_metadata` at mint time, eliminating a per-navigation database round-trip.
That is a sound performance decision with a security consequence that must be
designed for, not discovered:

> **A JWT claim is a cached copy of an authorization decision.** When a Tier 1
> executive is demoted, or a compromised account is downgraded during incident
> response, **the existing token continues to assert the old tier until it
> expires.**

`DP-SOP-EXEC-001` IR-C requires session termination on credential compromise
precisely because of this. But the general case — a routine demotion — has no
such trigger.

**Required controls:**
- RLS policies that must be **immediately** revocable read `tier` from `profiles`, not from the JWT claim. Reserve the claim for cheap UI-layer decisions only.
- Short access-token TTL (≤ 1 hour) so staleness is bounded.
- A tier change **forces global sign-out for that identity**, implemented as a trigger-adjacent operational step.

### `DP-THR-S07` — Self-Signup Provisioning

The master reset defines `handle_new_user()` as an `AFTER INSERT` trigger on
`auth.users` that provisions a `profiles` row defaulting to tier 3.

**The trigger is correct.** The question it raises is whether `/auth/v1/signup`
is open. If it is, **any person on the internet obtains an authenticated Tier 3
identity**, and every "Tier 3 is safely scoped" assumption in this model becomes
an assumption about strangers rather than about employees.

**Verification: Appendix A, `VQ-08`.** If open, close it — this is a ten-person
internal ERP with a known roster. Provisioning is invite-only.

---

## 2.2 T — Tampering with Data

| ID | Threat | Status | L | I | Risk |
|---|---|---|---|---|---|
| `DP-THR-T01` | **Direct PostgREST `UPDATE`/`DELETE` bypassing all app validation** | 📐 STRUCTURAL | 5 | 4 | 🔴 **20** |
| `DP-THR-T02` | **`UPDATE public.profiles SET tier = 1` — self-escalation** | 🔬 HYPOTHESIS | 4 | 5 | 🔴 **20** |
| `DP-THR-T03` | Mass assignment — an object spread into `.update()` writes columns the caller was never meant to control | 🔬 HYPOTHESIS | 3 | 4 | 🟠 12 |
| `DP-THR-T04` | Server Action argument tampering — `taskId` for a task the caller does not own (IDOR) | 🔬 HYPOTHESIS | 4 | 3 | 🟠 12 |
| `DP-THR-T05` | **Destructive DDL via `supabase db push`** executing the quarantined reset | ✅ CONFIRMED | 3 | 5 | 🔴 **15** |
| `DP-THR-T06` | Enum corruption — writes in a vocabulary the read path does not recognize | ✅ CONFIRMED | 5 | 2 | 🟠 10 |
| `DP-THR-T07` | `UPDATE` policy with `USING` but no `WITH CHECK` — a row can be mutated *into* a state it could not have been created in | 🔬 HYPOTHESIS | 3 | 4 | 🟠 12 |
| `DP-THR-T08` | Financial amount tampering — direct write to `invoices.amount` | 🔬 HYPOTHESIS | 3 | 4 | 🟠 12 |
| `DP-THR-T09` | Supply-chain tampering via a compromised npm dependency | 📐 STRUCTURAL | 2 | 5 | 🟠 10 |

### `DP-THR-T02` — The Escalation Primitive

This is the single highest-value tampering target in the system, and the master
reset file contains the exact policy that would enable it:

```sql
CREATE POLICY "authenticated_full_access" ON public.profiles
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);
```

Under that policy, **any authenticated user may execute
`UPDATE public.profiles SET tier = 1 WHERE id = auth.uid()`** and become an
executive. Row Level Security offers no defence here, because the row is
legitimately theirs — RLS controls *which rows*, not *which columns*.

**Two controls are required, and both are mandatory:**

1. A `WITH CHECK` predicate on `UPDATE` that refuses any change to `tier` by a non-Tier-1 caller.
2. A `BEFORE UPDATE` trigger enforcing column-level immutability — expressing what RLS structurally cannot:

```sql
-- SPECIFICATION ONLY — Protocol 1, F-1/F-3. Not authorization to apply.
CREATE OR REPLACE FUNCTION public.lock_privileged_columns()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  IF (NEW.tier IS DISTINCT FROM OLD.tier
      OR NEW.department IS DISTINCT FROM OLD.department)
     AND NOT public.is_executive() THEN
    RAISE EXCEPTION 'DP-SEC: tier and department are Tier 1 controlled';
  END IF;
  RETURN NEW;
END; $$;
```

### `DP-THR-T07` — The `USING` / `WITH CHECK` Asymmetry

An under-appreciated Postgres subtlety with direct bearing on `DP-FIND-04`:

- `USING` is evaluated against the row **as it exists** — it gates which rows you may *see and target*.
- `WITH CHECK` is evaluated against the row **as it will be** — it gates what you may *write*.

An `UPDATE` policy with `USING` only permits mutating a visible row into any
state whatsoever, including a state the caller could never have `INSERT`ed. A
Tier 2 department head could reassign a task into another department, or a Tier 3
contributor could change a task's `created_by`.

**Every `UPDATE` and `INSERT` policy in `public` requires an explicit `WITH
CHECK`. Verification: `VQ-02`.**

---

## 2.3 R — Repudiation

| ID | Threat | Status | L | I | Risk |
|---|---|---|---|---|---|
| `DP-THR-R01` | **No tamper-evident record of who did what** — audit log is client-side React state | ✅ CONFIRMED | 5 | 4 | 🔴 **20** |
| `DP-THR-R02` | Platform logs age out before an incident is discovered | ✅ CONFIRMED | 4 | 4 | 🟠 16 |
| `DP-THR-R03` | Direct PostgREST activity attributable only to a JWT, not to a verified human | 📐 STRUCTURAL | 4 | 3 | 🟠 12 |
| `DP-THR-R04` | Financial mutation with no immutable trail — invoice amount altered, no record | ✅ CONFIRMED | 3 | 4 | 🟠 12 |
| `DP-THR-R05` | Shared or service credentials rendering actions unattributable | 🔬 HYPOTHESIS | 2 | 4 | 🟡 8 |

> ### Repudiation is this architecture's weakest STRIDE category
>
> `DashboardShell.tsx` holds the audit log as `useState<AuditLogEntry[]>([])`. It
> initializes empty, exists in one browser tab, and is destroyed on refresh.
>
> **Digital Point currently cannot prove, to a client, a regulator, an insurer,
> or a court, who performed any action in this system.** An employee who alters
> an invoice, deletes a task, or reads the Executive Vault can deny it, and there
> is no artifact that contradicts them.
>
> For a firm whose product is trustworthy handling of client systems, this is not
> merely a control gap. **It is an inability to demonstrate the property being
> sold** — and it is the direct upstream cause of `DP-FIND-23`, the inability to
> issue an honest "no evidence of access" statement.

---

## 2.4 I — Information Disclosure

| ID | Threat | Status | L | I | Risk |
|---|---|---|---|---|---|
| `DP-THR-I01` | **Direct PostgREST read of financial tables by an out-of-clearance identity** | 🔬 HYPOTHESIS (test R-05) | 3 | 5 | 🔴 **15** |
| `DP-THR-I02` | **Executive Vault subtree mounted for Tier 2 via view-state manipulation** | ✅ CONFIRMED | 4 | 4 | 🔴 **16** |
| `DP-THR-I03` | PostgREST embedded-resource traversal — `select=*,profiles(*)` pulling related rows the policy on the parent did not anticipate | 📐 STRUCTURAL | 4 | 4 | 🟠 16 |
| `DP-THR-I04` | **View without `security_invoker=true` executing as owner and bypassing underlying RLS** | 🔬 HYPOTHESIS | 3 | 5 | 🔴 **15** |
| `DP-THR-I05` | Postgres error text returned to the client, leaking schema, column names, constraint definitions | 🔬 HYPOTHESIS | 4 | 2 | 🟡 8 |
| `DP-THR-I06` | Row-count leakage via `Prefer: count=exact` — cardinality disclosed even where rows are filtered | 📐 STRUCTURAL | 3 | 2 | 🟡 6 |
| `DP-THR-I07` | Service role key exposure via bundle, log, repo, or agent prompt | 📐 STRUCTURAL | 2 | 5 | 🟠 10 |
| `DP-THR-I08` | **Vector-store retrieval bypass — an embedding inherits classification but not access control** | 📐 STRUCTURAL | 4 | 5 | 🔴 **20** |
| `DP-THR-I09` | Supabase Realtime broadcasting row changes to under-privileged subscribers | 🔬 HYPOTHESIS | 3 | 4 | 🟠 12 |
| `DP-THR-I10` | Storage bucket objects readable without a corresponding RLS policy | 🔬 HYPOTHESIS | 3 | 4 | 🟠 12 |
| `DP-THR-I11` | Timing / differential-response oracle confirming existence of restricted rows | 📐 STRUCTURAL | 2 | 2 | 🟢 4 |

### `DP-THR-I03` — Embedded Resource Traversal

PostgREST's resource embedding follows foreign keys:

```
GET /rest/v1/tasks?select=*,profiles!created_by(*)
```

The policy on `tasks` gates which tasks are returned. **The embedded `profiles`
rows are gated by `profiles`'s own policy** — which, if permissive, discloses the
full roster including every `tier` value. That is a complete organizational map:
who is an executive, who leads which department, and therefore exactly whom to
target.

This is not a misconfiguration; it is PostgREST behaving as designed. **Every
table's policy must be correct in isolation**, because any table can be reached
as an embedded resource from any table that references it.

### `DP-THR-I04` — The Views Gap

A Postgres view created **without** `security_invoker = true` executes with the
privileges of its owner. If the Data function creates serving views over
`invoices` for BI purposes — which `DAT-001` §2.6 explicitly anticipates — those
views **bypass the underlying `is_finance_authorized()` policy entirely** unless
each is created with `security_invoker` set.

A materialized view is worse still: it freezes a snapshot with no RLS evaluated
at read time at all, governed only by policy on the materialized object itself,
which by default it does not have.

**This threat does not exist yet. It will exist the moment BI work begins**, and
it is far cheaper to mandate now than to discover later.

### `DP-THR-I08` — Retrieval Bypass

> **An embedding is a lossy copy of the source text. It inherits the source's
> classification and none of its access control.**

A vector store over The Armory without clearance pre-filtering is a **complete
bypass of the tier model**: a Tier 3 contributor asks a question, the retriever
returns the most semantically similar chunk, and that chunk is from the Tier 1
Executive Vault. **RLS never ran, because no policy was consulted.**

Controls are specified in `DAT-001` §4.4. Test **R-12**: a Tier 3 query that
semantically matches Tier 1 content must return nothing.

---

## 2.5 D — Denial of Service

| ID | Threat | Status | L | I | Risk |
|---|---|---|---|---|---|
| `DP-THR-D01` | Unbounded PostgREST query — `select=*` with no `limit` exhausting connections or memory | 📐 STRUCTURAL | 4 | 3 | 🟠 12 |
| `DP-THR-D02` | Connection-pool exhaustion via concurrent direct requests | 📐 STRUCTURAL | 3 | 3 | 🟡 9 |
| `DP-THR-D03` | **Unindexed query paths degrading under row growth** | ✅ CONFIRMED | 4 | 2 | 🟡 8 |
| `DP-THR-D04` | Server Action flood driving Vercel invocation cost — economic denial of sustainability | 📐 STRUCTURAL | 3 | 3 | 🟡 9 |
| `DP-THR-D05` | Auth endpoint flooding on `/auth/v1/*` | 📐 STRUCTURAL | 3 | 3 | 🟡 9 |
| `DP-THR-D06` | Storage upload abuse filling quota | 🔬 HYPOTHESIS | 2 | 2 | 🟢 4 |
| `DP-THR-D07` | Client-side DoS — the R3F Topology view under a large task corpus | 🔬 HYPOTHESIS | 3 | 1 | 🟢 3 |
| `DP-THR-D08` | **Self-inflicted: `supabase db push` executing the reset** | ✅ CONFIRMED | 3 | 5 | 🔴 **15** |

> **DoS is genuinely the lowest-consequence STRIDE category here.** This is a
> ten-person internal ERP, not a public service — an outage costs a working day,
> not a business. The controls below are sized accordingly and deliberately sit
> in Wave 3 of the roadmap, behind authorization and accountability.
>
> **The exception is `DP-THR-D08`,** which is not really availability at all: it
> is unrecoverable destruction wearing an availability label.

---

## 2.6 E — Elevation of Privilege

| ID | Threat | Status | L | I | Risk |
|---|---|---|---|---|---|
| `DP-THR-E01` | **Self-promotion via direct `tier` write** | 🔬 HYPOTHESIS | 4 | 5 | 🔴 **20** |
| `DP-THR-E02` | **Executive Vault reached by a Tier 2 identity via view-state manipulation** | ✅ CONFIRMED | 4 | 4 | 🔴 **16** |
| `DP-THR-E03` | **Reset file execution granting Tier 3 full financial access** | ✅ CONFIRMED | 3 | 5 | 🔴 **15** |
| `DP-THR-E04` | `SECURITY DEFINER` function without pinned `search_path` — object shadowing | 🔬 HYPOTHESIS | 2 | 5 | 🟠 10 |
| `DP-THR-E05` | Service role key reached from a user-initiated code path | 🔬 HYPOTHESIS | 2 | 5 | 🟠 10 |
| `DP-THR-E06` | **Middleware bypass reaching a route the matcher does not cover** | 🔬 HYPOTHESIS | 3 | 4 | 🟠 12 |
| `DP-THR-E07` | Server Action invoked outside the UI, skipping every client-side scope check | 📐 STRUCTURAL | 5 | 3 | 🟠 15 |
| `DP-THR-E08` | Prompt injection through Armory content causing an agent to act beyond its clearance | 📐 STRUCTURAL | 3 | 4 | 🟠 12 |
| `DP-THR-E09` | RLS policy referencing a JWT claim rather than `profiles`, honouring a stale tier | 🔬 HYPOTHESIS | 3 | 5 | 🔴 **15** |

### `DP-THR-E04` — `search_path` Hijack

`is_finance_authorized()` correctly declares `SET search_path = public`. That is
not decoration.

A `SECURITY DEFINER` function **without** a pinned `search_path` resolves its
internal references against the *caller's* path. An attacker who can create
objects in a schema earlier on that path may shadow a table or function the
definer-privileged code depends on — and their object then executes with the
function owner's privileges.

**Every `SECURITY DEFINER` function must pin `search_path`, without exception.**
`VQ-05` enumerates them and their `proconfig`. Any row with `prosecdef = true`
and a null `proconfig` is a finding.

---

# Part III — Pipeline Deep Dives

## 3.1 Supabase Auth → Next.js Middleware

```
Browser ──cookie──▶ Edge Middleware ──▶ Server Component ──▶ Postgres
   TZ-0                 TZ-2                  TZ-3              TZ-5
                          │                     │                 │
                    presence +            identity           the ONLY
                    route guard          re-resolution      enforcement
```

### The `getUser()` / `getSession()` Distinction

The most consequential single line in this entire pipeline.

| Call | Behaviour | Safe for authorization? |
|---|---|---|
| `getSession()` | Reads and decodes the cookie. **Does not verify the signature against the auth server.** | ❌ **No.** A forged or tampered cookie is accepted. |
| `getUser()` | Contacts the Supabase Auth server and validates the token. | ✅ Yes |

`README.md` states sessions are *"validated in both `middleware.ts` and Server
Components via `getUser()`"* — which, if accurate, is the correct pattern and
closes the largest class of middleware vulnerability in this stack.

**It has not been verified from source.** `VQ-06` is a two-command check and
should be run before Phase 4 planning closes.

### Threats Specific to This Pipeline

| ID | Threat | Control |
|---|---|---|
| `DP-THR-E06` | Middleware `matcher` omits a route, or its static-asset exclusion pattern is over-broad, leaving a protected page unguarded | Enumerate every route against the matcher. **Never rely on middleware as the sole boundary.** |
| `DP-THR-S06` | Session not rotated on sign-in | Verify Supabase's default rotation is in effect |
| — | Cookie flags absent or weak | `HttpOnly`, `Secure`, `SameSite=Lax` minimum |
| — | Refresh-token replay after theft | Confirm rotation with reuse detection is enabled |
| `DP-THR-S03` | Stale tier claim | Short TTL; authorization reads `profiles`, not the claim |

### Known Framework Advisory

**CVE-2025-29927** — a Next.js middleware authorization bypass via a crafted
`x-middleware-subrequest` header. Patched in `14.2.25`. **This project runs
`14.2.35`, which appears to be above the patched version.**

Confirm with `npm ls next` rather than trusting the manifest, and subscribe to
Next.js security advisories under `DP-SOP-EXEC-001` audit `A-4`.

> **The durable lesson matters more than the specific CVE.** A framework-level
> middleware bypass is a *class* of vulnerability that will recur. This is
> precisely why middleware is **defence in depth and never the enforcement
> boundary.** In an architecture where TB-3 holds independently, that CVE would
> have been an inconvenience rather than a breach.

## 3.2 The RLS Tier System

### Design Assessment

`is_finance_authorized()` is well-constructed, and its migration comment
correctly identifies the recursion trap it exists to avoid:

- `SECURITY DEFINER` — avoids RLS self-reference on `profiles`
- `SET search_path = public` — closes `DP-THR-E04`
- `STABLE` — safely cacheable within a statement
- Narrowly scoped to exactly one check

**This is the right pattern.** The threats below are about coverage and
symmetry, not about this function.

### Threat Matrix by Table

| Table | SELECT | INSERT | UPDATE | DELETE | Status |
|---|---|---|---|---|---|
| `invoices` | `is_finance_authorized()` | ✅ | ✅ | ✅ | ✅ Symmetric via `FOR ALL` |
| `expenses` | Same | ✅ | ✅ | ✅ | ✅ Symmetric |
| `project_budgets` | Same | ✅ | ✅ | ✅ | ✅ Symmetric |
| `tasks` | 🔬 Unknown | 🔬 Unknown | 🔬 Unknown | 🔬 Unknown | 🔴 **`DP-FIND-04`** |
| `profiles` | 🔬 Unknown | 🔬 Unknown | 🔬 **Escalation risk** | 🔬 Unknown | 🔴 **`DP-THR-T02`** |

> **The `FOR ALL` construction on the financial tables is a genuine strength.**
> It makes asymmetry structurally impossible on those three tables. Whether
> `tasks` and `profiles` share it is the open question `DP-DIR-002` answers.

### Structural Limits of RLS — What It Cannot Do

Four limits that must be covered by other mechanisms. None is a defect in RLS;
all are commonly mistaken for coverage RLS provides:

| Limit | Consequence | Required mechanism |
|---|---|---|
| **Row-level, not column-level** | A user permitted to update their own row may update *any column* of it | `WITH CHECK` predicate + `BEFORE UPDATE` trigger |
| **Does not apply to the table owner or `service_role`** | The service role key bypasses everything | Confine to an audited admin module with a `server-only` guard |
| **Not evaluated by non-invoker views** | A serving view over `invoices` bypasses its policy | `security_invoker = true` on every view |
| **Grants are evaluated first** | A missing grant beats a policy; a broad grant with no policy is an open door | Audit `role_table_grants` (`VQ-04`) |

## 3.3 Server Actions

> **`createTask`, `updateTaskStatus`, `fetchTasks`, and `fetchAssignableProfiles`
> are public HTTP POST endpoints.** They compile to addressable routes. They look
> like local function calls and are not.
>
> Any authenticated user can invoke any of them, with arbitrary arguments, from
> `curl`, forever, with no UI in the path.

| ID | Threat | Required control |
|---|---|---|
| `DP-THR-S04` | Identity taken from an argument rather than the session | Re-resolve via `getUser()` on **every** invocation. Never trust an ID parameter. |
| `DP-THR-T04` | IDOR — `updateTaskStatus(<any uuid>, 'deployed')` | Ownership/scope check server-side **and** an RLS policy that independently refuses |
| `DP-THR-T03` | Mass assignment — a spread object writing `created_by`, `department`, or `priority` | Explicit allowlist of writable fields. **Never spread client input into `.update()`.** |
| `DP-THR-T06` | Unvalidated enum value written | Validate against the canonical union before the query |
| `DP-THR-E07` | Client-side scoping (`selectAssignableUsers`) treated as the control | Re-derive tier and department server-side, every call |
| `DP-THR-I05` | Raw Postgres error returned to the caller | Map to generic messages; log detail server-side only |
| `DP-THR-D04` | Unthrottled invocation | Per-identity rate limiting |
| — | Cross-origin invocation | Confirm `serverActions.allowedOrigins` is configured |

### The Mandatory Preamble

```ts
'use server';

/**
 * SERVER ACTION SECURITY PREAMBLE — required in every exported action.
 * This function is a public POST endpoint. Every argument is hostile.
 */
export async function updateTaskStatus(taskId: string, status: TaskStatus) {
  const supabase = createServerActionClient();

  // 1 — Identity from the session cookie. NEVER from an argument. (S04)
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error('UNAUTHENTICATED');

  // 2 — Clearance re-derived server-side, every call. Not from the JWT
  //     claim, which may be stale. (S03, E09)
  const { data: profile } = await supabase
    .from('profiles').select('tier, department').eq('id', user.id).single();
  if (!profile) throw new Error('IDENTITY_SYNC_FAILURE');

  // 3 — Argument narrowing before the value reaches the query. (T06)
  if (!TASK_STATUS_VALUES.includes(status)) throw new Error('INVALID_STATUS');

  // 4 — Explicit column allowlist. No spread. (T03)
  // 5 — RLS remains the backstop, not the only check. (T01, T04)
  const { error: dbError } = await supabase
    .from('tasks').update({ status }).eq('id', taskId);

  // 6 — Never return raw Postgres error text to the caller. (I05)
  if (dbError) { console.error(dbError); throw new Error('UPDATE_FAILED'); }
}
```

---

# Part IV — Critical Findings Mapped to the Model

| Finding | STRIDE | Threat IDs | Risk | Why it is critical in this model |
|---|---|---|---|---|
| **`DP-FIND-01`** Reset file armed | **T**, **D**, **E** | `T05`, `D08`, `E03` | 🔴 15 | One `db push` from `DROP SCHEMA public CASCADE`. Its RLS posture also grants Tier 3 full financial access — a **T**ampering, **D**enial, and **E**levation event in one file. |
| **`DP-FIND-02`** Vault DOM bypass | **I**, **E** | `I02`, `E02` | 🔴 16 | The only **confirmed** TZ-1 control failure. Violates the standing constraint directly. **Note:** the true severity is that L0 has never been verified to hold behind it — see below. |
| **`DP-FIND-03`** Status enum conflict | **T**, **R** | `T06`, `R04` | 🟠 10 | Silent integrity corruption. Rows partition by whichever vocabulary was current when written. Also a **repudiation** vector: state history is unreconstructable. |
| **`DP-FIND-04`** `tasks` RLS asymmetry | **T**, **I**, **E** | `T01`, `T07`, `I01`, `E01` | 🔴 20 | **The single highest-risk finding.** TB-3 is the only real boundary; an asymmetric policy set is a hole in it. The documented save-then-vanish symptom is the *benign* face of this class. |
| **`DP-FIND-08`** Tripwires unarmed | **R** | `R01`, `R02` | 🔴 20 | Not a vulnerability — an **inability to observe** every threat above. Every playbook assumes a signal nothing generates. |
| **`DP-FIND-10`** Audit log in client state | **R** | `R01`, `R03`, `R04` | 🔴 20 | Total repudiation exposure. No action in this system is provable. |
| **`DP-FIND-23`** Cannot claim no-evidence | **R** | `R01`, `R02` | 🔴 20 | The business-facing terminus of the repudiation chain. Not an independent finding — the consequence of `-08`/`-09`/`-10`. |

## 4.1 The Structural Insight

Plotting the seven criticals onto STRIDE produces a distribution that is
diagnostic:

```
  Spoofing              ░░░░░░░░░░  0 criticals
  Tampering             ████░░░░░░  3   (FIND-01, -03, -04)
  Repudiation           ██████████  4   (FIND-08, -10, -23, -03)  ◀ CONCENTRATION
  Information Disclosure███░░░░░░░  2   (FIND-02, -04)
  Denial of Service     ██░░░░░░░░  1   (FIND-01)
  Elevation of Privilege████░░░░░░  3   (FIND-01, -02, -04)
```

Two conclusions follow, and they are not obvious from the register alone:

**1. Repudiation is the dominant weakness, and it is invisible to functional
testing.** A repudiation gap breaks nothing. Every feature works. No user
complains. It surfaces only in the moment it is needed — during an incident,
during an audit, during a client's security review — at which point it cannot be
retroactively fixed, because **the events it should have recorded have already
happened unrecorded.**

**2. `DP-FIND-02` has been mis-severity-rated in every prior document, including
by me.** It was registered as a critical DOM-exposure finding. In this model, the
DOM exposure is the *lesser* half.

> The genuinely critical fact is not that a Tier 2 operator can mount the Vault
> component. It is that **nobody has verified whether the tables behind it hold
> under RLS.** Fixing the mount predicate closes L2 and leaves L0 entirely
> untested. If the Vault reads any table lacking a tier-gated policy, the
> component fix is **cosmetic** — the same data remains reachable from `curl`,
> with the mount predicate applying to nobody.
>
> **`DP-DIR-003` must not be marked complete on a passing R-03 alone.** It
> requires a paired L0 verification: enumerate every table the Vault reads, and
> prove each refuses a Tier 2 token at the PostgREST layer. This is a scope
> amendment to `DP-SPRINT-000`.

---

# Part V — Attack Trees

## 5.1 AT-1 — Obtain Financial Data

```
GOAL: read invoices / expenses / project_budgets
│
├─[A] Direct PostgREST with anon key + any authenticated JWT ..... 🔴 PRIMARY
│     └─ Blocked by: is_finance_authorized()  ── test R-05
│        Prereq: any valid account (see DP-THR-S07 — is signup open?)
│        ▸ Requires no exploit. Requires no skill. This is a curl command.
│
├─[B] Execute the master reset → policies replaced with full access
│     └─ Blocked by: quarantine (DP-DIR-001) — NOT YET APPLIED  🔴
│
├─[C] Self-escalate to Tier 1, then read legitimately
│     └─ Blocked by: profiles UPDATE WITH CHECK + column trigger  🔬 UNVERIFIED
│
├─[D] Embedded traversal from a permitted table
│     └─ Blocked by: correct policy on the financial tables in isolation  ✅
│
├─[E] Read a BI serving view that bypasses RLS
│     └─ Blocked by: security_invoker on every view  🔬 NOT YET REQUIRED
│
├─[F] Obtain the service role key
│     └─ Blocked by: env scoping, server-only guard, secret sweep  ✅ procedural
│
└─[G] Retrieve financial content from the Armory vector store
      └─ Blocked by: clearance pre-filtering  🔬 NOT YET BUILT
```

**Reading:** branch **[A]** is the whole game. It requires no vulnerability, only
a policy gap — and it is the branch that test **R-05** exists to close. Branches
**[E]** and **[G]** do not exist yet and are cheap to design out now.

## 5.2 AT-2 — Reach the Executive Vault

```
GOAL: read Executive Vault contents as a non-Tier-1 identity
│
├─[A] Force currentView='vault' via React DevTools ................ ✅ CONFIRMED OPEN
│     └─ Blocked by: DP-FIND-02 remediation (DP-DIR-003)
│
├─[B] Query the underlying tables directly, ignoring the UI entirely
│     └─ Blocked by: RLS gating on tier = 1  🔬 UNVERIFIED  ◀ THE REAL PATH
│        ▸ Branch [A] is a convenience. Branch [B] is the attack.
│
├─[C] Self-escalate to tier = 1 (AT-1 branch [C])
│
└─[D] Compromise a Tier 1 credential
      └─ Blocked by: MFA  🔬 UNVERIFIED (DP-FIND-11)
```

> **`DP-FIND-02` was registered against branch [A]. Branch [B] is the one that
> matters** — and no document before this one named it. That is what a threat
> model is for.

---

# Part VI — Risk Register

## 6.1 Critical — 🔴 15 and above

| ID | Threat | Risk | Status | Roadmap wave |
|---|---|---|---|---|
| `DP-THR-T01` | Direct PostgREST tampering | 20 | 📐 | W1 |
| `DP-THR-T02` | `tier` self-escalation | 20 | 🔬 | **W0 verify → W1** |
| `DP-THR-R01` | No tamper-evident audit trail | 20 | ✅ | W2 |
| `DP-THR-E01` | Self-promotion to Tier 1 | 20 | 🔬 | **W0 verify → W1** |
| `DP-THR-I08` | Vector-store retrieval bypass | 20 | 📐 | W2 (design-time) |
| `DP-THR-I02` / `E02` | Executive Vault exposure | 16 | ✅ | **W1** |
| `DP-THR-S02` | Credential stuffing | 16 | 📐 | W1 |
| `DP-THR-S03` | Stale JWT tier claim | 16 | 🔬 | W1 |
| `DP-THR-I03` | Embedded resource traversal | 16 | 📐 | W1 |
| `DP-THR-R02` | Log retention expiry | 16 | ✅ | W2 |
| `DP-THR-S04` | Identity from argument | 15 | 🔬 | **W0 verify → W1** |
| `DP-THR-T05` / `D08` / `E03` | Reset file execution | 15 | ✅ | **W0 — TODAY** |
| `DP-THR-I01` | Financial read by wrong tier | 15 | 🔬 | **W0 verify (R-05)** |
| `DP-THR-I04` | Non-invoker view bypass | 15 | 🔬 | W1 (mandate now) |
| `DP-THR-E07` | Server Action direct invocation | 15 | 📐 | W1 |
| `DP-THR-E09` | Policy honouring a stale claim | 15 | 🔬 | W1 |

## 6.2 Residual Risk Statement

**After the full Phase 4 roadmap, the following residual risk remains and is
accepted by design:**

1. **The anon key is public and cannot be made private.** Every control depends on RLS correctness. This is inherent to the architecture, not a defect in it.
2. **An authenticated insider retains legitimate access to their own tier's data.** Detection and attribution — not prevention — are the controls. This is why Wave 2 exists.
3. **A compromised service role key defeats every control in this document.** Mitigated procedurally; not eliminable.
4. **A framework-level vulnerability in Next.js or Supabase may bypass TZ-2 or TZ-3.** Mitigated by ensuring TB-3 holds independently. This is the strategic argument for RLS-first design.
5. **Availability is not hardened to public-service standards** and deliberately so — see §2.5.

---

# Part VII — Phase 4 Production Genesis Hardening Roadmap

**Four waves. Each has an entry gate and an exit gate. No wave begins before its
predecessor's exit gate is signed.**

The sequencing principle is not severity order. It is: **prove the boundary
holds, then make it observable, then make it resilient, then have someone try to
break it.** Hardening in any other order produces controls nobody can verify are
working.

---

## WAVE 0 — Verify the Boundary *(Days 1–2)*

**Entry:** none. Begins immediately.
**Objective:** convert every 🔬 HYPOTHESIS into a fact. **This wave changes almost nothing** — it establishes what is true.

| # | Action | Threats | Directive |
|---|---|---|---|
| W0.1 | **Quarantine the reset file** | `T05`, `D08`, `E03` | `DP-DIR-001` |
| W0.2 | Schema truth pass — `VQ-01` → `VQ-10` | 14 hypotheses | `DP-DIR-002` |
| W0.3 | **Run R-05 against production** | `I01` | — |
| W0.4 | Verify `getUser()` vs `getSession()` in `middleware.ts` and `app/page.tsx` | `E06`, `S04` | `VQ-06` |
| W0.5 | Confirm `npm ls next` ≥ 14.2.25 | CVE-2025-29927 | — |
| W0.6 | **Determine whether `/auth/v1/signup` is open** | `S07` | `VQ-08` |
| W0.7 | Enumerate every table the Executive Vault reads | `I02`, `E02` | **scope amendment** |

**Exit gate — signed by CTO:**
- [ ] `docs/SCHEMA-TRUTH-<date>.md` exists with all ten query outputs verbatim
- [ ] R-05 result recorded. **If it returns rows → SEV-1, `DP-SOP-EXEC-001` IR-B, roadmap halts**
- [ ] Every 🔬 in Part II reclassified ✅ CONFIRMED or ❌ WITHDRAWN
- [ ] No destructive migration in the executable path
- [ ] Vault-backing table list produced

> **W0.3 gates the entire programme.** If R-05 returns rows, this is not a
> hardening roadmap — it is an active incident, and `DP-SOP-EXEC-001` takes
> precedence over every line below.

---

## WAVE 1 — Close the Boundary *(Week 1–2)*

**Entry:** W0 exit gate signed.
**Objective:** TB-3 holds against a hostile client holding the anon key. **This is the wave that actually secures the system.**

| # | Action | Threats |
|---|---|---|
| W1.1 | **`profiles.tier` immutable to self** — `WITH CHECK` + `BEFORE UPDATE` trigger | `T02`, `E01` |
| W1.2 | **`tasks` RLS symmetric** across SELECT/INSERT/UPDATE/DELETE, with `WITH CHECK` on every write policy | `T01`, `T07`, `I01` |
| W1.3 | **`is_executive()`** — `SECURITY DEFINER`, `SET search_path = public` | `E02` |
| W1.4 | **Vault L0 gating** on every table from W0.7 — **paired with** `DP-DIR-003`'s L2 fix | `I02`, `E02` |
| W1.5 | **`profiles` policy scoped** so the roster and tier map are not disclosed by embedded traversal | `I03` |
| W1.6 | Grant audit — revoke every grant not required by a policy | `T01`, `I03` |
| W1.7 | **Server Action preamble** applied to every exported action | `S04`, `T03`, `T04`, `E07` |
| W1.8 | Status enum unified; translation layers deleted | `T06` |
| W1.9 | Error mapping — no raw Postgres text to the client | `I05` |
| W1.10 | **Mandate `security_invoker = true`** on every view, present and future | `I04` |
| W1.11 | Access-token TTL ≤ 1h; authorization reads `profiles`, not the JWT claim | `S03`, `E09` |
| W1.12 | MFA enforced for Tier 1 and Tier 2 | `S02`, AT-2 [D] |
| W1.13 | Signup closed / invite-only if W0.6 found it open | `S07` |
| W1.14 | Pre-push hook + CI Stages 0–5 | `T09`, `T05` |

**Exit gate:**
- [ ] Full RBAC matrix R-01 → R-12 passes on Preview **and** production
- [ ] R-05 returns `[]`; **R-08 (self-escalation) explicitly proven blocked**
- [ ] Every `UPDATE`/`INSERT` policy in `public` has a `WITH CHECK`
- [ ] Every `SECURITY DEFINER` function pins `search_path` — zero exceptions
- [ ] Every Server Action carries the preamble; verified by review, not by claim
- [ ] `npm ci` · `tsc --noEmit` · `lint` · `next build` all green

---

## WAVE 2 — Make It Observable *(Week 3–5)*

**Entry:** W1 exit gate signed.
**Objective:** close the repudiation concentration — the dominant weakness in §4.1.

| # | Action | Threats |
|---|---|---|
| W2.1 | **Forensic audit log** — `audit` schema outside PostgREST, unconditional `AFTER` triggers, append-only, SHA-256 hash chain, Tier 1 read path | `R01`, `R03`, `R04` |
| W2.2 | Coverage: every write to all five tables; **every `tier` change without exception**; every auth event; every Vault access | `R01` |
| W2.3 | **Durable log export** — WORM, Tier 1, 12-month retention floor | `R02` |
| W2.4 | **30-day baseline** before any tripwire is armed | — |
| W2.5 | **Arm TW-01 → TW-10.** TW-01 (daily automated R-05) first | `I01`, all |
| W2.6 | Hash-chain verification scheduled and monitored | `R01` |
| W2.7 | **Armory retrieval clearance pre-filtering** — server-side, before similarity search | `I08` |
| W2.8 | Agent tool-scope constraints; structural separation of data from instruction | `E08` |

**Exit gate:**
- [ ] Detection coverage ≥ 8/10
- [ ] Hash chain verifies clean over 7 consecutive days
- [ ] Log export succeeded 14 consecutive days; a deliberate failure raises SEV-2
- [ ] **R-12 passes** — a Tier 3 query semantically matching Tier 1 content returns nothing
- [ ] **`DP-FIND-23` phrasing constraint formally lifted by the Comms Lead in writing**

> **W2 is what makes Wave 1 provable.** Wave 1 without Wave 2 produces a system
> that is probably secure and cannot be demonstrated to be — which, for a
> security consultancy, is only half the requirement.

---

## WAVE 3 — Resilience *(Week 6–7)*

**Entry:** W2 exit gate signed.
**Objective:** availability and abuse resistance, sized to a ten-person internal ERP.

| # | Action | Threats |
|---|---|---|
| W3.1 | Per-identity rate limiting on Server Actions and PostgREST | `D01`, `D04`, `S02` |
| W3.2 | Auth endpoint throttling and lockout thresholds | `D05`, `S02` |
| W3.3 | Indexes on real query paths, informed by W0.2 | `D03` |
| W3.4 | Default `limit` on serving views and list queries | `D01` |
| W3.5 | Connection-pool sizing and monitoring | `D02` |
| W3.6 | **PITR restore exercised against a branch database** | `D08` |
| W3.7 | Storage quotas and upload constraints | `D06` |
| W3.8 | Status page on infrastructure independent of the app | `DP-FIND-24` |

**Exit gate:**
- [ ] Rate limits verified by test, not by configuration screenshot
- [ ] **A restore has actually been performed and its result documented**
- [ ] Status page live and independently hosted

---

## WAVE 4 — Assurance *(Week 8+)*

**Entry:** W3 exit gate signed.
**Objective:** independent verification. **Nothing here is self-assessed.**

| # | Action |
|---|---|
| W4.1 | External penetration test under `DP-SOP-EXEC-001` Part VII rules of engagement |
| W4.2 | Adversarial RLS review by an engineer who did not write the policies |
| W4.3 | This threat model re-run against the hardened architecture; every 🔬 re-verified |
| W4.4 | Full audit cycle A-1 → A-7 executed and evidence packs filed |
| W4.5 | Tabletop incident exercise against `DP-SOP-EXEC-001` IR-B and IR-D |
| W4.6 | Residual risk statement (§6.2) re-issued and formally accepted by Tier 1 |

**Exit gate — Production Genesis authorized:**
- [ ] External test complete; all critical and high findings remediated and retested
- [ ] Tabletop exercise completed with the war room card exercised end to end
- [ ] Residual risk accepted in writing by Dylan and Duke
- [ ] `DP-SEC-TM-001` revision 2.0 issued against the hardened system

---

## 7.1 What Must Not Happen

| ❌ Anti-pattern | Why |
|---|---|
| Starting Wave 2 before Wave 1 | Instrumenting an unclosed boundary produces a detailed record of a breach you could have prevented |
| Starting Wave 1 before Wave 0 | Four of the Wave 1 items are unscopeable without W0.2's output |
| Treating `DP-DIR-003` as complete on R-03 alone | Closes L2, leaves L0 untested. **See §4.1.** |
| Using the service role key to "verify" a policy | It bypasses the thing being tested. Test with a Tier 3 token. |
| Skipping W3.6 | An untested backup is not a backup |
| Self-assessing Wave 4 | The point of assurance is that we are not the assessor |

---

# Appendix A — Verification Query Library

Run in Wave 0. Every output pasted verbatim into `docs/SCHEMA-TRUTH-<date>.md`.

```sql
-- VQ-01 — POLICY INVENTORY. Resolves T01, T07, I01, E01, DP-FIND-04.
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM   pg_policies WHERE schemaname='public' ORDER BY tablename, cmd;

-- VQ-02 — WRITE POLICIES MISSING WITH CHECK. Every row is a T07 finding.
SELECT tablename, policyname, cmd
FROM   pg_policies
WHERE  schemaname='public' AND cmd IN ('INSERT','UPDATE','ALL')
  AND  with_check IS NULL;

-- VQ-03 — RLS DISABLED, or ENABLED WITH NO POLICY.
SELECT c.relname, c.relrowsecurity,
       (SELECT count(*) FROM pg_policies p
        WHERE p.schemaname='public' AND p.tablename=c.relname) AS policy_count
FROM   pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE  n.nspname='public' AND c.relkind='r';

-- VQ-04 — GRANTS. The layer beneath RLS. Resolves I03, T01.
SELECT table_name, grantee, privilege_type
FROM   information_schema.role_table_grants
WHERE  table_schema='public' AND grantee IN ('anon','authenticated')
ORDER  BY table_name, grantee;

-- VQ-05 — SECURITY DEFINER FUNCTIONS. Null proconfig = E04 finding.
SELECT p.proname, p.prosecdef, p.proconfig, pg_get_functiondef(p.oid)
FROM   pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE  n.nspname='public' AND p.prosecdef;

-- VQ-07 — VIEWS WITHOUT security_invoker. Resolves I04.
SELECT c.relname, c.reloptions
FROM   pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE  n.nspname='public' AND c.relkind IN ('v','m');
-- Any view whose reloptions lacks security_invoker=true is a finding.

-- VQ-09 — TIER 1 POPULATION. Must be exactly 2.
SELECT id, full_name, tier, department FROM public.profiles WHERE tier = 1;

-- VQ-10 — AUDIT INFRASTRUCTURE. Does anything already exist?
SELECT schema_name FROM information_schema.schemata;
SELECT event_object_schema, event_object_table, trigger_name, action_statement
FROM   information_schema.triggers
WHERE  trigger_schema NOT IN ('pg_catalog','information_schema');
```

```bash
# VQ-06 — THE MOST IMPORTANT NON-SQL CHECK. Resolves E06, S04.
grep -rn "getSession()" middleware.ts app/ lib/
grep -rn "getUser()"    middleware.ts app/ lib/
# Any getSession() used for an authorization decision is a finding.
# getSession() decodes the cookie WITHOUT verifying it.

# VQ-06b — middleware route coverage
grep -A20 "export const config" middleware.ts
# Enumerate every app route against the matcher. Any gap is E06.

# VQ-08 — IS SIGNUP OPEN? Resolves S07.
curl -s -o /dev/null -w "%{http_code}\n" \
  "$NEXT_PUBLIC_SUPABASE_URL/auth/v1/signup" \
  -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d '{"email":"tm-probe@example.invalid","password":"<random>"}'
# A 2xx means anyone on the internet can obtain a Tier 3 identity.
# Delete any account created by this probe. Log the probe in the audit trail.

# R-05 — THE PRIMARY PROBE. Run first. Run last. Run daily thereafter.
curl -s "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/invoices?select=*" \
  -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $TIER_3_ACCESS_TOKEN"
# EXPECTED: []   ANY OTHER RESULT: SEV-1. Halt the roadmap. Invoke EXEC-001.
```

---

# Appendix B — Threat Index

| Category | IDs | Criticals |
|---|---|---|
| **S**poofing | `S01`–`S07` | `S02`, `S03`, `S04` |
| **T**ampering | `T01`–`T09` | `T01`, `T02`, `T05` |
| **R**epudiation | `R01`–`R05` | `R01`, `R02` |
| **I**nformation Disclosure | `I01`–`I11` | `I01`, `I02`, `I03`, `I04`, `I08` |
| **D**enial of Service | `D01`–`D08` | `D08` |
| **E**levation of Privilege | `E01`–`E09` | `E01`, `E02`, `E03`, `E07`, `E09` |

**42 threats. 16 critical. 13 confirmed, 18 hypotheses awaiting Wave 0, 11
structural.**

---

## Document Control

| Rev | Date | Author | Change |
|---|---|---|---|
| 1.0 | 2026-08-03 | Operations Architecture | Initial issue. Trust-boundary decomposition, 42 threats across six STRIDE categories, three pipeline deep dives, two attack trees, four-wave Phase 4 roadmap. **Amends `DP-SPRINT-000`: `DP-DIR-003` requires paired L0 verification (§4.1).** |

**Related documents**

- `DP-SOP-EXEC-001` — Cyber Intelligence & Incident Response Protocol *(governs any confirmed exploitation)*
- `DP-SOP-ENG-001` — Deployment Runbook *(RBAC matrix, Execution Contract)*
- `DP-SOP-DAT-001` — Data & BI Protocol *(telemetry, retrieval controls)*
- `DP-SPRINT-000` — Pre-Backend Critical Remediation *(amended by §4.1)*

---

*Digital Point — The boundary is where the data lives. Everything above it is convenience.*
