[Insert Digital Point Logo]

# Cybersecurity Threat Assessment — STRIDE Model

**Digital Point — Mission Control Panel / ERP Command Center**

---

| Field | Value |
|---|---|
| **Document ID** | `DP-SEC-TM-001` |
| **Revision** | **`2.0` — supersedes Rev 1.0 in full** |
| **Methodology** | STRIDE (Microsoft SDL) with trust-boundary decomposition |
| **Classification** | 🔴 **RESTRICTED — TIER 1 ONLY.** Executive Vault. |
| **Owner** | Duke Xorlali Hanyabui — Co-Founder & CTO |
| **Approver** | Dylan (Gabriel Dylan) — Executive Director |
| **System Under Assessment** | `mission-control@0.1.0` — Next.js 14.2.35, Supabase Postgres + Auth + RLS, Vercel |
| **Phase** | Phase 3 → gating **Phase 4 Production Genesis** |
| **New source read** | `middleware.ts` · `app/page.tsx` · `app/actions/task.actions.ts` |

---

# Revision 2.0 — What Changed

Rev 1.0 was constructed without the authorization pipeline source. Three files
have now been read in full. The picture changes materially in both directions.

## Withdrawn — the architecture is stronger than modelled

| Threat | Rev 1.0 status | Rev 2.0 |
|---|---|---|
| `DP-THR-S04` Identity taken from an argument | 🔬 Hypothesis, risk 15 | ❌ **WITHDRAWN.** All four Server Actions call `getUser()` first. Zero client-supplied identity anywhere. |
| Middleware using `getSession()` | 🔬 Hypothesis, high risk | ❌ **WITHDRAWN.** `middleware.ts` uses `getUser()`, and the code comment states the reason correctly. |
| `DP-THR-E06` Middleware matcher gap | 🔬 Hypothesis, risk 12 | ⬇️ **Largely resolved.** The matcher is broad by exclusion. One residual gap remains — `DP-FIND-26`. |
| `DP-THR-S03` Stale JWT tier claim | 🔬 Hypothesis, risk 16 | ⬇️ **Prospective only.** No Custom Access Token Hook exists in current code; tier is read from `profiles` on every path observed. Threat applies to the *planned* hook, not the shipped system. |

**Credit where the evidence supports it.** The session pipeline is correctly
built. `createServerClient` + explicit cookie handlers, `getUser()` at both the
edge and the Server Component, the Identity Sync Failure fallback that breaks the
307 loop, `created_by` derived server-side, and — notably —
`fetchAssignableProfiles` looking up the caller's own tier from their own row
rather than trusting a client flag. That last one is the pattern most teams get
wrong and this codebase got right.

## Added — ten new confirmed findings

The authorization *perimeter* is sound. **The problem is entirely inside it: the
Server Actions authenticate correctly and then authorize almost nothing**,
delegating every access decision to RLS policies that `DP-FIND-04` records as
unverified.

| ID | Finding | Risk |
|---|---|---|
| `DP-FIND-26` | `/api/socket*` excluded from middleware — unauthenticated route, over-broad prefix match | 🟠 12 |
| `DP-FIND-27` | Middleware redirect responses discard refreshed session cookies | 🟡 9 |
| `DP-FIND-28` | **`updateTaskStatus` writes an unvalidated arbitrary string to `tasks.status`** | 🔴 **16** |
| `DP-FIND-29` | **`updateTaskStatus` keyed on enumerable `display_id` — a ready-made IDOR primitive** | 🔴 **15** |
| `DP-FIND-30` | **`createTask` accepts a client-supplied `department`, minting `EX-` executive IDs** | 🔴 **15** |
| `DP-FIND-31` | `generateDisplayId` NaN fallback mints `DP-001`; the sequencer reads under caller RLS | 🟠 12 |
| `DP-FIND-32` | **`fetchAssignableProfiles` filters by the *task's* department, never the *caller's*** | 🔴 **15** |
| `DP-FIND-33` | Raw Postgres error text returned to the client from all four actions | 🟠 12 |
| `DP-FIND-34` | `fetchTasks` — unbounded `select('*')`, no `limit` | 🟡 8 |
| `DP-FIND-35` | Debug `console` statements logging user IDs in `page.tsx` | 🟢 4 |

## The root-cause finding

**§4.2 establishes, from code, that `createTask` and `updateTaskStatus` write
`tasks.status` in two different vocabularies.** This is the probable mechanical
cause of the README-documented *"tasks appearing to save but not reappearing
after a refresh."*

---

# Part I — System Decomposition (revised)

## 1.1 Trust Boundaries — Confirmed

```
╔═══════════════════════════════════════════════════════════════════════════╗
║ TZ-0  ADVERSARY ZONE — holds NEXT_PUBLIC_SUPABASE_ANON_KEY (public,       ║
║       permanently, inlined at build time)                                 ║
╚════════════════════════════╤══════════════════════════════════════════════╝
                             │ TB-1
╔════════════════════════════▼══════════════════════════════════════════════╗
║ TZ-1  CLIENT RUNTIME — DashboardShell receives currentUser INCLUDING      ║
║       tier. Editable in DevTools. Every control here is UX.               ║
╚════════════════════════════╤══════════════════════════════════════════════╝
                             │ TB-2
        ┌────────────────────┼─────────────────────┬──────────────────┐
        │                    │                     │                  │
╔═══════▼═══════════╗ ╔══════▼═══════════╗ ╔═══════▼════════╗ ╔═══════▼════╗
║ TZ-2 EDGE         ║ ║ TZ-3 SERVER      ║ ║ TZ-4 POSTGREST ║ ║ TZ-6       ║
║ middleware.ts     ║ ║ page.tsx +       ║ ║ /rest/v1/*     ║ ║ /api/socket║
║ ✅ getUser()      ║ ║ task.actions.ts  ║ ║ /auth/v1/*     ║ ║ 🔴 NO      ║
║ ✅ broad matcher  ║ ║ ✅ getUser() ×4  ║ ║ DIRECT FROM    ║ ║ MIDDLEWARE ║
║ 🔴 /api/socket    ║ ║ 🔴 authorizes    ║ ║ TZ-0           ║ ║ (FIND-26)  ║
║    excluded       ║ ║    almost nothing║ ╚═══════╤════════╝ ╚═══════╤════╝
╚═══════╤═══════════╝ ╚══════╤═══════════╝         │                  │
        └────────────────────┴─────────────────────┴──────────────────┘
                             │ TB-3 — the ONLY real enforcement boundary
╔════════════════════════════▼══════════════════════════════════════════════╗
║ TZ-5  POSTGRES / RLS — profiles · tasks · invoices · expenses ·           ║
║       project_budgets  ·  is_finance_authorized()                         ║
║ ▸ Every Server Action explicitly delegates authorization here.            ║
║ ▸ DP-FIND-04: nobody has verified it holds.                               ║
╚═══════════════════════════════════════════════════════════════════════════╝
```

## 1.2 The Governing Fact — now with code evidence

`task.actions.ts` states its architecture explicitly, twice:

> *"RLS on `public.tasks` is the sole enforcement point for whether this
> particular user is allowed to update this particular row — no manual
> ownership/department check is added here."*

> *"CRITICAL: no `.eq('department', ...)` / tier-based filtering here — RLS
> policies on `public.tasks` are the sole enforcement point for row visibility.
> Adding application-tier filtering on top would be redundant at best and a
> silent bypass risk at worst (masking a misconfigured policy instead of
> surfacing it)."*

> ### This reasoning is architecturally correct and operationally dangerous, simultaneously.
>
> **Correct:** application-layer filtering that duplicates RLS *does* mask
> misconfiguration. A frontend that hides rows an RLS policy would have returned
> makes a broken policy invisible until someone runs `curl`. The instinct is
> right and it is the same instinct that produced this codebase's honest empty
> states.
>
> **Dangerous:** the reasoning is only sound **once the policy has been
> verified**. Today it has not been. The application has deliberately removed its
> own safety net and placed all load on a boundary nobody has tested. Every
> Server Action is a direct, authenticated pipe to a table whose access control
> is an open finding.
>
> **The resolution is not to add application filtering.** It is `DP-DIR-002` and
> Wave 1 — verify and close the boundary the architecture already correctly
> chose to depend on. Until then, the delegation comment is a promissory note.

---

# Part II — STRIDE Analysis (revised)

## 2.1 S — Spoofing

| ID | Threat | Status | Risk |
|---|---|---|---|
| ~~`DP-THR-S04`~~ | ~~Identity from argument~~ | ❌ **WITHDRAWN** — all four actions call `getUser()` | — |
| `DP-THR-S01` | Session theft via XSS | 📐 Structural | 🟠 10 |
| `DP-THR-S02` | Credential stuffing on `/auth/v1/token` | 📐 Structural | 🟠 16 |
| `DP-THR-S03` | Stale JWT tier claim | ⬇️ **Prospective** — no hook in current code | 🟡 8 |
| `DP-THR-S07` | Open signup → stranger obtains Tier 3 | 🔬 **Still unverified — `VQ-08`** | 🟡 9 |
| **`DP-THR-S08`** | **Session churn from dropped refresh cookies on redirect** — `DP-FIND-27` | ✅ **CONFIRMED** | 🟡 9 |

### `DP-THR-S08` / `DP-FIND-27` — Dropped Refresh Cookies

`middleware.ts` builds `res` correctly and its `setAll` handler rebuilds it so
refreshed cookies land on the response. But both redirect branches return a
**different** response object:

```ts
if (!user && !req.nextUrl.pathname.startsWith('/login')) {
  const redirectUrl = req.nextUrl.clone();
  redirectUrl.pathname = '/login';
  return NextResponse.redirect(redirectUrl);   // ← `res` and its cookies discarded
}

if (user && req.nextUrl.pathname.startsWith('/login')) {
  const redirectUrl = req.nextUrl.clone();
  redirectUrl.pathname = '/';
  return NextResponse.redirect(redirectUrl);   // ← same
}
```

The second branch is the live one. A user with a valid session who hits `/login`
triggers `getUser()`, which may rotate the refresh token — and the rotated cookie
is then thrown away with `res`.

**Consequence:** the old refresh token is consumed server-side but never replaced
client-side. The next request presents a spent token. With refresh-token reuse
detection enabled (a Supabase default), that is indistinguishable from token
theft, and the session is revoked.

**Symptom profile:** intermittent, unexplained sign-outs concentrated around
`/login` navigation — the kind of bug that gets logged as flakiness for months.

**Remediation:**

```ts
const redirectRes = NextResponse.redirect(redirectUrl);
res.cookies.getAll().forEach(c => redirectRes.cookies.set(c));
return redirectRes;
```

---

## 2.2 T — Tampering

| ID | Threat | Status | Risk |
|---|---|---|---|
| `DP-THR-T01` | Direct PostgREST tampering | 📐 Structural | 🔴 20 |
| `DP-THR-T02` | `tier` self-escalation | 🔬 `VQ-01` | 🔴 20 |
| **`DP-THR-T06`** | **Arbitrary string written to `tasks.status`** | ✅ **CONFIRMED — `DP-FIND-28`** | 🔴 **16** |
| **`DP-THR-T04`** | **IDOR via enumerable `display_id`** | ✅ **CONFIRMED — `DP-FIND-29`** | 🔴 **15** |
| **`DP-THR-T10`** | **Executive ID namespace client-controlled** | ✅ **CONFIRMED — `DP-FIND-30`** | 🔴 **15** |
| **`DP-THR-T11`** | **Sequencer collision via NaN fallback and RLS-scoped read** | ✅ **CONFIRMED — `DP-FIND-31`** | 🟠 12 |
| `DP-THR-T05` | Reset file execution | ✅ Confirmed | 🔴 15 |
| `DP-THR-T07` | `USING` without `WITH CHECK` | 🔬 `VQ-02` | 🟠 12 |
| `DP-THR-T03` | Mass assignment | ❌ **WITHDRAWN for `tasks`** — both writes use explicit object literals, no spread | — |

### `DP-THR-T06` / `DP-FIND-28` — Unvalidated Status Write 🔴

```ts
export async function updateTaskStatus(displayId: string, newStatus: string) {
  // ...getUser() ✅...
  const { error } = await supabase
    .from('tasks')
    .update({ status: newStatus })     // ← `newStatus: string`. Never validated.
    .eq('display_id', displayId);
}
```

`newStatus` is typed `string`, not the `TaskStatus` union. **No validation exists
anywhere on this path.** It is a public POST endpoint, so the TypeScript type
would not constrain a `curl` caller even if it were narrowed.

Compounding this: `20260801234452_tasks_priority_patch.sql` deliberately and
correctly declined to add a `CHECK` constraint to `status` without live
verification. That was the right call under Stop-Loss. **The unintended
consequence is that there may be nothing at either layer rejecting an arbitrary
value.**

**Attack:** `updateTaskStatus('DP-001', '<arbitrary string>')` — the row's status
becomes a value neither `TASK_ROW_STATUS_MAP` nor the Kanban columns recognize.
The task disappears from every board view while remaining in the table. Iterate
over `DP-001` → `DP-NNN` and **every task in the system silently vanishes from
the UI with no error raised and no audit record** (`DP-FIND-10`).

**Remediation:** validate against the canonical union before the query, **and**
add the `CHECK` constraint once `DP-DIR-002` establishes the true vocabulary.
Both layers. Neither alone.

### `DP-THR-T04` / `DP-FIND-29` — The IDOR Primitive 🔴

The update is keyed on `display_id`, not the UUID primary key. The code comment
explains why — `Task.id` in the frontend *is* `display_id`, so callers pass it
straight through. Internally consistent, and a significant security downgrade.

| Key | Enumerable? | Attack cost |
|---|---|---|
| `id` (uuid v4) | ❌ No — 122 bits of entropy | Must first obtain the ID through a permitted read |
| `display_id` (`DP-001`) | ✅ **Trivially** | A `for` loop |

Sequential identifiers are excellent UX — `DSN-001` §9.1 is right that they are
the shared vocabulary of the company. **They are a poor authorization key.** The
two roles must be separated: display by `display_id`, mutate by `id`.

Two further defects on the same line:

- **No `.limit(1)`.** If `display_id` is not `UNIQUE` in the live schema — unconfirmed; the master reset declares it, but that file has never run — this updates **every** matching row.
- **No ownership or department check**, delegated entirely to `DP-FIND-04`.

### `DP-THR-T10` / `DP-FIND-30` — Client-Controlled Executive Namespace 🔴

```ts
const prefix = department === 'Executive Ops' ? 'EX-' : 'DP-';
```

`department` arrives in `CreateTaskInput` from the client. `createTask` performs
**no tier check whatsoever** before using it.

**Consequence:** any authenticated user — Tier 3 contributor, or a stranger if
`VQ-08` finds signup open — can call
`createTask({ title: '...', department: 'Executive Ops', priority: 'LOW' })` and
mint a task in the `EX-` sequence, the identifier namespace reserved for the
Executive Vault.

The blast radius depends on how the Vault scopes its board. If it filters on
`department === 'Executive Ops'`, **a Tier 3 user can inject content directly
into the Tier 1 executive work surface.** That is a write-side privilege
crossing, and it needs no exploit — just a POST with a string.

`department` is also otherwise unvalidated: any arbitrary string creates a task in
a department that does not exist, which then pollutes department-scoped queries
and the assignee picker.

### `DP-THR-T11` / `DP-FIND-31` — The Sequencer

`generateDisplayId` self-documents two known limits honestly: a non-atomic
read-then-increment race, and lexicographic rather than numeric ordering. Both
are correctly disclosed. **Two further defects are not disclosed:**

**1. NaN falls back to 1, not to a safe halt.**

```ts
const lastNumber = lastId ? parseInt(lastId.slice(prefix.length), 10) : 0;
const nextNumber = Number.isFinite(lastNumber) ? lastNumber + 1 : 1;
```

Digital Point logs defects as `DP-BUG-01`. If any such identifier ever lands in
`tasks.display_id`, then `.ilike('display_id', 'DP-%')` matches it, and
descending **lexicographic** order sorts `'DP-BUG-01'` above `'DP-010'` —
because `'B'` (0x42) exceeds `'0'` (0x30). Then `slice(3)` yields `'BUG-01'`,
`parseInt` yields `NaN`, and the fallback mints **`DP-001`** — colliding with the
oldest task in the system.

The same fallback fires on any malformed, imported, or manually-inserted
identifier. **A parse failure should raise, not reset the sequence to 1.**

**2. The sequencer reads under the caller's RLS.**

`generateDisplayId` queries `tasks` with the caller's own client. Once
`DP-FIND-04` is closed and `tasks` is properly scoped, **a Tier 3 contributor
will see only their own tasks** — so the "last" ID is the last one *visible to
them*, not the last in the table.

**The sequencer will then mint colliding IDs as a direct consequence of RLS
working correctly.** This is a latent defect that Wave 1 will *activate*. It must
be fixed in the same wave, not after.

> **This is `DP-BUG-02` — the `DP-588` regression against a live sequence at
> `DP-010` — with a plausible mechanism.** The correct fix is a Postgres sequence
> or a `BEFORE INSERT` trigger: atomic, RLS-independent, and total-ordering. Not
> an application-layer read-then-increment.

---

## 2.3 R — Repudiation

Unchanged from Rev 1.0, and **worse in light of the new code.**

| ID | Threat | Status | Risk |
|---|---|---|---|
| `DP-THR-R01` | No tamper-evident record of who did what | ✅ Confirmed | 🔴 20 |
| `DP-THR-R02` | Platform logs age out | ✅ Confirmed | 🟠 16 |
| `DP-THR-R04` | Financial and task mutation with no immutable trail | ✅ Confirmed | 🟠 12 |
| **`DP-THR-R06`** | **`DP-FIND-28` mass status corruption would leave no trace whatsoever** | ✅ **CONFIRMED** | 🔴 **20** |

> The `DP-FIND-28` attack — iterate `DP-001` → `DP-NNN`, write garbage status,
> every task vanishes from every board — produces **no error, no alert, and no
> record.** The only artifact is short-retention `edge_logs`, which `DP-FIND-09`
> confirms are not exported and will age out.
>
> Repudiation remains this architecture's dominant weakness, and the new source
> supplies a concrete, trivially-executed attack that exploits it perfectly.

---

## 2.4 I — Information Disclosure

| ID | Threat | Status | Risk |
|---|---|---|---|
| **`DP-THR-I12`** | **Cross-department roster enumeration via `fetchAssignableProfiles`** | ✅ **CONFIRMED — `DP-FIND-32`** | 🔴 **15** |
| **`DP-THR-I05`** | **Raw Postgres error text returned to the client** | ✅ **CONFIRMED — `DP-FIND-33`** | 🟠 12 |
| `DP-THR-I02` | Executive Vault subtree mounts for Tier 2 | ✅ Confirmed | 🔴 16 |
| `DP-THR-I01` | Financial read by wrong tier | 🔬 Test R-05 | 🔴 15 |
| `DP-THR-I03` | Embedded resource traversal | 📐 Structural | 🟠 16 |
| `DP-THR-I04` | Non-invoker view bypass | 🔬 `VQ-07` | 🔴 15 |
| `DP-THR-I08` | Vector-store retrieval bypass | 📐 Structural | 🔴 20 |
| **`DP-THR-I13`** | **Debug logging of user IDs** — `DP-FIND-35` | ✅ Confirmed | 🟢 4 |

### `DP-THR-I12` / `DP-FIND-32` — The Wrong Department 🔴

This function does the hard part correctly and then filters on the wrong value.

```ts
const { data: callerProfile } = await supabase
  .from('profiles').select('tier').eq('id', user.id).single<{ tier: number }>();

const isCallerExecutive = callerProfile?.tier === 1;   // ✅ server-derived,
                                                       //    fails closed if null

let query = supabase.from('profiles').select('id, full_name, department');

if (!isCallerExecutive) {
  query = query.eq('department', taskDepartment);      // 🔴 taskDepartment is
}                                                       //    CLIENT-SUPPLIED
```

**The caller's own `department` is fetched — and then never used.** The filter
applies the *task's* department, which arrives as a function argument from the
browser.

**Attack:** a Tier 3 contributor in Software calls
`fetchAssignableProfiles('Executive Ops')`, then `'Design'`, then `'Data'`, then
`'Comms & PR'`. Four calls return the complete company roster with names, UUIDs,
and department assignments.

The code's own comment states the intent precisely — *"which rows a Tier 2
department head may see is a real access boundary… must be enforced against the
verified caller identity, not a client-supplied flag."* The tier check honours
that. **The department filter does not.**

**Remediation:**

```ts
const { data: callerProfile } = await supabase
  .from('profiles').select('tier, department').eq('id', user.id)
  .single<{ tier: number; department: string | null }>();

if (!callerProfile) throw new Error('IDENTITY_SYNC_FAILURE');  // fail closed

if (callerProfile.tier !== 1) {
  // A non-executive may only ever see their OWN department, regardless of
  // which department the task under edit belongs to. taskDepartment is a
  // client-supplied hint about the task, never an authorization input.
  query = query.eq('department', callerProfile.department);
}
```

And — per the architecture's own doctrine — an RLS policy on `profiles` must
enforce the identical rule independently, because this endpoint is not the only
route to that table.

### `DP-THR-I05` / `DP-FIND-33` — Error Text as a Probing Oracle

All four actions return `{ error: error.message }` — raw PostgREST/Postgres text
straight to the caller.

| Leaked message | What the attacker learns |
|---|---|
| `new row violates row-level security policy for table "tasks"` | A policy exists and which operation it gated |
| `column tasks.foo does not exist` | Full column enumeration by iteration |
| `duplicate key value violates unique constraint "tasks_display_id_key"` | Constraint names, index topology |
| `new row for relation "tasks" violates check constraint "tasks_priority_check"` | The exact enum vocabulary |

This converts every Server Action into a **schema and policy discovery oracle**
— and does so under a valid session, so it is available to any insider and to
anyone who obtained an account.

`page.tsx` compounds it server-side with two debug statements
(`console.error("🚨 SUPABASE PROFILE FETCH ERROR:", error)` and
`console.log("⚠️ PROFILE IS NULL FOR USER ID:", user.id)`) which write user UUIDs
into Vercel runtime logs — a minor but real personal-data leak into a log store
with no defined retention (`DP-FIND-09`).

**Remediation:** map to generic client-facing codes. Log detail server-side only,
without identifiers.

---

## 2.5 D — Denial of Service

| ID | Threat | Status | Risk |
|---|---|---|---|
| `DP-THR-D08` | Reset file execution | ✅ Confirmed | 🔴 15 |
| **`DP-THR-D01`** | **`fetchTasks` unbounded `select('*')`, no `limit`** | ✅ **CONFIRMED — `DP-FIND-34`** | 🟡 8 |
| **`DP-THR-D09`** | **`createTask` accepts unbounded `title` and `department` strings** | ✅ Confirmed | 🟡 6 |
| **`DP-THR-D10`** | **`/api/socket` unauthenticated — connection flooding** | ✅ **CONFIRMED — `DP-FIND-26`** | 🟡 9 |
| `DP-THR-D03` | Unindexed query paths | ✅ Confirmed | 🟡 8 |

`fetchTasks` runs on every page load, returns every visible row with every
column, and passes the whole array through `page.tsx` into client state. It is
correct today at ten users and degrades predictably. Pair a default `limit` with
the Wave 3 indexing work.

---

## 2.6 E — Elevation of Privilege

| ID | Threat | Status | Risk |
|---|---|---|---|
| `DP-THR-E01` | Self-promotion via `tier` write | 🔬 `VQ-01` | 🔴 20 |
| `DP-THR-E02` | Executive Vault reached by Tier 2 | ✅ Confirmed | 🔴 16 |
| `DP-THR-E03` | Reset file grants Tier 3 financial access | ✅ Confirmed | 🔴 15 |
| **`DP-THR-E10`** | **Write into the `EX-` executive namespace by any tier** | ✅ **CONFIRMED — `DP-FIND-30`** | 🔴 **15** |
| **`DP-THR-E11`** | **`/api/socket` reachable with no session** | ✅ **CONFIRMED — `DP-FIND-26`** | 🟠 **12** |
| `DP-THR-E07` | Server Action invoked outside the UI | 📐 Structural | 🟠 15 |
| ~~`DP-THR-E06`~~ | ~~Middleware `getSession()` bypass~~ | ❌ **WITHDRAWN** | — |

### `DP-THR-E11` / `DP-FIND-26` — The Socket Hole 🟠

```ts
export const config = {
  matcher: ['/((?!api/socket|_next/static|_next/image|favicon.ico).*)'],
};
```

The matcher is otherwise commendably broad — it covers all app routes and all
API routes by exclusion rather than by enumeration, which is the correct posture
and avoids the classic "forgot to add the new route" failure.

**Two defects:**

**1. `/api/socket` runs with no middleware at all.** No session check, no
redirect, no `getUser()`. Whatever that endpoint serves is reachable by an
unauthenticated request. Given the Socket.io realtime layer in this
architecture's roadmap, that plausibly means a **task and telemetry broadcast
channel with no authentication in front of it.**

The exclusion itself is legitimate — WebSocket upgrade handling genuinely does
not survive Edge middleware. **The route must therefore authenticate itself, in
its own handler.** An exclusion from middleware is not an exemption from
authorization, and right now nothing has been substituted.

**2. The exclusion is a prefix match, not a segment match.** `api/socket` also
matches `api/socket-admin`, `api/socketdata`, `api/socket_debug` — any future
route beginning with those characters silently inherits the bypass.

**Remediation:**

```ts
matcher: ['/((?!api/socket(?:/|$)|_next/static|_next/image|favicon\\.ico).*)'],
```

Anchor the exclusion to a segment boundary. Then authenticate inside the socket
handler explicitly, and verify tier before subscribing a connection to any
channel.

---

# Part III — Pipeline Deep Dives (revised)

## 3.1 Auth → Middleware — Verified Sound

| Control | Status |
|---|---|
| `createServerClient` from `@supabase/ssr` | ✅ Current, maintained |
| `getUser()` not `getSession()` at the edge | ✅ **Confirmed correct** |
| `getUser()` again in `page.tsx` | ✅ Defence in depth |
| No logic between client construction and the auth call | ✅ Per Supabase guidance |
| Cookie handlers rebuild the response | ✅ Correct in the non-redirect path |
| Matcher coverage | ⚠️ Broad, one gap — `DP-FIND-26` |
| Cookies preserved on redirect | 🔴 **`DP-FIND-27`** |
| Identity Sync Failure fallback | ✅ Correctly breaks the 307 loop |
| Next.js ≥ 14.2.25 (CVE-2025-29927) | ✅ 14.2.35 — confirm with `npm ls next` |

**Assessment: the session pipeline is correctly built.** Two defects remain, both
narrow and both fixable in under an hour. The largest class of vulnerability in
this stack — trusting `getSession()` — does not apply here.

## 3.2 RLS Tier System — Unchanged and Now Load-Bearing

No new evidence. Every item awaits `DP-DIR-002`.

**What has changed is the consequence.** Rev 1.0 modelled RLS as *the* boundary.
The source now shows the application has **deliberately and explicitly declined
to add any redundant layer**, on correct architectural reasoning.

`DP-FIND-04` therefore escalates in practical severity without changing its
description. Every Server Action is an authenticated, unrestricted pipe to
`tasks` and `profiles`, and RLS is not merely the last line of defence — it is
the *only* line, by design, and it is untested.

## 3.3 Server Actions — Revised Assessment

| Control | `createTask` | `updateTaskStatus` | `fetchTasks` | `fetchAssignableProfiles` |
|---|---|---|---|---|
| `getUser()` first | ✅ | ✅ | ✅ | ✅ |
| Identity server-derived | ✅ `created_by` | ✅ n/a | ✅ | ✅ |
| Caller tier re-derived | 🔴 **No** | 🔴 **No** | 🔴 No | ✅ **Yes** |
| Argument validation | 🔴 **None** | 🔴 **None** | ✅ n/a | 🔴 **None** |
| Explicit column allowlist | ✅ Object literal | ✅ Object literal | n/a | n/a |
| Keyed on non-enumerable ID | n/a | 🔴 **`display_id`** | n/a | n/a |
| Scope check | 🔴 **None** | 🔴 **None** | 🔴 Delegated | ⚠️ **Wrong field** |
| Errors sanitized | 🔴 Raw | 🔴 Raw | 🔴 Raw | 🔴 Raw |
| Result bounded | n/a | n/a | 🔴 No `limit` | 🔴 No `limit` |

**Pattern: authentication is uniformly correct; authorization is uniformly
absent.** `fetchAssignableProfiles` is the sole action that re-derives caller
clearance — and it then applies that clearance to the wrong column.

---

# Part IV — Critical Findings Mapped (revised)

## 4.1 `DP-FIND-02` — the Rev 1.0 correction stands

`page.tsx` confirms `currentUser` carries a real, DB-sourced `tier` into
`DashboardShell`. The L2 mount predicate is still absent.

**The Rev 1.0 finding holds unchanged and is now better evidenced:** fixing the
mount predicate closes L2 and leaves L0 untested. `DP-DIR-003` requires paired L0
verification. See AT-2 branch [B].

## 4.2 🔴 `DP-FIND-03` — Root Cause Identified from Code

Rev 1.0 recorded two contradictory status vocabularies. **The source supplies a
third, and — more importantly — the mechanism.**

| Source | Claimed vocabulary |
|---|---|
| `20260801234452_tasks_priority_patch.sql` | `OPEN` / `IN_PROGRESS` / `REVIEW` / `DONE` / `CLOSED` |
| `99999999999999_master_schema_reset.sql`, `lib/types.ts` | `backlog` / `in_progress` / `review` / `deployed` |
| **`task.actions.ts` `TaskRow` comment (new)** | **"`status` defaulting to `'OPEN'`"** — self-declared unverified |

**The mechanism — two write paths, two vocabularies:**

```
CREATE PATH
  createTask()  ──▶  INSERT omits `status` entirely
                     └─▶ value = whatever the DATABASE DEFAULT is
                         (claimed 'OPEN'; master reset's introspection says 'backlog')

UPDATE PATH
  MissionBoard  ──▶  STATUS_TO_ROW_STATUS translates lowercase → UPPERCASE
                └─▶  updateTaskStatus() writes the UPPERCASE value, unvalidated

READ PATH
  fetchTasks()  ──▶  mapTaskRowToTask → TASK_ROW_STATUS_MAP
                     expects UPPERCASE, maps to lowercase
```

> ### The conclusion
>
> **A newly created task and a dragged task carry different `status` vocabularies
> in the same column, written by the same application, on the same day.**
>
> If the live default is lowercase `'backlog'` — which the master reset's
> introspection claims and `lib/types.ts` corroborates — then every created task
> lands with a value `TASK_ROW_STATUS_MAP` does not recognize. It renders
> nowhere, or falls to a default column. **Drag it once and it starts behaving,
> because the update path writes the vocabulary the read path expects.**
>
> That is exactly the README's *"tasks appearing to save but not reappearing
> after a refresh"* — and it is a **create/update vocabulary split**, not
> necessarily an RLS asymmetry as originally suspected.

**This does not close `DP-FIND-04`.** RLS symmetry remains unverified and remains
critical for its own reasons. It does mean the two findings are independent, and
`DP-FIND-03` may be the whole of the observed bug.

**`DP-DIR-002` E-1 settles it.** Two queries:

```sql
SELECT column_default FROM information_schema.columns
WHERE table_schema='public' AND table_name='tasks' AND column_name='status';

SELECT DISTINCT status, count(*) FROM public.tasks GROUP BY status;
```

If created and dragged tasks show different vocabularies in that second result,
the mechanism above is confirmed outright.

## 4.3 Findings Distribution — Revised

```
  Spoofing              ██░░░░░░░░  1
  Tampering             ████████░░  6   (FIND-01, -03, -04, -28, -29, -30, -31)
  Repudiation           ██████████  5   (FIND-08, -10, -23, -03, +R06)  ◀ DOMINANT
  Information Disclosure██████░░░░  5   (FIND-02, -04, -32, -33, -35)
  Denial of Service     ███░░░░░░░  3   (FIND-01, -26, -34)
  Elevation of Privilege██████░░░░  5   (FIND-01, -02, -04, -26, -30)
```

**Repudiation remains dominant**, and `DP-THR-R06` sharpens it: `DP-FIND-28`
supplies a trivially-executed attack that erases the entire task board from every
UI and leaves **no artifact of any kind** behind it.

---

# Part V — Attack Trees (revised)

## 5.1 AT-3 — Erase the Task Board *(new, fully confirmed)*

```
GOAL: render every task invisible, leaving no trace
│
├─[1] Obtain any authenticated session ......................... ⚠ VQ-08 pending
│     └─ If signup is open: any stranger. Otherwise: any employee.
│
├─[2] Enumerate display_ids ..................................... ✅ TRIVIAL
│     └─ DP-001 … DP-NNN. Sequential by design (FIND-29).
│        No discovery step required. No read permission required.
│
├─[3] POST updateTaskStatus(id, '<garbage>') for each ........... ✅ NO VALIDATION
│     └─ Blocked by: application validation — ABSENT (FIND-28)
│        Blocked by: CHECK constraint — ABSENT by deliberate design
│        Blocked by: RLS UPDATE policy — 🔬 UNVERIFIED (FIND-04)
│
└─[4] Detection and attribution ................................. ✅ NONE
      └─ Audit log: React state, destroyed on refresh (FIND-10)
         Tripwires: 0 of 10 armed (FIND-08)
         edge_logs: not exported, short retention (FIND-09)
```

**Every step is confirmed except the RLS check at [3], which is unverified.**
This is the cheapest high-impact attack against the current system, it requires
no skill, and it is completely unattributable.

**Single most effective mitigation:** validate `newStatus` against the canonical
union. **Three lines. Blocks the entire tree at [3].** It should ship in Wave 0,
not Wave 1.

## 5.2 AT-4 — Map the Organization *(new, confirmed)*

```
GOAL: full roster — names, UUIDs, department assignments
│
├─[A] fetchAssignableProfiles(<each department>) ................ ✅ CONFIRMED OPEN
│     └─ 4–5 calls. Filters on the client-supplied department (FIND-32).
│
├─[B] Direct GET /rest/v1/profiles?select=* .................... 🔬 RLS-dependent
│     └─ Would also expose `tier` — the executive map.
│
└─[C] Embedded traversal: /rest/v1/tasks?select=*,profiles(*) .. 🔬 RLS-dependent
```

**Branch [A] works today and needs no policy failure.** Branches [B] and [C]
would additionally expose `tier`, converting a roster into a target list.

## 5.3 AT-2 — Reach the Executive Vault *(updated)*

Unchanged, plus a new **write-side** branch:

```
├─[E] createTask({ department: 'Executive Ops' }) ............... ✅ CONFIRMED OPEN
      └─ Mints an EX- identifier from any tier (FIND-30).
         Read access is not obtained — but content is INJECTED into the
         Tier 1 surface. A distinct and previously unmodelled crossing.
```

---

# Part VI — Risk Register (revised)

## Critical — 🔴 15+

| ID | Threat | Risk | Status | Wave |
|---|---|---|---|---|
| `T01` | Direct PostgREST tampering | 20 | 📐 | W1 |
| `T02` / `E01` | `tier` self-escalation | 20 | 🔬 | W0→W1 |
| `R01` / `R06` | No audit trail; `FIND-28` untraceable | 20 | ✅ | W2 |
| `I08` | Vector-store retrieval bypass | 20 | 📐 | W2 |
| **`T06`** | **Unvalidated status write** | **16** | ✅ | **W0** |
| `I02` / `E02` | Executive Vault exposure | 16 | ✅ | W1 |
| `S02` | Credential stuffing | 16 | 📐 | W1 |
| `I03` | Embedded resource traversal | 16 | 📐 | W1 |
| `R02` | Log retention expiry | 16 | ✅ | W2 |
| **`T04`** | **IDOR via `display_id`** | **15** | ✅ | **W1** |
| **`T10`** / **`E10`** | **`EX-` namespace injection** | **15** | ✅ | **W0** |
| **`I12`** | **Cross-department roster enumeration** | **15** | ✅ | **W0** |
| `T05` / `D08` / `E03` | Reset file execution | 15 | ✅ | **W0 — today** |
| `I01` | Financial read by wrong tier | 15 | 🔬 | W0 (R-05) |
| `I04` | Non-invoker view bypass | 15 | 🔬 | W1 |
| `E07` | Server Action direct invocation | 15 | 📐 | W1 |

**Total: 48 threats. 16 critical. 23 confirmed** *(up from 13)*, **14 hypotheses**
*(down from 18)*, **11 structural.**

---

# Part VII — Phase 4 Roadmap (revised)

**Wave 0 gains four code fixes.** Rev 1.0 deliberately kept Wave 0 verification-only.
That was correct when everything was hypothetical. Four defects are now
**confirmed, trivially exploitable, and fixable in a single afternoon** — leaving
them until Wave 1 is not discipline, it is delay.

## WAVE 0 — Verify + Immediate Fixes *(Days 1–2)*

**Verification** *(unchanged)*

| # | Action | Directive |
|---|---|---|
| W0.1 | Quarantine the reset file | `DP-DIR-001` |
| W0.2 | Schema truth pass — `VQ-01` → `VQ-10` | `DP-DIR-002` |
| W0.3 | **Run R-05 against production** | — |
| W0.6 | **`VQ-08` — is `/auth/v1/signup` open?** | — |
| W0.7 | Enumerate every table the Vault reads | scope amendment |
| ~~W0.4~~ | ~~Verify `getUser()`~~ | ✅ **Complete** |
| ~~W0.5~~ | ~~Next.js version~~ | ✅ 14.2.35 — confirm `npm ls` |

**New — immediate code fixes** *(all in `task.actions.ts` + `middleware.ts`)*

| # | Fix | Finding | Effort |
|---|---|---|---|
| **W0.8** | **Validate `newStatus` against the canonical union** | `FIND-28` | **3 lines. Blocks AT-3 entirely.** |
| **W0.9** | **`fetchAssignableProfiles` filters on the caller's department** | `FIND-32` | ~5 lines. Blocks AT-4 [A]. |
| **W0.10** | **Tier check before honouring `department` in `createTask`** | `FIND-30` | ~6 lines. Blocks AT-2 [E]. |
| **W0.11** | **Anchor the socket matcher exclusion; authenticate the handler** | `FIND-26` | Matcher: 1 line. Handler: scoped separately. |
| W0.12 | Preserve cookies on middleware redirects | `FIND-27` | 3 lines |
| W0.13 | Sanitize error returns; remove debug `console` from `page.tsx` | `FIND-33`, `-35` | ~10 lines |

**Exit gate:**
- [ ] `docs/SCHEMA-TRUTH-<date>.md` complete
- [ ] R-05 recorded. **Rows returned → SEV-1, roadmap halts**
- [ ] Signup posture determined and closed if open
- [ ] AT-3 re-run against W0.8 — arbitrary status **rejected**
- [ ] AT-4 [A] re-run against W0.9 — cross-department call returns **only the caller's department**
- [ ] `createTask({department:'Executive Ops'})` as Tier 3 — **rejected**
- [ ] Execution Contract green

## WAVE 1 — Close the Boundary *(additions)*

| # | Action | Finding |
|---|---|---|
| W1.15 | **`updateTaskStatus` keyed on `id` (uuid), not `display_id`** | `FIND-29` |
| W1.16 | **`display_id` minted by a Postgres sequence or `BEFORE INSERT` trigger** — atomic, RLS-independent, total-ordering | `FIND-31`, `DP-BUG-02` |
| W1.17 | **`status` `CHECK` constraint** once `DP-DIR-002` establishes the vocabulary | `FIND-03`, `FIND-28` |
| W1.18 | Delete the translation layers; pass status straight through | `FIND-03` |
| W1.19 | RLS `WITH CHECK` on `tasks` INSERT gating `department` by caller tier | `FIND-30` |
| W1.20 | RLS on `profiles` enforcing the department rule independently of the action | `FIND-32` |
| W1.21 | Length and format constraints on `title`, `department`, `priority` | `D09` |
| W1.22 | Default `limit` on `fetchTasks` and `fetchAssignableProfiles` | `FIND-34` |

> **W1.16 must not slip past Wave 1.** Once `tasks` RLS is correctly scoped,
> `generateDisplayId` reads only the caller's visible rows and **begins minting
> collisions as a direct consequence of the security fix working.** Wave 1 either
> ships both or ships a regression.

Waves 2, 3, and 4 are unchanged from Rev 1.0.

---

# Appendix A — Verification Queries *(unchanged, plus)*

```sql
-- VQ-11 — THE ROOT-CAUSE QUERY. Settles DP-FIND-03 outright.
-- If created and dragged tasks show different vocabularies here,
-- the §4.2 mechanism is confirmed.
SELECT column_default FROM information_schema.columns
WHERE table_schema='public' AND table_name='tasks' AND column_name='status';

SELECT status, count(*), min(created_at), max(created_at)
FROM   public.tasks GROUP BY status ORDER BY 2 DESC;

-- VQ-12 — Is display_id actually UNIQUE? updateTaskStatus has no .limit(1),
-- so if it is not, a single call updates every matching row.
SELECT conname, pg_get_constraintdef(oid)
FROM   pg_constraint WHERE conrelid='public.tasks'::regclass AND contype IN ('u','p');

SELECT display_id, count(*) FROM public.tasks
GROUP BY display_id HAVING count(*) > 1;

-- VQ-13 — Any display_id that would NaN the sequencer to DP-001.
SELECT display_id FROM public.tasks
WHERE  display_id !~ '^(DP|EX)-[0-9]{3}$';
```

```bash
# VQ-14 — Is /api/socket authenticated? Run with NO session cookie.
curl -s -o /dev/null -w "%{http_code}\n" "$APP_URL/api/socket"
# Anything other than 401/403 means the route authenticates nothing.
```

---

# Appendix B — Findings Register Delta

| ID | Finding | Sev | Owner | Wave |
|---|---|---|---|---|
| `DP-FIND-26` | `/api/socket*` unauthenticated; prefix-match over-exclusion | 🟠 High | Rodney | W0 |
| `DP-FIND-27` | Middleware redirects discard refreshed session cookies | 🟡 Med | Rodney | W0 |
| `DP-FIND-28` | **Unvalidated arbitrary string written to `tasks.status`** | 🔴 **Crit** | Rodney | **W0** |
| `DP-FIND-29` | **`updateTaskStatus` keyed on enumerable `display_id`** | 🔴 **Crit** | Rodney | W1 |
| `DP-FIND-30` | **Client-supplied `department` mints `EX-` executive IDs** | 🔴 **Crit** | Rodney | **W0** |
| `DP-FIND-31` | Sequencer NaN→`DP-001`; RLS-scoped read will collide post-W1 | 🟠 High | Rodney | W1 |
| `DP-FIND-32` | **Roster enumeration via client-supplied `taskDepartment`** | 🔴 **Crit** | Rodney | **W0** |
| `DP-FIND-33` | Raw Postgres error text returned to the client | 🟠 High | Rodney | W0 |
| `DP-FIND-34` | `fetchTasks` unbounded `select('*')` | 🟡 Med | Rodney | W1 |
| `DP-FIND-35` | Debug `console` logging user UUIDs in `page.tsx` | 🟢 Low | Rodney | W0 |

**Withdrawn:** `DP-THR-S04`, `DP-THR-E06` (`getSession` variant), `DP-THR-T03`
(for `tasks`).

**Register total: 35 findings. 11 critical.**

---

## Document Control

| Rev | Date | Author | Change |
|---|---|---|---|
| 1.0 | 2026-08-03 | Operations Architecture | Initial issue. 42 threats, four-wave roadmap. |
| **2.0** | **2026-08-03** | **Operations Architecture** | **Revised against `middleware.ts`, `app/page.tsx`, `app/actions/task.actions.ts`. Withdraws 3 threats on evidence. Adds `DP-FIND-26` → `-35`. Identifies the `DP-FIND-03` root-cause mechanism (§4.2) and the `DP-BUG-02` sequencer mechanism (§2.2). Adds attack trees AT-3, AT-4 and AT-2 branch [E]. Amends Wave 0 to include six immediate code fixes.** |

---

*Digital Point — The perimeter held. The interior was the finding.*
