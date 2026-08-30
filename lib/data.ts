// ClientDeal is no longer imported here — CLIENT_DEALS was the only consumer
// and it has been removed. The interface itself still lives in lib/types.ts
// (ExecutiveVault declares its own local ClientDealRecord for the editable
// table rows), so nothing about the type is lost.
// `Project` no longer imported — PROJECTS was its only consumer here. The
// type itself remains declared in ./types for whenever a projects table exists.
import type { User, Task, TaskStatus, TaskPriority, ArmoryAsset, Department, DepartmentLabel, DMMessage, DMThread, AuditLogEntry } from './types';

/**
 * Closed department taxonomy (Sprint 1). Maps the canonical Department
 * slugs to their legacy Title-Case display labels used throughout the
 * current UI/seed data. This is the single source of truth for the
 * exhaustive union — do not invent departments beyond this set.
 */
export const DEPARTMENT_LABELS: Record<Department, DepartmentLabel> = {
  global: 'Global',
  software: 'Software',
  design: 'Design',
  data: 'Data',
  comms: 'Comms & PR',
  'executive-ops': 'Executive Ops',
  unassigned: 'Unassigned',
};


// AVATAR_MAP deleted with USERS — it was keyed by the same 'u-*' slugs, so it
// could never resolve a real profile UUID. Initials are now derived from
// profiles.full_name at the point of use.

// USERS (the ten-operator mock roster: Dylan, Duke, Rodney, Nadia, Kenneth,
// Kelvin, Kwame, Abena, Kofi, Yeboa) DELETED for V1. Its ids were slugs
// ('u-kwame'), not UUIDs, so every one of them was structurally incapable of
// satisfying the uuid foreign keys on tasks.assignee_id, client_deals.owner_id
// or audit_logs.mentioned_user_id — any write carrying one failed at the
// database. public.profiles is now the only roster.
//
// Read it via fetchAssignableProfiles() (app/actions/task.actions.ts), which
// enforces the same Tier 1 / department-scoped visibility rule the deleted
// selectAssignableUsers() did, but server-side and against live rows.

// PROJECTS DELETED — two fabricated projects ("Corporate Website Redesign",
// "Gov AI Tender") that no table backs. There is no `projects` table and
// public.tasks has no project_id column, so mapTaskRowToTask() sets
// projectId: undefined for every live task. Every filter comparing
// `task.projectId === <a PROJECTS id>` was therefore false for all real data
// — which is why MissionBoard's project filter was removed earlier, and why
// ExecutiveVault's two project dropdowns were inert selectors over invented
// names. All three consumers are now gone.
//
// The `Project` type in lib/types.ts is retained: it still correctly
// describes the shape rows will take once a backing table exists.

// ARMORY_ASSETS (mock seed: Figma library, brand guidelines, API env vars,
// schema reference) removed — public.armory_assets is now the source of
// truth, read via fetchArmoryAssets(). resolveTaskAttachments() below no
// longer closes over a module-level array; callers pass the live assets in.

// ownerId is an intersection here rather than a ClientDeal field (lib/types.ts
// is not in this task's file scope) — it references USERS ids for the
// Client Intelligence "Owner" column added in ExecutiveVault.tsx.
// CLIENT_DEALS (fabricated client pipeline — Laryea's Dairy, KPMG Advisory,
// Ministry of Communications) removed for the V1 clean slate. ExecutiveVault's
// Client Intelligence table now starts empty. The ClientDeal type is retained;
// it still describes the shape rows will take once a backing table exists.

// Moved out of ExecutiveVault.tsx (Sprint 01 debt cleanup) — every other
// Executive Vault mock dataset (CLIENT_DEALS, ARMORY_ASSETS, USERS) was
// already centralized here; this was the one exception.
// ComplianceRecord / ComplianceStatus moved to lib/types.ts alongside every
// other DB-backed entity shape, now that public.compliance_records exists.
// They lived here only because they described the mock seed array that used
// to sit directly below them.

// INITIAL_COMPLIANCE_RECORDS (fabricated GRA/SSNIT/Registrar General
// obligations with invented cedi amounts) removed for the V1 clean slate —
// inventing statutory tax liabilities is the single most dangerous category
// of mock data in this app. ExecutiveVault's Statutory Compliance table now
// starts empty. The ComplianceRecord/ComplianceStatus types are retained.

// REVENUE_SHARES (hardcoded 20/20/20/10/10/10 profit-share split keyed to the
// deleted 'u-*' roster) and GLOBAL_WAR_CHEST (a fabricated GH₵142,500) both
// deleted. Nothing read them: the War Chest is derived from live financials,
// and public.profiles has no profit_share column, so the Vault's allocation
// column renders "—" rather than an invented percentage. Neither figure is
// re-introduced here — a payout split is a financial commitment and must come
// from the database, not a constant in the client bundle.

/**
 * Selectable departments, in UI order. 'Unassigned' is deliberately absent —
 * it is normalizeTask()'s crash-proof fallback for unknown values, never
 * something an operator picks.
 *
 * Typed DepartmentLabel[], not Department[] and not string[]:
 *   • string[] (the previous inferred type) accepted anything. 'Comms and PR'
 *     or 'Executive Operations' would compile, render in every dropdown, and
 *     then match zero rows — a silent filter returning an empty board with no
 *     error anywhere. That is the P1 this typing closes.
 *   • Department[] would not compile at all: these are Title-Case labels
 *     ('Executive Ops'), the union holds canonical slugs ('executive-ops').
 *     See the DepartmentLabel doc comment in lib/types.ts.
 */
export const DEPARTMENTS: DepartmentLabel[] = ['Global', 'Software', 'Design', 'Data', 'Comms & PR', 'Executive Ops'];

// getUserById() deleted alongside USERS — it was a pure lookup into that
// array, so it returned undefined for every real profile UUID. Its one
// caller (TimelineCalendar) now resolves assignees from live profiles.

/**
 * Normalizes User.tier (transitionally number | string — see lib/types.ts)
 * into the descriptive string format every tier check in this codebase
 * already `.includes('Tier N')`-matches against. A numeric tier (the real
 * Supabase profiles.tier column, e.g. 1/2/3) becomes 'Tier 1'/'Tier 2'/
 * 'Tier 3'; a string tier (legacy mock data, e.g. 'Tier 1 — Executive')
 * passes through completely unchanged, so every existing .includes() check
 * against the full descriptive string keeps matching exactly as before —
 * this is a pure addition for the numeric case, not a behavior change for
 * the string case.
 */
export function tierAsString(tier: number | string): string {
  return typeof tier === 'number' ? `Tier ${tier}` : tier;
}

export function isExecutive(user: User): boolean {
  return tierAsString(user.tier).includes('Tier 1');
}

const CALENDAR_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Strip a stored date (Postgres `date`, HTML date input, or ISO timestamp)
 * down to a timezone-free YYYY-MM-DD. Date-only strings such as
 * "2026-10-15" are parsed as UTC midnight by `new Date()`, which then
 * shifts a day backward in US timezones — this helper never constructs a
 * local Date from a date-only value.
 */
export function toCalendarDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = CALENDAR_DAY_RE.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Local-wall calendar day as YYYY-MM-DD. Built from getFullYear/getMonth/
 * getDate so it never goes through `toISOString()` (UTC), which would
 * shift the cell key for operators west of UTC.
 */
export function localCalendarDay(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addCalendarDays(yyyyMmDd: string, days: number): string {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Safe calendar-day formatter. Date-only values are formatted in UTC so
 * SSR HTML and every browser timezone render the same day (e.g. 15 Oct 2026)
 * instead of shifting via local `toLocaleDateString`.
 */
export function fmtDate(d: string | null | undefined): string {
  const day = toCalendarDay(d);
  if (!day) return '—';
  const [y, m, dd] = day.split('-').map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, dd));
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * The set of legacy/display department labels currently recognized as
 * valid, mapped against the closed Department taxonomy. Any value not
 * found here (or missing entirely) is considered "unknown" and will be
 * coerced to 'unassigned' by normalizeTask().
 */
// Widened to Set<string> ON PURPOSE. Its entire job is to test values of
// UNKNOWN provenance — task.department arrives from the database, where
// nothing constrains it to the union. A Set<DepartmentLabel> would reject the
// very arguments this guard exists to screen, and .has() is a membership test,
// not an assignment, so widening costs no safety here.
const KNOWN_DEPARTMENT_LABELS: Set<string> = new Set(Object.values(DEPARTMENT_LABELS));

/**
 * normalizeTask() — migration utility for legacy tasks.
 *
 * Any task with a missing, empty, or unrecognized `department` value is
 * coerced to the safe fallback `'unassigned'` (i.e. DEPARTMENT_LABELS.unassigned
 * = 'Unassigned') and flagged with `unmapped: true` so the UI can render a
 * visible amber "UNMAPPED" chip. This guarantees the app never crashes when
 * a task lacks a valid department.
 */
export function normalizeTask(task: Task): Task {
  const dept = task.department;
  const isKnown = typeof dept === 'string' && dept.length > 0 && KNOWN_DEPARTMENT_LABELS.has(dept);

  if (isKnown) {
    return { ...task, unmapped: false };
  }

  return {
    ...task,
    department: DEPARTMENT_LABELS.unassigned,
    unmapped: true,
  };
}

/**
 * Best-effort adapter from a live public.tasks row to this app's Task
 * shape. public.tasks (as built in Sprint 03) has no assignee, sub-task
 * relationship, due date, or project association — none of that is
 * modeled in the schema yet, so those fields are approximated or left
 * empty below rather than fabricated as if they were real:
 *   - id: uses display_id (the human-readable id the UI is built around,
 *     e.g. "DP-001") over the raw DB uuid, which the rest of the app never
 *     displays or keys off of.
 *   - assigneeId: approximated as the task's creator (created_by) so a
 *     user at least sees tasks they made in Tier 3's "assigned to me"
 *     filtering — this is NOT real assignment data.
 *   - projectId: NOW REAL — bound from row.project_id, which is NOT NULL in
 *     the database. It stays optional on the Task interface only because
 *     locally-constructed Tasks predate the column; every DB-sourced task
 *     carries one, which is what makes the swimlane grouping trustworthy.
 *   - parentTaskId/dueDate: no backend equivalent yet; left null/undefined.
 *     Sub-task rollups and due-date sorting will not reflect anything real
 *     against live data until the schema grows these columns.
 *   - priority (on the row) has no destination field on Task at all yet
 *     and is dropped here.
 */
export function mapTaskRowToTask(row: { id: string; display_id: string; title: string; department: string; status: string; created_by: string; due_date?: string | null; assignee_id?: string | null; parent_task_id?: string | null; description?: string | null; priority?: string | null; classification?: string | null; project_id?: string | null; attachment_urls?: string[] | null }): Task {
  return {
    id: row.display_id || row.id,
    // DP-FIND-81: the ACTUAL primary key, carried alongside the display key so
    // write paths and parent/child comparisons stop conflating the two.
    rowId: row.id,
    title: row.title,
    // DP-DIR-004: public.tasks.status is verified (Schema Truth Pass,
    // 2026-08-04) to natively store this app's own lowercase vocabulary —
    // 'backlog'/'in_progress'/'review'/'deployed' — directly, not the
    // uppercase OPEN/IN_PROGRESS/DONE scheme TASK_ROW_STATUS_MAP used to
    // translate from. Passed straight through; no lookup table.
    status: row.status as TaskStatus,
    department: row.department,
    // FALLBACK REMOVED: this previously read `row.created_by`, which made
    // every task look assigned to whoever created it — a fabrication that
    // silently drove Tier 3's "My Desk" filter, the assignee filter chips,
    // and the unassigned-count badge. Now reads the real FK column; null
    // (nobody assigned) is passed through honestly rather than masked.
    assigneeId: row.assignee_id ?? null,
    // AUDIT FIX (static fallback over live data): this was hardcoded `null`
    // even though public.tasks.parent_task_id exists and is populated. The
    // consequence was not cosmetic — MissionBoard:213 and
    // TimelineCalendar:110 both scope Tier 3's view with
    // `parentTaskId !== null`, so with this permanently null EVERY Tier 3
    // operator saw a completely empty board and calendar. Sub-task progress
    // rollups (MissionBoard:757) and DepartmentOps' parent/child grouping
    // were likewise always empty.
    parentTaskId: row.parent_task_id ?? null,
    // Bound at last — the row param already declared created_by, so this was
    // a pure drop on the hand-off, the same class of omission that once lost
    // due_date and parent_task_id.
    createdBy: row.created_by ?? null,
    // BUG FIX (due_date lifecycle): this was hardcoded `undefined`, which
    // silently discarded a column that does exist on public.tasks — so even
    // a correctly-saved date rendered as blank/"unassigned" in the Task
    // modal. Now passed through. `null` (column set but empty) is
    // normalised to `undefined` because Task.dueDate is `string | undefined`,
    // and every consumer already tests it with a truthy check.
    dueDate: toCalendarDay(row.due_date) ?? undefined,
    // AUDIT FIX (silent omission): public.tasks.description exists and
    // TaskPanel has always rendered an editable textarea for it, but the
    // mapper never read the column — so a saved description was invisible
    // on every reload, and the field always appeared blank.
    description: row.description ?? undefined,
    // The column is NOT NULL with a 'MEDIUM' default, so the fallback here
    // only ever engages if the row predates that default or carries an
    // out-of-vocabulary value — it is a type-narrowing guard, not a mock
    // substitute for live data.
    priority: (row.priority as TaskPriority) ?? 'MEDIUM',
    // public.tasks.classification, bound directly from the row — NOT derived.
    // The column is NOT NULL DEFAULT 'standard', so the fallback below only
    // covers a caller that constructed a partial row, never real DB data.
    // Narrowed by an explicit equality test rather than a cast: a cast would
    // let any stray string through as a valid classification and silently
    // widen what the topology treats as non-executive.
    classification: row.classification === 'executive' ? 'executive' : 'standard',
    // Bound at last. This was hardcoded `undefined` because no column
    // existed; 20260814120000 added one, and the swimlane grouping depends
    // entirely on it.
    projectId: row.project_id ?? undefined,
    attachmentUrls: row.attachment_urls ?? [],
  };
}

/**
 * Reverse lookup: Title-Case display label (lowercased) -> canonical
 * Department slug. Built once from DEPARTMENT_LABELS so both the seed
 * data's legacy Title-Case strings ('Software', 'Executive Ops', ...)
 * and any future slug-based values normalize to the same comparable key.
 */
const LABEL_TO_SLUG: Record<string, Department> = Object.entries(DEPARTMENT_LABELS).reduce(
  (acc, [slug, label]) => {
    acc[label.toLowerCase()] = slug as Department;
    return acc;
  },
  {} as Record<string, Department>
);

/**
 * toDepartmentSlug() — standardizes any legacy Title-Case string or slug
 * into a canonical Department slug. Missing/unrecognized values coerce to
 * 'unassigned' — this guarantees selectVisibleTasks() never throws on
 * malformed seed data.
 */
// Exported (W-2): TaskPanel's Linked SOPs section matches a task's
// department against armory_documents.department and must use this exact
// normalization. Reimplementing it there would let the two copies drift —
// the canonical slug logic stays here, with one definition.
export function toDepartmentSlug(value: string | undefined | null): Department {
  if (!value) return 'unassigned';
  const lower = value.toLowerCase();

  // Case 1: value is already a canonical slug (e.g. 'software').
  if (lower in DEPARTMENT_LABELS) return lower as Department;

  // Case 2: value is a legacy Title-Case display label (e.g. 'Software').
  if (LABEL_TO_SLUG[lower]) return LABEL_TO_SLUG[lower];

  // Case 3: unrecognized — crash-proof fallback.
  return 'unassigned';
}

/**
 * Project-scoped duplicate-title check — case-insensitive, trimmed. Mirrors
 * the real enforcement point (createTask()'s and updateTaskDetails()'s
 * server-side checks in task.actions.ts) so the creation forms (MissionBoard,
 * DepartmentOps delegation, ExecutiveVault) and TaskPanel's edit/rename save
 * can warn a user BEFORE they submit, without each form re-implementing the
 * comparison. This is pre-submit feedback only — a Server Action is a real
 * network endpoint a caller can invoke directly, so the server check is what
 * actually prevents the duplicate; this function existing does not relax
 * that.
 *
 * `tasks` is expected to be the caller's already-loaded, live task list
 * (every consumer of this function already holds one) — public.tasks has no
 * soft-delete column, so a task no longer in that list is a task that was
 * actually deleted, not merely hidden, and correctly drops out of the
 * comparison on its own.
 *
 * `excludeTaskId` (Task.id — the display key, e.g. 'DP-041') lets an EDIT
 * (as opposed to a creation) compare against every other task in the project
 * while never flagging the task's own unchanged title as a conflict with
 * itself.
 */
export function findDuplicateTaskTitle(
  tasks: Task[],
  projectId: string | null | undefined,
  title: string,
  excludeTaskId?: string
): Task | undefined {
  const normalized = title.trim().toLowerCase();
  if (!normalized || !projectId) return undefined;
  return tasks.find(t =>
    t.projectId === projectId &&
    t.id !== excludeTaskId &&
    t.title.trim().toLowerCase() === normalized
  );
}

/* RLS: USING (department = auth.jwt()->>'department' OR is_tier1(auth.uid())) */
export function selectVisibleTasks(currentUser: User, tasks: Task[]): Task[] {
  // Tier 1 Rule: Executives see everything, including unassigned tasks.
  if (isExecutive(currentUser)) return tasks;

  // Tier 2 Rule: department-scoped visibility only. Unassigned/unmatched
  // tasks are never shown to Tier 2 — they remain Tier 1 exclusive.
  const userDeptSlug = toDepartmentSlug(currentUser.department);
  return tasks.filter(task => {
    const taskDeptSlug = toDepartmentSlug(task.department);
    if (taskDeptSlug === 'unassigned') return false;
    return taskDeptSlug === userDeptSlug;
  });
}

export interface TaskFilterState {
  assigneeId: string | null;
  department: string | null;
  status: TaskStatus | null;
}

export const EMPTY_TASK_FILTERS: TaskFilterState = {
  assigneeId: null,
  department: null,
  status: null,
};

/**
 * applyFilters() — Sprint 13 composable filter pipeline.
 *
 * SECURITY CRITICAL: callers must only ever pass the output of
 * selectVisibleTasks() (or a further-scoped subset of it, e.g. the active
 * project). This is a pure narrowing predicate over whatever array it's
 * handed — it has no knowledge of the raw task store and can never widen
 * the corpus it's given. Never call this against raw task state.
 */
export function applyFilters(visibleTasks: Task[], filters: TaskFilterState): Task[] {
  return visibleTasks.filter(task => {
    if (filters.assigneeId && task.assigneeId !== filters.assigneeId) return false;
    if (filters.department && task.department !== filters.department) return false;
    if (filters.status && task.status !== filters.status) return false;
    return true;
  });
}

/**
 * searchVisibleTasks() — Sprint 13 fenced global search.
 *
 * SECURITY CRITICAL: identical contract to applyFilters() — the caller
 * must pass the output of selectVisibleTasks(), never raw task state.
 * Case-insensitive match over id, title, and description.
 */
export function searchVisibleTasks(visibleTasks: Task[], query: string): Task[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return visibleTasks.filter(task =>
    task.id.toLowerCase().includes(q) ||
    task.title.toLowerCase().includes(q) ||
    (task.description ?? '').toLowerCase().includes(q)
  );
}

/* RLS: WITH CHECK (is_tier1(auth.uid()) OR new.department = actor_department())
 *
 * selectAssignableUsers() deleted alongside USERS. Its authorization contract
 * — Tier 1 gets the whole roster, everyone else gets a hard department-scoped
 * exclusion (absent from the array, not merely disabled in the UI) — now lives
 * in fetchAssignableProfiles() (app/actions/task.actions.ts), where it is
 * enforced server-side against public.profiles rather than in the client
 * bundle over a static array. Moving it there is a strengthening, not a
 * relaxation: a client-side filter can be bypassed by anyone who can edit the
 * request; a Server Action's cannot.
 */

/**
 * selectVisibleArmoryAssets() — Sprint 12, mirrors selectVisibleTasks()'s
 * silo rule exactly: Tier 1 sees every asset; everyone else sees only
 * assets whose department slug matches their own. An asset with no
 * department (or an unrecognized one) resolves to 'unassigned' via
 * toDepartmentSlug() and is therefore Tier-1 exclusive, same as an
 * unassigned task.
 */
export function selectVisibleArmoryAssets(currentUser: User, assets: ArmoryAsset[]): ArmoryAsset[] {
  if (isExecutive(currentUser)) return assets;

  const userDeptSlug = toDepartmentSlug(currentUser.department);
  return assets.filter(asset => {
    const assetDeptSlug = toDepartmentSlug(asset.department);
    if (assetDeptSlug === 'unassigned') return false;
    return assetDeptSlug === userDeptSlug;
  });
}

export type ResolvedAttachment =
  | { status: 'ok'; id: string; asset: ArmoryAsset }
  | { status: 'restricted'; id: string }
  | { status: 'missing'; id: string };

/**
 * resolveTaskAttachments() — Sprint 12. Resolves a task's attachmentIds
 * against ARMORY_ASSETS at render time, by reference only (never
 * duplicates asset data onto the task). An id that doesn't exist in
 * ARMORY_ASSETS resolves to 'missing'; an id that exists but falls
 * outside the caller's selectVisibleArmoryAssets() scope resolves to
 * 'restricted' (caller must not leak the asset's title/subtitle for
 * these — id only).
 */
/**
 * `assets` is now injected by the caller rather than read from a module-level
 * mock array — the caller fetches the live public.armory_assets rows. Passing
 * an empty array is legitimate (nothing fetched yet / no assets exist) and
 * correctly resolves every attachment to 'missing' rather than throwing.
 */
export function resolveTaskAttachments(currentUser: User, task: Task, assets: ArmoryAsset[]): ResolvedAttachment[] {
  const ids = task.attachmentIds ?? [];
  const visibleIds = new Set(selectVisibleArmoryAssets(currentUser, assets).map(a => a.id));

  return ids.map(id => {
    const asset = assets.find(a => a.id === id);
    if (!asset) return { status: 'missing', id };
    if (!visibleIds.has(id)) return { status: 'restricted', id };
    return { status: 'ok', id, asset };
  });
}

/** GHS formatter — every financial figure flows through this single point. */
/**
 * THE single currency formatter for this application. Output is exactly
 * `GH₵0.00` — Bank of Ghana symbol, two decimal places, locale grouping.
 *
 * This replaces two divergent implementations that previously coexisted:
 * this function (bare `₵`, zero decimals, hand-concatenated) and a separate
 * Intl-based one local to FinancialLedger.tsx (`GH₵`, zero decimals) — so
 * the same amount rendered differently depending on which screen you were
 * looking at. FinancialLedger now imports this one.
 *
 * Intl.NumberFormat rather than string interpolation so negatives place the
 * sign correctly (`-GH₵500.00`, not `GH₵-500.00`) and grouping stays
 * locale-correct. Non-finite input coerces to 0 rather than rendering
 * "GH₵NaN".
 */
const GHS_FORMATTER = new Intl.NumberFormat('en-GH', {
  style: 'currency',
  currency: 'GHS',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function ghs(amount: number): string {
  return GHS_FORMATTER.format(Number.isFinite(amount) ? amount : 0);
}

// ─── Knowledge Vault / SOP Wiki ─────────────────────────────────────────────
//
// SOPDocument, SOP_DOCUMENTS, selectVisibleSOPDocuments() and
// selectLinkedSOPs() DELETED (audit finding W-2).
//
// SOP_DOCUMENTS was seven fabricated wiki entries -- including a
// "Credential Rotation & Secrets Policy" and an "Incident Response
// Playbook" -- rendered to operators as though they were this firm's real
// procedures. public.armory_documents holds the genuine records and is read
// via fetchArmoryDocuments() (app/actions/armory.actions.ts). Both consumer
// surfaces now use it: components/KnowledgeVault.tsx and, as of this change,
// the Linked SOPs section of components/TaskPanel.tsx.
//
// The two selectors went with it. Their clearance ceiling (Tier 1 sees all,
// Tier 3 sees only Tier 3) is now enforced by RLS on armory_documents
// (get_user_tier() <= minimum_tier) -- server-side, where it cannot be
// bypassed, rather than in the client bundle. The live table also has no
// `category` or `author` column, so the mock shape could not have been
// mapped onto it without inventing fields.

/* RLS: column-level grant — profit_share visible only via tier1 view */
export function selectPublicUser(user: User): User {
  const copy = { ...user };
  delete copy.profitShare;
  return copy;
}

/* RLS: directory SELECT restricted to is_tier1(auth.uid()) */
// Returns [] (not mock USERS data) for an authorized executive — no live
// directory backend exists yet, and an honest empty list is preferable to
// fake teammates per the UI Integrity Doctrine. `null` is still the
// distinct "not authorized to view this at all" signal for non-executives
// — that's real RBAC, not mock data, and stays unchanged.
export function selectDirectory(currentUser: User): User[] | null {
  if (isExecutive(currentUser)) return [];
  return null;
}

export interface ExecutiveMetrics {

  totalActive: number;
  totalCompleted: number;
  overdueCount: number;
  perDepartment: Record<string, number>;
}

/**
 * deriveExecutiveMetrics() — Sprint 3, Tier 1 exclusive.
 *
 * Pure derivation: computes every metric fresh from the supplied
 * `visibleTasks` array at render time. No stored/cached counters are
 * ever persisted — callers must re-invoke this on every render with the
 * current task snapshot (e.g. via useMemo keyed on the task array).
 *
 * Expects `visibleTasks` to already be the output of selectVisibleTasks()
 * (optionally further scoped by project) — this function performs no
 * tier-based filtering of its own.
 */
export function deriveExecutiveMetrics(visibleTasks: Task[]): ExecutiveMetrics {
  const today = localCalendarDay();

  let totalActive = 0;
  let totalCompleted = 0;
  let overdueCount = 0;
  const perDepartment: Record<string, number> = {};

  visibleTasks.forEach(task => {
    const isCompleted = task.status === 'deployed';
    if (isCompleted) {
      totalCompleted += 1;
    } else {
      totalActive += 1;
      const due = toCalendarDay(task.dueDate);
      if (due && due < today) overdueCount += 1;
    }

    const label = DEPARTMENT_LABELS[toDepartmentSlug(task.department)];
    perDepartment[label] = (perDepartment[label] || 0) + 1;
  });

  return { totalActive, totalCompleted, overdueCount, perDepartment };
}

// ─────────────────────────────────────────────────────────────────────────────
// Sprint 8 — DM Messaging Layer
// ─────────────────────────────────────────────────────────────────────────────

/**
 * makeThreadId() — deterministic thread key for a bilateral DM.
 * Always sorts the two user IDs alphabetically so the same key is
 * produced regardless of call order: makeThreadId('u-z', 'u-a') ===
 * makeThreadId('u-a', 'u-z').
 */
export function makeThreadId(a: string, b: string): string {
  return [a, b].sort().join('__');
}

// INITIAL_DM_THREADS (mock seed conversations, including a fabricated
// Rodney/Nadia thread) removed — DashboardShell.tsx now seeds dmThreads
// from `[]`. sendMessage()/selectMessageableUsers() below are unaffected;
// both operate on whatever thread array is passed in, mock or otherwise.

/**
 * sendMessage() — append-only local stub. Returns a new DMThread[]
 * with the message appended (immutable). Transport is local state only;
 * no network call is made (Sprint 8 scope).
 */
export function sendMessage(
  threads: DMThread[],
  currentUserId: string,
  threadId: string,
  body: string
): DMThread[] {
  const newMsg: DMMessage = {
    id: `${threadId}-${Date.now()}`,
    threadId,
    authorId: currentUserId,
    body,
    createdAt: new Date().toISOString(),
  };

  const idx = threads.findIndex(t => t.threadId === threadId);
  if (idx === -1) return threads; // guard: thread must already exist

  const updated = [...threads];
  updated[idx] = {
    ...updated[idx],
    messages: [...updated[idx].messages, newMsg],
  };
  return updated;
}

/* RLS: USING (is_member(auth.uid(), thread_id)) */
/**
 * selectMessageableUsers() — "New Chat" picker roster.
 *
 * Returns [] unconditionally — no live "list all messageable colleagues"
 * backend exists yet, and per the UI Integrity Doctrine an honest empty
 * picker (with its own empty-state message in MessagesView.tsx) is
 * preferable to the mock USERS roster (Duke/Rodney/Nadia/Kenneth/etc.)
 * standing in for real personnel. The docstring this replaced described a
 * Tier 1/Tier 2 access split that the function body itself never actually
 * implemented (it unconditionally returned the full mock roster minus the
 * caller) — stale documentation, not a behavior this removal changes.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- kept for call-site stability and for when tier-scoped live messaging is wired up
export function selectMessageableUsers(currentUser: User): User[] {
  return [];
}

// ─────────────────────────────────────────────────────────────────────────────
// Sprint 9 — Department Ops Metrics Layer
// ─────────────────────────────────────────────────────────────────────────────

export interface DepartmentMetrics {
  active: number;       // in_progress
  backlog: number;      // backlog
  review: number;       // review
  deployed: number;     // deployed
  /** Tasks not yet deployed with a due date within the next 7 calendar days. */
  upcomingDeadlines: Task[];
  overdueCount: number; // past due date and not deployed
}

/**
 * deriveDepartmentMetrics() — Sprint 9, department command center.
 *
 * Pure derivation from the supplied `visibleTasks` array (must be the
 * output of selectVisibleTasks() — this function performs NO tier-based
 * filtering of its own). All counters are computed fresh on every call;
 * no stored counters are used.
 */
export function deriveDepartmentMetrics(visibleTasks: Task[]): DepartmentMetrics {
  const today = localCalendarDay();
  const sevenDaysOut = addCalendarDays(today, 7);

  let active = 0;
  let backlog = 0;
  let review = 0;
  let deployed = 0;
  let overdueCount = 0;
  const upcomingDeadlines: Task[] = [];

  for (const task of visibleTasks) {
    switch (task.status) {
      case 'in_progress': active++;   break;
      case 'backlog':     backlog++;  break;
      case 'review':      review++;   break;
      case 'deployed':    deployed++; break;
    }

    if (task.status !== 'deployed' && task.dueDate) {
      const due = toCalendarDay(task.dueDate);
      if (due && due < today) {
        overdueCount++;
      } else if (due && due <= sevenDaysOut) {
        upcomingDeadlines.push(task);
      }
    }
  }

  // Sort upcoming deadlines soonest-first
  upcomingDeadlines.sort((a, b) =>
    (toCalendarDay(a.dueDate) ?? '').localeCompare(toCalendarDay(b.dueDate) ?? '')
  );

  return { active, backlog, review, deployed, upcomingDeadlines, overdueCount };
}

// ─── Sprint 11: Audit Log & Notification Selector ───────────────────────────────────

// AuditLogEntry moved to lib/types.ts alongside every other DB-backed entity
// shape, now that public.audit_logs exists. Re-exported here so the many
// existing `import { type AuditLogEntry } from '../lib/data'` call sites
// keep working rather than forcing an unrelated churn across six components.
export type { AuditLogEntry } from './types';

// AUDIT_LOG (mock seed entries, including the fabricated "Unauthorized
// deletion attempt on task EX-002 by Nadia" access-denied log) removed —
// DashboardShell.tsx now seeds auditLog from `[]`. selectNotifications()
// below is unaffected; it derives purely from whatever auditLog array is
// passed in, so an empty seed correctly yields zero notifications rather
// than needing its own separate change.

export function selectNotifications(
  currentUser: User,
  auditLog: AuditLogEntry[],
  tasks: Task[]
): AuditLogEntry[] {
  // L3 ENFORCEMENT: A user must NEVER see a notification for an entity outside their selectVisibleTasks scope.
  const visibleTasks = selectVisibleTasks(currentUser, tasks);
  const visibleTaskIds = new Set(visibleTasks.map(t => t.id));
  const isTier3 = tierAsString(currentUser.tier).includes('Tier 3');

  return auditLog.filter(log => {
    if (log.taskId) {
      // Must be in visibleTasks scope
      if (!visibleTaskIds.has(log.taskId)) return false;

      // MENTION entries are scoped to the mentioned user specifically —
      // not the task assignee. Someone can be @mentioned on a task they
      // aren't assigned to (e.g. a dept-mate looped in for visibility).
      if (log.type === 'MENTION') {
        return log.mentionedUserId === currentUser.id;
      }

      // Tier 3 specific: only show notifications for tasks assigned to them.
      if (isTier3) {
        const task = tasks.find(t => t.id === log.taskId);
        if (task && task.assigneeId !== currentUser.id) return false;
      }
    } else {
      // If there is no taskId (e.g. general access denied log)
      // Access denied logs are strictly for Tier 1 Executives
      if (log.type === 'ACCESS_DENIED' && !isExecutive(currentUser)) {
        return false;
      }
    }
    return true;
  });
}



/**
 * TOP-DOWN EDIT RULE — the single definition, shared by the Task drawer and
 * the Calendar so the two cannot drift.
 *
 * A user may mutate a task's substantive fields (title, priority, due date)
 * only when:
 *   • they created it, OR
 *   • they OUTRANK its creator — numerically LOWER tier, since Tier 1 is the
 *     highest privilege in this model.
 *
 * The direction is the easy thing to get backwards: `currentUser.tier <
 * creatorTier` means a Tier 1 may edit a Tier 2's task, and a Tier 3 may edit
 * nobody's but their own. `>` would invert the entire hierarchy while still
 * type-checking and still looking plausible in review.
 *
 * FAILS CLOSED on unknowns. An unresolvable creator tier (creator outside the
 * caller's readable set, or a task with no created_by) denies the edit rather
 * than defaulting to permitted — the caller cannot prove they outrank someone
 * they cannot see.
 *
 * This is UX FRICTION, not a security control. updateTaskDetails and RLS
 * remain the enforcement point; a disabled input only stops the operator
 * wasting a round trip on a write the server will refuse.
 */
export function canEditTaskFields(
  currentUser: User,
  task: Task,
  /** profiles.id -> tier, from the roster the caller already fetched. */
  tierById: Map<string, number>
): boolean {
  // Creator always retains control of their own task.
  if (task.createdBy && task.createdBy === currentUser.id) return true;

  // No recorded creator: nobody can claim to outrank an unknown.
  if (!task.createdBy) return false;

  const creatorTier = tierById.get(task.createdBy);
  if (creatorTier === undefined) return false; // unresolvable -> denied

  // User.tier is `number | string`; normalise through the canonical helper
  // rather than comparing a possibly-string tier numerically.
  const parsed = Number(tierAsString(currentUser.tier).replace(/[^0-9]/g, ''));
  if (!Number.isFinite(parsed) || parsed === 0) return false;

  // TIER 1 ABSOLUTE AUTHORITY — checked BEFORE the comparison below, because
  // the comparison is what locks them out.
  //
  // Tier 1 operators are co-equals at tier 1, so `parsed < creatorTier`
  // evaluates `1 < 1` -> false for any task created by a peer executive. The
  // strict `<` is correct for every other pair (a Tier 2 must not edit another
  // Tier 2's task), which is why this is an explicit override rather than a
  // relaxation of the operator to `<=` — `2 <= 2` would hand every department
  // head edit rights over their peers' work, which is the opposite of intent.
  const isTierOne = parsed === 1;
  if (isTierOne) return true;

  return parsed < creatorTier;
}
