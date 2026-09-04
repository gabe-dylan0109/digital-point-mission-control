# Schema Truth — 20260904

**Product:** Digital Point Mission Control  
**Freeze:** 2026-09-04  
**Source:** `types/supabase.ts` + `supabase/migrations/` (single folder; backup retired)  
**Baseline:** `supabase/migrations/20260904000000_production_baseline.sql`  
**Money:** Ghana Cedi. Stored `numeric(12,2)`. Application arithmetic is **integer pesewas**.

This file is the authoritative schema map for Custom GPT / agent ingestion. Do not infer tables from UI labels.

---

## 0. Invariants

| Law | Rule |
|---|---|
| RLS is the boundary | UI hides doors. Postgres bars the room. |
| Fail closed | `get_user_tier()` returns NULL without a readable profile. `NULL = 1` is not true. |
| Permissive OR, Restrictive AND | Adding a permissive policy **widens**. `AS RESTRICTIVE` **narrows**. |
| Pesewa integer math | Convert with `Math.round(val * 100)`. Never JS float through a write. Persist `numeric(12,2)` via canonical two-decimal text. |
| Actor stamping | `actor_id` / `operator_id` come from `auth.uid()` / `getUser()`. Never from the client. |
| Custom roles | `mc_auditor` grants run only inside `DO $$ IF EXISTS (pg_roles) THEN … END IF $$`. Fresh instances have no such role. |
| Migrations | Written locally. Never executed by the agent. Idempotent: `IF NOT EXISTS`, `DROP POLICY IF EXISTS`, conditional `DO` blocks. |

---

## 1. Three ledgers (do not conflate)

| Table | Product name | Writer | Reader | Mutability |
|---|---|---|---|---|
| `public.audit_logs` | Task / mention telemetry | `logSystemAction` | Tier 1 + own-mention | Append-oriented |
| `public.system_logs` | **Flight Recorder** | `logSystemEvent` | Tier 1 only | INSERT yes. UPDATE/DELETE `USING (false)` |
| `public.system_audit_logs` | **Forensic ledger** | `logForensicAuditAction` | Tier 1 only | INSERT yes. UPDATE/DELETE `USING (false)` |
| `forensics.audit_logs` | Hash-chained DML capture | Trigger `forensics.capture_change` | `mc_auditor` (if role exists) | Immutable (`reject_mutation`) |

Notification UX must not read `system_logs` or `system_audit_logs`. Executive forensics must not depend on mention rows. Flight Recorder is operations (`CREATED_TASK` / `UPDATED_TASK_STATUS` / `DELETED_TASK`). Forensic is money (`executeDistributionRun` and future Tier 1 financial writes).

---

## 2. Public tables

### 2.1 Identity

**`profiles`**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | = `auth.users.id` |
| full_name | text NOT NULL | |
| tier | int NOT NULL DEFAULT 3 | CHECK (1,2,3) |
| department | text | Title-Case label (`Executive Ops`) |
| email | text | Backfilled from `auth.users` |
| avatar_url | text | Storage path, not a usable `<img src>` |
| emergency_contact | text | Sensitive |
| clearance | text | Sensitive |
| vault_access | text | CHECK (`GRANTED`,`DENIED`) DEFAULT `DENIED` |
| created_at | timestamptz | |

RLS: `profiles_select_own` (own-row). Additive `profiles_select_tier1` (`get_user_tier() = 1`). Never SELECT the roster from `profiles` in application code.

**View `directory_profiles`** — SECURITY DEFINER roster. Unmasked: id, full_name, tier, department, avatar_url, created_at, email. CASE-masked unless owner or Tier 1: emergency_contact, clearance, vault_access. The **only** sanctioned multi-row read. `GRANT SELECT TO authenticated`. Grants do not survive `DROP VIEW` — reissue after recreate.

### 2.2 Work

**`projects`**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| display_key | text UNIQUE | `PRJ-NNN` from sequence |
| title | text NOT NULL | |
| department | text NOT NULL | |
| owner_id | uuid → profiles | ON DELETE SET NULL |
| total_budget | numeric(12,2) | NULL = unset (N/A). 0 = real zero. |
| status | text NOT NULL DEFAULT `ACTIVE` | CHECK: ACTIVE, ON_HOLD, COMPLETE, COMPLETED, ARCHIVED, CANCELLED |
| due_date | date | |
| created_at / updated_at | timestamptz | |

**`tasks`**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | Server FK. UI `Task.rowId`. |
| display_id | text NOT NULL | UI `Task.id` (`DP-041`) |
| title | text NOT NULL | Unique per project (trimmed, case-insensitive) |
| description | text | |
| department | text NOT NULL | |
| status | text NOT NULL DEFAULT `backlog` | CHECK: backlog, in_progress, review, deployed |
| priority | text NOT NULL DEFAULT `MEDIUM` | CHECK: LOW, MEDIUM, HIGH, CRITICAL |
| classification | text NOT NULL DEFAULT `standard` | CHECK: standard, executive |
| project_id | uuid → projects NOT NULL | After multi-project backfill |
| parent_task_id | uuid → tasks | Delegated child task |
| assignee_id | uuid → profiles | |
| created_by | uuid → profiles | |
| due_date | date | |
| attachment_urls | text[] NOT NULL DEFAULT `{}` | Paths in `task_attachments` |
| created_at / updated_at | timestamptz | |

RLS: scoped SELECT/UPDATE via `can_access_task` / `can_read_task`. **RESTRICTIVE** `tasks_classification_tier1_only` — executive rows invisible unless Tier 1 or assignee. Indexes: `idx_tasks_classification`, `idx_tasks_due_date`.

**`subtasks`** — checklist rows (`title`, `is_completed`). Not child `tasks`. FK `task_id` → tasks.

**`task_comments`** — `author_id`, `body`, `task_id`.

### 2.3 Money

All monetary columns: **`numeric(12,2)`**. Never `float` / `double precision`.

**Pesewa doctrine (application):**
1. Parse display text → integer pesewas: `Math.round(Number(canonical) * 100)`.
2. Arithmetic only on integers (`poolCents`, `retentionCents = Math.round(poolCents * 0.2)`).
3. Persist via canonical string `whole.frac` (`centsToCanonical`), not `cents / 100` float.
4. Empty input ≠ 0. NULL means unset. 0 means a decided zero.
5. `Overdue` is **not storable**. Derived: `status = 'Pending' AND payment_due_date < today` (`isEntryOverdue`).

**`financials`**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| transaction_type | text NOT NULL | `receivable` / `payable` |
| category | text | |
| entity_name | text NOT NULL | |
| amount | numeric(12,2) NOT NULL | |
| status | text NOT NULL DEFAULT `Pending` | CHECK: Paid, Pending only |
| department | text | Slug. NULL/empty = global, Tier 1 only |
| due_date | timestamptz | When raised |
| payment_due_date | date | Settlement calendar day |
| created_at / updated_at | timestamptz | |

RLS: `financials_select_scoped` — Tier 1 all rows (incl. NULL dept); others `department_slug` match. **Write: Tier 1 only** (`financials_write_tier1` + `assertFinanceAuthorized`). Tier 2 is read-only of own department. Tier 3 has no ledger access.

**`project_budgets`** — `project_name`, `allocated_amount`, `spent_amount`, `department`. numeric(12,2).

**`payroll_runs`** — `title`, `total_distributable_pool`, `corporate_retention`, `status` CHECK (`DRAFT`,`EXECUTED`). Tier 1 four-verb RLS. Indexes: status, created_at DESC.

**`payroll_distributions`** — `run_id` CASCADE, `profile_id` RESTRICT, `amount` numeric(12,2) ≥ 0, `notes`. Tier 1 four-verb RLS. Indexes: run_id, profile_id.

**`compliance_records`** — `obligation`, `authority`, `due` (strict date), `amount` numeric(12,2), `status`. Vault / Tier 1.

**`client_deals`** — `client`, `deal`, `last_contacted`, `next_action`, `stage` CHECK (NEGOTIATION, PENDING, CLOSED), `owner_id`. Vault / Tier 1.

### 2.4 Comms

**`dm_threads`** — id, name (nullable), created_at, updated_at.  
**`dm_participants`** — (thread_id, user_id) PK, joined_at, last_read_at. Realtime enabled.  
**`dm_messages`** — thread_id, sender_id, content, attachment_url, created_at.  
**`notifications`** — user_id, actor_id, kind, title, body, url, read_at. SELECT own-row. Realtime filter by `user_id` is bandwidth, not security.

RLS: `is_thread_participant(p_thread_id)`. Open find via `directory_profiles`; history is participant-only.

### 2.5 Knowledge

**`armory_assets`** — title, subtitle, icon CHECK (pin, key, database, external), url, pinned, department.  
**`armory_documents`** — title, department, content, minimum_tier CHECK (1,2,3), **audience** CHECK (`global`,`departmental`) DEFAULT `departmental`. SELECT: `get_user_tier() <= minimum_tier` AND (global OR same department OR Tier 1). Lower tier number = more privilege.

### 2.6 Audit (public)

**`audit_logs`** — type CHECK (STATUS_UPDATE, ACCESS_DENIED, COMMENT_ADDED, TASK_ASSIGNED, MENTION), message, task_id text, actor_id, mentioned_user_id, created_at.  
**`system_logs`** — actor_id → `auth.users`, action, entity_id **uuid** (pass `tasks.id`, never `DP-041`), metadata jsonb.  
**`system_audit_logs`** — operator_id → `auth.users`, action_type, payload jsonb, ip_address, created_at. Indexes: created_at DESC, operator_id, action_type.

---

## 3. RLS policy register (named)

| Policy | Table | Verb | Predicate |
|---|---|---|---|
| profiles_select_own | profiles | SELECT | `id = auth.uid()` |
| profiles_select_tier1 | profiles | SELECT | `get_user_tier() = 1` |
| tasks_select_scoped / update_scoped | tasks | SELECT/UPDATE | `can_access_task(department, created_by)` |
| tasks_classification_tier1_only | tasks | SELECT **RESTRICTIVE** | executive ⇒ Tier 1 or assignee |
| financials_select_scoped | financials | SELECT | Tier 1 all; else dept slug |
| financials_write_tier1 | financials | INSERT/UPDATE/DELETE | `get_user_tier() = 1` |
| payroll_*_tier1 | payroll_runs, payroll_distributions | all four | `get_user_tier() = 1` |
| system_logs_insert_authenticated | system_logs | INSERT | `actor_id = auth.uid()` |
| system_logs_select_tier1 | system_logs | SELECT | `get_user_tier() = 1` |
| system_logs_no_update / no_delete | system_logs | UPDATE/DELETE | `false` |
| system_audit_logs_insert_authenticated | system_audit_logs | INSERT | `operator_id = auth.uid()` |
| system_audit_logs_select_tier1 | system_audit_logs | SELECT | `get_user_tier() = 1` |
| system_audit_logs_no_update / no_delete | system_audit_logs | UPDATE/DELETE | `false` |
| audit_logs_select_tier1 | audit_logs | SELECT | Tier 1 |
| (own-mention additive) | audit_logs | SELECT | `mentioned_user_id = auth.uid()` |
| notifications_select_own | notifications | SELECT | `user_id = auth.uid()` |
| armory document classified select | armory_documents | SELECT | clearance AND audience/dept |
| storage folder-scoped | storage.objects | I/U/D | `folder[1] = auth.uid()` |

`SECURITY DEFINER` functions **must** `SET search_path = public`. `get_user_tier()`, `get_user_department()`, `department_slug()`, `is_thread_participant()`, `can_access_task()`, `can_view_ledger_row()`, `provision_operator()`, `admin_update_user_access()`, `notify()`, `create_dm_thread()`, `storage_path_uuid()`.

---

## 4. Storage buckets (private)

| Bucket | Path | SELECT |
|---|---|---|
| `avatars` | `<uid>/…` | Signed URL minted server-side |
| `armory_assets` | `<uid>/…` | Authenticated + folder isolation on write |
| `message_attachments` | `<uid>/<thread_id>/…` | Thread participants |
| `task_attachments` | `<uid>/<tasks.id>/…` | Callers who can SELECT that task |

Never persist a signed URL. Persist the storage path. `next/image` allow-list: `/storage/v1/object/sign/**` and `/storage/v1/object/public/**`.

---

## 5. Functions (application-facing)

| Function | Returns | Rule |
|---|---|---|
| `get_user_tier()` | int / NULL | Fail closed |
| `get_user_department()` / `_slug()` | text | Label vs slug bridge |
| `department_slug(text)` | text | IMMUTABLE; unknown → `unassigned` |
| `can_access_task` / `can_read_task` | boolean | Task RLS |
| `can_access_financials` / `can_view_ledger_row` | boolean | Ledger |
| `is_thread_participant` | boolean | DM RLS |
| `provision_operator` | void | Admin API creates auth user; this writes profile |
| `admin_update_user_access` | void | Tier 1 only; params from session |
| `notify` | void | Inserts `notifications` |
| `create_dm_thread` | uuid | |
| `storage_path_uuid` | uuid / NULL | Invalid segment → NULL (fail closed) |

`auth.users` is GoTrue-owned. Never INSERT from SQL. Use `inviteUserByEmail` with `data: { full_name }`.

---

## 6. Role portability

| Role | Fresh hosted / local Docker | Forensic production |
|---|---|---|
| `anon` | Present | Present |
| `authenticated` | Present | Present |
| `service_role` | Present | Present |
| `mc_auditor` | **Absent** | Present — `GRANT USAGE ON SCHEMA forensics` + `GRANT SELECT ON forensics.audit_logs` |

Every grant to `mc_auditor` lives in:

```sql
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mc_auditor') THEN
    -- GRANT …
  END IF;
END $$;
```

Unconditional `GRANT … TO mc_auditor` is a pipeline abort on empty instances.

---

## 7. Migration source of truth

Single folder: `supabase/migrations/`. `migrations_backup/` is deleted. Dated files 20260801–20260903 remain historical. Gap-fill + forensic table + conditional role grants: **`20260904000000_production_baseline.sql`**.

Do not run `supabase db push` from an agent session unless the Managing Director has approved the apply.
