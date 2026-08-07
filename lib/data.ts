// ClientDeal is no longer imported here — CLIENT_DEALS was the only consumer
// and it has been removed. The interface itself still lives in lib/types.ts
// (ExecutiveVault declares its own local ClientDealRecord for the editable
// table rows), so nothing about the type is lost.
import type { User, Task, TaskStatus, TaskPriority, Project, ArmoryAsset, Department, DMMessage, DMThread, AuditLogEntry } from './types';

/**
 * Closed department taxonomy (Sprint 1). Maps the canonical Department
 * slugs to their legacy Title-Case display labels used throughout the
 * current UI/seed data. This is the single source of truth for the
 * exhaustive union — do not invent departments beyond this set.
 */
export const DEPARTMENT_LABELS: Record<Department, string> = {
  software: 'Software',
  design: 'Design',
  data: 'Data',
  comms: 'Comms & PR',
  'executive-ops': 'Executive Ops',
  unassigned: 'Unassigned',
};


export const AVATAR_MAP: Record<string, string> = {
  'u-dylan': 'DY',
  'u-duke': 'DK',
  'u-rodney': 'RD',
  'u-nadia': 'NA',
  'u-kenneth': 'KN',
  'u-kelvin': 'KV',
};

export const USERS: User[] = [
  { id: 'u-dylan',   name: 'Dylan',   role: 'Executive Director',       initials: 'DY', department: 'Executive Ops', tier: 'Tier 1 — Executive', color: 'bg-indigo-500', email: 'dylan@digitalpoint.com',   emergencyContact: '+233 20 000 0001', profitShare: 20, avatarUrl: '/headshots/Dylan.png'   },
  { id: 'u-duke',    name: 'Duke',    role: 'Executive Director',       initials: 'DK', department: 'Executive Ops', tier: 'Tier 1 — Executive', color: 'bg-blue-500',   email: 'duke@digitalpoint.com',    emergencyContact: '+233 20 000 0002', profitShare: 20, avatarUrl: '/headshots/Duke.png'    },
  { id: 'u-rodney',  name: 'Rodney',  role: 'Lead Software Engineer',   initials: 'RD', department: 'Software',      tier: 'Tier 2 — Department Head', color: 'bg-cyan-400',   email: 'rodney@digitalpoint.com',  isDeptHead: true, emergencyContact: '+233 20 000 0003', profitShare: 10, avatarUrl: '/headshots/Rodney.png'  },
  { id: 'u-nadia',   name: 'Nadia',   role: 'PR Lead',                  initials: 'NA', department: 'Comms & PR',   tier: 'Tier 2 — Department Head', color: 'bg-rose-400',   email: 'nadia@digitalpoint.com',   isDeptHead: true, emergencyContact: '+233 20 000 0006', profitShare: 10, avatarUrl: '/headshots/Nadia.jpeg'  },
  { id: 'u-kenneth', name: 'Kenneth', role: 'Lead UI/UX Architect',     initials: 'KN', department: 'Design',        tier: 'Tier 2 — Department Head', color: 'bg-purple-400', email: 'kenneth@digitalpoint.com', emergencyContact: '+233 20 000 0004', profitShare: 10 },
  { id: 'u-kelvin',  name: 'Kelvin',  role: 'Data Analytics',           initials: 'KV', department: 'Data',          tier: 'Tier 2 — Department Head', color: 'bg-emerald-400',email: 'kelvin@digitalpoint.com',  emergencyContact: '+233 20 000 0005', profitShare: 10 },
  { id: 'u-kwame',   name: 'Kwame',   role: 'Frontend Developer',       initials: 'KW', department: 'Software',      tier: 'Tier 3 — Employee', color: 'bg-cyan-600',   email: 'kwame@digitalpoint.com',   emergencyContact: '+233 20 000 0007', avatarUrl: '/headshots/Kwame.png' },
  { id: 'u-abena',   name: 'Abena',   role: 'Junior PR Specialist',     initials: 'AB', department: 'Comms & PR',   tier: 'Tier 3 — Employee', color: 'bg-rose-600',   email: 'abena@digitalpoint.com',   emergencyContact: '+233 20 000 0008' },
  { id: 'u-kofi',    name: 'Kofi',    role: 'UI Designer',              initials: 'KF', department: 'Design',        tier: 'Tier 3 — Employee', color: 'bg-purple-600', email: 'kofi@digitalpoint.com',    emergencyContact: '+233 20 000 0009' },
  { id: 'u-yeboa',   name: 'Yeboa',   role: 'Data Engineer',            initials: 'YB', department: 'Data',          tier: 'Tier 3 — Employee', color: 'bg-emerald-600',email: 'yeboa@digitalpoint.com',   emergencyContact: '+233 20 000 0010' },
];

export const PROJECTS: Project[] = [
  { id: 'web-redesign', label: 'Corporate Website Redesign', tag: 'WEB' },
  { id: 'gov-ai', label: 'Gov AI Tender', tag: 'GOV' },
];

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

export const REVENUE_SHARES = [
  { role: 'Corporate War Chest', share: 20 },
  { role: 'Dylan — Executive Director', share: 20, userId: 'u-dylan' },
  { role: 'Duke — Executive Director', share: 20, userId: 'u-duke' },
  { role: 'Rodney — Lead Software Engineer', share: 10, userId: 'u-rodney' },
  { role: 'Kenneth — Lead UI/UX Architect', share: 10, userId: 'u-kenneth' },
  { role: 'Kelvin — Data Analytics', share: 10, userId: 'u-kelvin' },
];

export const GLOBAL_WAR_CHEST = 142500;

export const DEPARTMENTS = ['Software', 'Design', 'Data', 'Comms & PR', 'Executive Ops', 'COMPANY-WIDE'];

export function getUserById(id: string): User | undefined {
  return USERS.find(u => u.id === id);
}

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

/**
 * Safe date formatter. Previously this passed straight to `new Date(d)` with
 * no guard: an empty string, null, or malformed value produced an Invalid
 * Date, and toLocaleDateString() renders that as the literal text
 * "Invalid Date" in the UI rather than throwing — a silent failure that
 * looks like real content. Now returns an em-dash placeholder instead.
 */
export function fmtDate(d: string | null | undefined): string {
  if (!d) return '—';
  const parsed = new Date(d);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * The set of legacy/display department labels currently recognized as
 * valid, mapped against the closed Department taxonomy. Any value not
 * found here (or missing entirely) is considered "unknown" and will be
 * coerced to 'unassigned' by normalizeTask().
 */
const KNOWN_DEPARTMENT_LABELS = new Set(Object.values(DEPARTMENT_LABELS));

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
 *   - parentTaskId/dueDate/projectId: no backend equivalent yet; left
 *     null/undefined. Sub-task rollups, due-date sorting, and
 *     project-scoped views will not reflect anything real against live
 *     data until the schema grows these columns.
 *   - priority (on the row) has no destination field on Task at all yet
 *     and is dropped here.
 */
export function mapTaskRowToTask(row: { id: string; display_id: string; title: string; department: string; status: string; created_by: string; due_date?: string | null; assignee_id?: string | null; parent_task_id?: string | null; description?: string | null; priority?: string | null }): Task {
  return {
    id: row.display_id || row.id,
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
    // BUG FIX (due_date lifecycle): this was hardcoded `undefined`, which
    // silently discarded a column that does exist on public.tasks — so even
    // a correctly-saved date rendered as blank/"unassigned" in the Task
    // modal. Now passed through. `null` (column set but empty) is
    // normalised to `undefined` because Task.dueDate is `string | undefined`,
    // and every consumer already tests it with a truthy check.
    dueDate: row.due_date ?? undefined,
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
    projectId: undefined,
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
function toDepartmentSlug(value: string | undefined | null): Department {
  if (!value) return 'unassigned';
  const lower = value.toLowerCase();

  // Case 1: value is already a canonical slug (e.g. 'software').
  if (lower in DEPARTMENT_LABELS) return lower as Department;

  // Case 2: value is a legacy Title-Case display label (e.g. 'Software').
  if (LABEL_TO_SLUG[lower]) return LABEL_TO_SLUG[lower];

  // Case 3: unrecognized — crash-proof fallback.
  return 'unassigned';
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

/* RLS: WITH CHECK (is_tier1(auth.uid()) OR new.department = actor_department()) */
export function selectAssignableUsers(currentUser: User | undefined, taskDepartment: string): User[] {
  // Guard against guest access
  if (!currentUser) return [];

  // Tier 1 Rule: executives may reassign a task to any member of the roster.
  if (isExecutive(currentUser)) return USERS;

  // Tier 2 Rule: department-scoped roster only. Members outside the task's
  // department are completely absent from the returned array — this is a
  // hard exclusion, not a UI-level disabled state.
  const taskDeptSlug = toDepartmentSlug(taskDepartment);
  return USERS.filter(u => toDepartmentSlug(u.department) === taskDeptSlug);
}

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

export interface SOPDocument {
  id: string;
  title: string;
  category: 'Engineering' | 'Security' | 'Operations';
  /** Title-Case, mirrors ArmoryAsset.department — used for Task-drawer relevance matching only, not a hard visibility gate (clearanceTier is). */
  department?: string;
  /** Minimum clearance required to view — Tier 1 is the MOST restrictive (executive-only), Tier 3 the least (visible to everyone). */
  clearanceTier: 'Tier 1' | 'Tier 2' | 'Tier 3';
  author: string; // USERS id
  lastUpdated: string;
  /** Markdown-lite: blank-line paragraphs, "- " list items, ```fenced``` code blocks, **bold** inline. */
  content: string;
}

export const SOP_DOCUMENTS: SOPDocument[] = [
  {
    id: 'sop-1',
    title: 'Next.js Deployment Runbook',
    category: 'Engineering',
    department: 'Software',
    clearanceTier: 'Tier 3',
    author: 'u-rodney',
    lastUpdated: 'Jul 14, 2026',
    content:
`Standard steps for shipping a build to production. Follow in order — do not skip the type-check step.

**Pre-flight checklist**
- Confirm \`main\` is green in CI
- Run \`npx tsc --noEmit\` locally with zero errors
- Confirm no pending Supabase migrations

Build and verify:

\`\`\`
npx next build
npx next start
\`\`\`

If the build succeeds, tag the release and notify #eng-releases. **Never deploy on a Friday after 3pm** without Duke or Dylan's sign-off.`,
  },
  {
    id: 'sop-2',
    title: 'Database Migration & RLS Protocol',
    category: 'Engineering',
    department: 'Software',
    clearanceTier: 'Tier 2',
    author: 'u-rodney',
    lastUpdated: 'Jun 30, 2026',
    content:
`All schema changes go through a reviewed migration file — never a manual edit against production.

**Required steps**
- Write the migration locally and test against a staging copy
- Confirm Row Level Security (RLS) policies cover every new table
- Get a second engineer to review the policy, not just the schema

\`\`\`
supabase migration new add_table_name
supabase db push
\`\`\`

RLS gaps are treated as **security incidents**, not bugs — escalate immediately per the Incident Response Playbook.`,
  },
  {
    id: 'sop-3',
    title: 'Credential Rotation & Secrets Policy',
    category: 'Security',
    department: 'Executive Ops',
    clearanceTier: 'Tier 1',
    author: 'u-dylan',
    lastUpdated: 'Jul 01, 2026',
    content:
`Executive-only. Rotation cadence and handling rules for all shared credentials (Armory sealed assets, API keys, admin logins).

**Rotation cadence**
- Admin/root credentials — every 90 days
- Third-party API keys — every 180 days or immediately on staff offboarding

Never share a live credential over Messages or email — use a sealed Armory asset with clearance restricted to the relevant department. **Any suspected leak triggers immediate rotation**, no exceptions, regardless of how minor it seems.`,
  },
  {
    id: 'sop-4',
    title: 'Incident Response Playbook',
    category: 'Security',
    department: 'Executive Ops',
    clearanceTier: 'Tier 2',
    author: 'u-duke',
    lastUpdated: 'Jun 18, 2026',
    content:
`How department heads triage and escalate a suspected security or data incident.

**First 15 minutes**
- Contain — revoke the affected credential or access path
- Document what you observed, with timestamps
- Escalate to an executive (Tier 1) immediately — do not wait for a full write-up

\`\`\`
Severity: LOW | MEDIUM | HIGH | CRITICAL
Escalation: CRITICAL and HIGH page an executive within 15 minutes
\`\`\`

**Never attempt to quietly patch and move on** — every incident gets logged in the audit trail regardless of outcome.`,
  },
  {
    id: 'sop-5',
    title: 'Client Onboarding Checklist',
    category: 'Operations',
    department: 'Comms & PR',
    clearanceTier: 'Tier 3',
    author: 'u-nadia',
    lastUpdated: 'Jul 08, 2026',
    content:
`Steps for bringing a new client into Client Intelligence and getting the first deal recorded correctly.

**Checklist**
- Confirm signed SOW on file before creating the deal record
- Log the client + deal in Client Intelligence with an assigned Owner
- Schedule the first check-in within 5 business days

Keep **Last Contacted** and **Next Action** current after every call — a stale deal record is treated as an unowned deal at the weekly review.`,
  },
  {
    id: 'sop-6',
    title: 'Design Handoff & QA Process',
    category: 'Operations',
    department: 'Design',
    clearanceTier: 'Tier 3',
    author: 'u-kenneth',
    lastUpdated: 'Jul 05, 2026',
    content:
`How a design moves from Figma into an engineering-ready task.

**Handoff steps**
- Attach the final Figma link as an Armory asset before marking the task "Review"
- Confirm spacing/typography tokens match the design system — no ad-hoc values
- Get one Software engineer to confirm feasibility before sign-off

A design is only "Deployed" once **both** the designer and the implementing engineer have confirmed the live result matches spec.`,
  },
  {
    id: 'sop-7',
    title: 'Analytics Event Naming Convention',
    category: 'Engineering',
    department: 'Data',
    clearanceTier: 'Tier 3',
    author: 'u-kelvin',
    lastUpdated: 'Jun 22, 2026',
    content:
`Naming rules for every tracked event, so dashboards stay comparable across projects.

**Format**
- \`snake_case\`, verb first: \`viewed_page\`, not \`page_view\`
- Never reuse an event name across two different meanings

\`\`\`
viewed_page
submitted_form
completed_task
\`\`\`

Propose new event names in #data-analytics before shipping — **retroactive renames break historical dashboards**.`,
  },
];

/**
 * selectVisibleSOPDocuments() — clearance is a ceiling model, the inverse of
 * selectVisibleArmoryAssets()'s department silo: Tier 1 is the MOST
 * privileged and sees every doc; Tier 2 sees Tier 2 + Tier 3 docs; Tier 3
 * sees only Tier 3 docs. A missing currentUser (e.g. a host component that
 * hasn't wired the prop through yet) falls back to the least-privileged
 * view rather than leaking restricted docs.
 */
export function selectVisibleSOPDocuments(currentUser: User | undefined, docs: SOPDocument[]): SOPDocument[] {
  if (!currentUser) return docs.filter(d => d.clearanceTier === 'Tier 3');
  if (tierAsString(currentUser.tier).includes('Tier 1')) return docs;
  if (tierAsString(currentUser.tier).includes('Tier 2')) return docs.filter(d => d.clearanceTier !== 'Tier 1');
  return docs.filter(d => d.clearanceTier === 'Tier 3');
}

/**
 * selectLinkedSOPs() — composes selectVisibleSOPDocuments() (clearance) with
 * a department-relevance match against the given task department, for the
 * Task Drawer's "Linked SOPs" section. Always clearance-filters first, so a
 * caller can never accidentally surface a restricted doc just because it
 * matches the task's department.
 */
export function selectLinkedSOPs(currentUser: User | undefined, docs: SOPDocument[], taskDepartment: string): SOPDocument[] {
  const visible = selectVisibleSOPDocuments(currentUser, docs);
  const slug = toDepartmentSlug(taskDepartment);
  return visible.filter(d => d.department && toDepartmentSlug(d.department) === slug);
}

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
  const today = new Date();
  today.setHours(0, 0, 0, 0);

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
      if (task.dueDate) {
        const due = new Date(task.dueDate);
        if (due < today) overdueCount += 1;
      }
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
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const sevenDaysOut = new Date(today);
  sevenDaysOut.setDate(today.getDate() + 7);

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
      const due = new Date(task.dueDate);
      if (due < today) {
        overdueCount++;
      } else if (due <= sevenDaysOut) {
        upcomingDeadlines.push(task);
      }
    }
  }

  // Sort upcoming deadlines soonest-first
  upcomingDeadlines.sort((a, b) =>
    new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime()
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

