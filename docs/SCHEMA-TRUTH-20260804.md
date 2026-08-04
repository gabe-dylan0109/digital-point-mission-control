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
