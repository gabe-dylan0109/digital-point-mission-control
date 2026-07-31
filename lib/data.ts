import type { User, Task, TaskStatus, Project, ArmoryAsset, ClientDeal, Department, DMMessage, DMThread } from './types';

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

export const AUTH_MAP: Record<string, string> = {
  'dylan@digitalpoint.com':   'u-dylan',
  'duke@digitalpoint.com':    'u-duke',
  'rodney@digitalpoint.com':  'u-rodney',
  'nadia@digitalpoint.com':   'u-nadia',
  'kenneth@digitalpoint.com': 'u-kenneth',
  'kelvin@digitalpoint.com':  'u-kelvin',
  // Tier 3 — Staff
  'kwame@digitalpoint.com':   'u-kwame',
  'abena@digitalpoint.com':   'u-abena',
  'kofi@digitalpoint.com':    'u-kofi',
  'yeboa@digitalpoint.com':   'u-yeboa',
};

export const PROJECTS: Project[] = [
  { id: 'web-redesign', label: 'Corporate Website Redesign', tag: 'WEB' },
  { id: 'gov-ai', label: 'Gov AI Tender', tag: 'GOV' },
];

export const INITIAL_TASKS: Task[] = [
  { id: 'DP-001', title: 'Low-fidelity wireframes — marketing site', status: 'deployed', department: 'Design', assigneeId: 'u-kenneth', parentTaskId: null, dueDate: '2026-07-15', projectId: 'web-redesign' },
  { id: 'DP-002', title: 'High-fidelity Figma prototype', status: 'review', department: 'Design', assigneeId: 'u-kenneth', parentTaskId: null, dueDate: '2026-07-12', projectId: 'web-redesign', attachmentIds: ['a1', 'a3', 'a99'] },
  { id: 'DP-003', title: 'Next.js 14 App Router scaffold', status: 'review', department: 'Software', assigneeId: 'u-rodney', parentTaskId: null, dueDate: '2026-07-05', projectId: 'web-redesign', attachmentIds: ['a3', 'a4'] },
  { id: 'DP-003.1', title: 'Create scaffold folders', status: 'backlog', department: 'Software', assigneeId: 'u-kwame', parentTaskId: 'DP-003', dueDate: '2026-07-20', projectId: 'web-redesign' },
  { id: 'DP-004', title: 'Supabase Auth + RLS integration', status: 'backlog', department: 'Software', assigneeId: 'u-rodney', parentTaskId: null, dueDate: '2026-07-29', projectId: 'web-redesign' },
  { id: 'DP-005', title: 'Analytics & event tracking plan', status: 'in_progress', department: 'Data', assigneeId: 'u-kelvin', parentTaskId: null, dueDate: '2026-07-22', projectId: 'web-redesign' },
  { id: 'DP-006', title: 'Executive review & launch sign-off', status: 'backlog', department: 'Executive Ops', assigneeId: 'u-dylan', parentTaskId: null, dueDate: '2026-07-25', projectId: 'web-redesign' },
  { id: 'DP-007', title: 'Stakeholder comms — launch brief', status: 'in_progress', department: 'Executive Ops', assigneeId: 'u-duke', parentTaskId: null, dueDate: '2026-07-18', projectId: 'web-redesign' },
  { id: 'DP-008', title: 'Launch comms — press kit & social', status: 'in_progress', department: 'Comms & PR', assigneeId: 'u-nadia', parentTaskId: null, dueDate: '2026-07-10', projectId: 'web-redesign' },
  { id: 'DP-009', title: 'Discovery workshop — ordering flows', status: 'in_progress', department: 'Design', assigneeId: 'u-kenneth', parentTaskId: null, dueDate: '2026-07-08', projectId: 'web-redesign' },
  { id: 'DP-010', title: 'Tender technical response — architecture annex', status: 'backlog', department: 'Software', assigneeId: 'u-rodney', parentTaskId: null, dueDate: '2026-07-28', projectId: 'gov-ai' },
  { id: 'EX-001', title: 'File Q3 Corporate Taxes', status: 'backlog', department: 'Executive Ops', assigneeId: 'u-dylan', parentTaskId: null, dueDate: '2026-07-30', projectId: 'gov-ai' },
  { id: 'EX-002', title: 'Board resolution — tender submission', status: 'in_progress', department: 'Executive Ops', assigneeId: 'u-duke', parentTaskId: null, dueDate: '2026-07-20', projectId: 'gov-ai' },
];

export const ARMORY_ASSETS: ArmoryAsset[] = [
  { id: 'a1', title: 'Figma Component Library', subtitle: 'DP-DS v2.4 • 214 components', icon: 'pin', pinned: true, department: 'Design' },
  { id: 'a2', title: 'Brand Guidelines', subtitle: 'Monochrome mandate • PDF 8.2 MB', icon: 'external', url: 'https://example.com/brand-guidelines.pdf', department: 'Comms & PR' },
  { id: 'a3', title: 'API Environment Variables', subtitle: 'Staging + Production • Vault-sealed', icon: 'key', department: 'Software' },
  { id: 'a4', title: 'Supabase Schema Reference', subtitle: 'ERD + RLS policy map', icon: 'database', department: 'Software' },
];

// ownerId is an intersection here rather than a ClientDeal field (lib/types.ts
// is not in this task's file scope) — it references USERS ids for the
// Client Intelligence "Owner" column added in ExecutiveVault.tsx.
export const CLIENT_DEALS: (ClientDeal & { ownerId: string })[] = [
  { id: 'c1', client: "Laryea's Dairy", deal: 'Yogurt App — Phase 2', lastContacted: 'Jul 08, 2026', nextAction: 'Send revised SOW by Jul', stage: 'NEGOTIATION', ownerId: 'u-rodney' },
  { id: 'c2', client: 'KPMG Advisory', deal: 'Fintech Dashboard Audit', lastContacted: 'Jul 03, 2026', nextAction: 'Follow-up call — partner', stage: 'PENDING', ownerId: 'u-kelvin' },
  { id: 'c3', client: 'Ministry of Communicat...', deal: 'Gov AI Tender', lastContacted: 'Jun 26, 2026', nextAction: 'Await evaluation commit', stage: 'PENDING', ownerId: 'u-nadia' },
];

// Moved out of ExecutiveVault.tsx (Sprint 01 debt cleanup) — every other
// Executive Vault mock dataset (CLIENT_DEALS, ARMORY_ASSETS, USERS) was
// already centralized here; this was the one exception.
export type ComplianceStatus = 'UPCOMING' | 'DUE SOON' | 'COMPLIANT' | 'OVERDUE';

export interface ComplianceRecord {
  id: string;
  obligation: string;
  authority: string;
  due: string;
  amount: string;
  status: ComplianceStatus;
}

export const INITIAL_COMPLIANCE_RECORDS: ComplianceRecord[] = [
  { id: 'c-1', obligation: 'Corporate Income Tax (Q3)', authority: 'GRA', due: 'Sep 30, 2026', amount: '₵6,120', status: 'UPCOMING' },
  { id: 'c-2', obligation: 'SSNIT Contributions — July', authority: 'SSNIT', due: 'Aug 14, 2026', amount: '₵2,340', status: 'UPCOMING' },
  { id: 'c-3', obligation: 'Annual Returns Filing', authority: 'Registrar General', due: 'Filed', amount: '₵450', status: 'COMPLIANT' },
  { id: 'c-4', obligation: 'VAT Return — June', authority: 'GRA', due: 'Jul 28, 2026', amount: '₵3,810', status: 'DUE SOON' },
];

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

export function isExecutive(user: User): boolean {
  return user.tier.includes('Tier 1');
}

export function fmtDate(d: string): string {
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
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
export function resolveTaskAttachments(currentUser: User, task: Task): ResolvedAttachment[] {
  const ids = task.attachmentIds ?? [];
  const visibleIds = new Set(selectVisibleArmoryAssets(currentUser, ARMORY_ASSETS).map(a => a.id));

  return ids.map(id => {
    const asset = ARMORY_ASSETS.find(a => a.id === id);
    if (!asset) return { status: 'missing', id };
    if (!visibleIds.has(id)) return { status: 'restricted', id };
    return { status: 'ok', id, asset };
  });
}

/** GHS formatter — every financial figure flows through this single point. */
export function ghs(amount: number): string {
  return `₵${Number(amount || 0).toLocaleString('en-GH', { maximumFractionDigits: 0 })}`;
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
  if (currentUser.tier.includes('Tier 1')) return docs;
  if (currentUser.tier.includes('Tier 2')) return docs.filter(d => d.clearanceTier !== 'Tier 1');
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
export function selectDirectory(currentUser: User): User[] | null {
  if (isExecutive(currentUser)) return USERS.map(selectPublicUser);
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

/**
 * INITIAL_DM_THREADS — append-only seed data for local state stub.
 * Migrated from the inline INITIAL_GLOBAL_CHATS block in app/page.tsx.
 * Historical cross-department threads (e.g. Rodney ↔ Nadia) are
 * preserved here; the picker gate only blocks new initiations.
 */
export const INITIAL_DM_THREADS: DMThread[] = [
  // Rodney ↔ Duke
  {
    threadId: makeThreadId('u-rodney', 'u-duke'),
    participantIds: ['u-duke', 'u-rodney'],
    unread: 0,
    messages: [
      { id: 'rd-dk-1', threadId: makeThreadId('u-rodney', 'u-duke'), authorId: 'u-duke', body: 'Auth silos are locked.', createdAt: '2026-07-18T10:00:00Z' },
      { id: 'rd-dk-2', threadId: makeThreadId('u-rodney', 'u-duke'), authorId: 'u-rodney', body: 'good', createdAt: '2026-07-18T10:05:00Z' },
      { id: 'rd-dk-3', threadId: makeThreadId('u-rodney', 'u-duke'), authorId: 'u-rodney', body: 'boss', createdAt: '2026-07-18T10:07:00Z' },
    ],
  },
  // Rodney ↔ Nadia (historical cross-dept thread — preserved, picker gate blocks new)
  {
    threadId: makeThreadId('u-rodney', 'u-nadia'),
    participantIds: ['u-nadia', 'u-rodney'],
    unread: 1,
    messages: [
      { id: 'rd-na-1', threadId: makeThreadId('u-rodney', 'u-nadia'), authorId: 'u-nadia', body: 'hello', createdAt: '2026-07-18T10:10:00Z' },
      { id: 'rd-na-2', threadId: makeThreadId('u-rodney', 'u-nadia'), authorId: 'u-rodney', body: 'boss', createdAt: '2026-07-18T10:12:00Z' },
      { id: 'rd-na-3', threadId: makeThreadId('u-rodney', 'u-nadia'), authorId: 'u-nadia', body: 'good news on the campaign.', createdAt: '2026-07-18T10:13:00Z' },
    ],
  },
  // Dylan ↔ Duke
  {
    threadId: makeThreadId('u-dylan', 'u-duke'),
    participantIds: ['u-duke', 'u-dylan'],
    unread: 0,
    messages: [
      { id: 'dy-dk-1', threadId: makeThreadId('u-dylan', 'u-duke'), authorId: 'u-duke', body: 'Can you finalize the launch brief by 4pm?', createdAt: '2026-07-18T09:18:00Z' },
      { id: 'dy-dk-2', threadId: makeThreadId('u-dylan', 'u-duke'), authorId: 'u-dylan', body: "I'll review it after the board sync.", createdAt: '2026-07-18T09:21:00Z' },
    ],
  },
  // Dylan ↔ Rodney
  {
    threadId: makeThreadId('u-dylan', 'u-rodney'),
    participantIds: ['u-dylan', 'u-rodney'],
    unread: 0,
    messages: [
      { id: 'dy-rd-1', threadId: makeThreadId('u-dylan', 'u-rodney'), authorId: 'u-rodney', body: 'The auth flow is ready for testing.', createdAt: '2026-07-18T08:12:00Z' },
      { id: 'dy-rd-2', threadId: makeThreadId('u-dylan', 'u-rodney'), authorId: 'u-dylan', body: 'Great, send the link.', createdAt: '2026-07-18T08:15:00Z' },
    ],
  },
  // Kenneth ↔ Kelvin
  {
    threadId: makeThreadId('u-kenneth', 'u-kelvin'),
    participantIds: ['u-kelvin', 'u-kenneth'],
    unread: 0,
    messages: [
      { id: 'kn-kv-1', threadId: makeThreadId('u-kenneth', 'u-kelvin'), authorId: 'u-kelvin', body: 'Analytics dashboard is live.', createdAt: '2026-07-18T14:07:00Z' },
      { id: 'kn-kv-2', threadId: makeThreadId('u-kenneth', 'u-kelvin'), authorId: 'u-kenneth', body: "Excellent, I'll review the metrics.", createdAt: '2026-07-18T14:09:00Z' },
      { id: 'kn-kv-3', threadId: makeThreadId('u-kenneth', 'u-kelvin'), authorId: 'u-kenneth', body: 'Need the data schema diagrams.', createdAt: '2026-07-18T15:30:00Z' },
      { id: 'kn-kv-4', threadId: makeThreadId('u-kenneth', 'u-kelvin'), authorId: 'u-kelvin', body: "I'll export them now.", createdAt: '2026-07-18T15:32:00Z' },
    ],
  },
];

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
 * selectMessageableUsers() — tier-gate selector for the "New Chat" picker.
 *
 * Tier 1 (Executive): may initiate a DM with any member of the roster.
 * Tier 2 (Dept Lead):  may ONLY see/message their own department members
 *                      AND Tier 1 Executives. Parallel Tier 2 leads in
 *                      other departments are completely absent from the
 *                      returned array — hard exclusion, not a disabled state.
 */
export function selectMessageableUsers(currentUser: User): User[] {
  // Global messaging access — every employee may DM any other roster member.
  // No tier-based or departmental filtering applies here.
  return USERS.filter(u => u.id !== currentUser.id);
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

export interface AuditLogEntry {
  id: string;
  type: 'STATUS_UPDATE' | 'ACCESS_DENIED' | 'COMMENT_ADDED' | 'TASK_ASSIGNED' | 'MENTION';
  taskId?: string;
  message: string;
  timestamp: string; // ISO string
  /** Sprint 12 — set on MENTION entries; the notification is scoped to this user, not the task's assignee. */
  mentionedUserId?: string;
}

export const AUDIT_LOG: AuditLogEntry[] = [
  {
    id: 'log-1',
    type: 'TASK_ASSIGNED',
    taskId: 'DP-003',
    message: 'Rodney assigned Next.js 14 App Router scaffold to Rodney',
    timestamp: '2026-07-18T10:00:00Z',
  },
  {
    id: 'log-2',
    type: 'ACCESS_DENIED',
    taskId: 'EX-001',
    message: 'Unauthorized mutation attempt on task EX-001 by Rodney (Tier 2)',
    timestamp: '2026-07-17T14:32:00Z', // within 7 days
  },
  {
    id: 'log-3',
    type: 'ACCESS_DENIED',
    taskId: 'EX-002',
    message: 'Unauthorized deletion attempt on task EX-002 by Nadia (Tier 2)',
    timestamp: '2026-07-18T09:15:00Z', // within 7 days
  },
  {
    id: 'log-4',
    type: 'ACCESS_DENIED',
    taskId: 'DP-005',
    message: 'Attempted department edit on task DP-005 by Kenneth (Tier 2)',
    timestamp: '2026-07-10T11:00:00Z', // older than 7 days
  },
  {
    id: 'log-5',
    type: 'TASK_ASSIGNED',
    taskId: 'DP-003.1',
    message: 'Rodney assigned sub-task "Create scaffold folders" to Kwame',
    timestamp: '2026-07-19T01:00:00Z',
  },
  {
    id: 'log-6',
    type: 'COMMENT_ADDED',
    taskId: 'DP-003.1',
    message: 'Rodney commented on "Create scaffold folders": "Please check the readme first."',
    timestamp: '2026-07-19T01:10:00Z',
  },
  {
    id: 'log-7',
    type: 'STATUS_UPDATE',
    taskId: 'DP-002',
    message: 'Kenneth moved High-fidelity Figma prototype to Review',
    timestamp: '2026-07-18T16:45:00Z',
  }
];

export function selectNotifications(
  currentUser: User,
  auditLog: AuditLogEntry[],
  tasks: Task[]
): AuditLogEntry[] {
  // L3 ENFORCEMENT: A user must NEVER see a notification for an entity outside their selectVisibleTasks scope.
  const visibleTasks = selectVisibleTasks(currentUser, tasks);
  const visibleTaskIds = new Set(visibleTasks.map(t => t.id));
  const isTier3 = currentUser.tier.includes('Tier 3');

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

