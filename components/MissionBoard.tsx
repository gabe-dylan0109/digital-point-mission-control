'use client';

import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useOptimisticAction } from '../hooks/useOptimisticAction';
import type { Task, TaskStatus, TaskPriority, User } from '../lib/types';

/** Canonical priority vocabulary — uppercase, matching the DB column. */
const TASK_PRIORITIES: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
import {
  DEPARTMENTS, fmtDate, isExecutive, selectVisibleTasks, deriveExecutiveMetrics, toDepartmentSlug,
  applyFilters, searchVisibleTasks, EMPTY_TASK_FILTERS, tierAsString, findDuplicateTaskTitle, toCalendarDay,
  type AuditLogEntry, type TaskFilterState,
} from '../lib/data';
import TaskPanel from './TaskPanel';
import ExecutiveMetricBar from './ExecutiveMetricBar';
import { createTask, updateTaskStatus, fetchAssignableProfiles, fetchSubtaskRollups, type AssignableProfileRow, type SubtaskRollup } from '../app/actions/task.actions';
import { fetchProjects, createProject, cancelProject, type ProjectRow } from '../app/actions/project.actions';
import { isDailyOperatorProjectStatus, isCancellableProjectStatus } from '../lib/project.constants';
import {
  Search, X, LayoutGrid, Mountain, SlidersHorizontal, Plus
} from 'lucide-react';

/**
 * WORKLOAD TERRAIN (DP-3D-ENCODING-05) — the ONLY 3D view.
 *
 * The 3D Topology encoding (TopologyCanvas, Orb, TimeDepthView,
 * TimeDepthPrism, lib/topology/derive.ts, types/topology.ts) is deprecated and
 * DELETED, not commented out. It was a per-task orb view with a Past/Future
 * date scrubber; the terrain is an aggregate view whose whole premise is that
 * nobody touches it, so the two could not be reconciled behind one toggle.
 *
 * ssr:false AND dynamic, for two independent reasons: react-three-fiber
 * touches WebGL/window at module scope and crashes Next's server render, and
 * the three.js + drei payload would otherwise land in the Kanban route's
 * initial bundle for operators who never open the terrain.
 */
const WorkloadTerrain = dynamic(() => import('./WorkloadTerrain'), {
  ssr: false,
  loading: () => (
    // Literal, not var(--topo-bg) — those custom properties were defined for
    // the deleted topology view and are removed from globals.css in the same
    // change. This matches TERRAIN.bg in WorkloadTerrain.tsx so the fallback
    // and the canvas share one background with no visible swap on mount.
    <div className="relative flex flex-1 items-center justify-center overflow-hidden rounded-2xl"
         style={{ background: '#05070D' }}>
      <p className="text-sm text-zinc-500" role="status">Resolving workload terrain…</p>
    </div>
  ),
});

// Board FILTER pickers omit 'Global': the dropdown already has "All
// Departments", and Global is the company-wide sentinel (projects.department
// = 'Global' is readable by every authenticated role). Create/authorise
// forms use DEPARTMENTS instead, which includes 'Global', because the live
// column is unconstrained text and that is the stored representation.
const SWITCHABLE_DEPARTMENTS = DEPARTMENTS.filter(d => d !== 'Global');

/** localStorage key for the remembered project filter. */
const PROJECT_FILTER_KEY = 'dp_last_project_id';

/** Sprint 13 — removable, font-mono filter chip for the active filter row. */
function FilterChip({ label, onRemove, dark }: { label: string; onRemove: () => void; dark: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-mono uppercase tracking-tight transition-colors duration-150 ${
        dark ? 'border-zinc-700 text-zinc-300' : 'border-zinc-300 text-zinc-600'
      }`}
    >
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove filter ${label}`}
        className={`transition-colors duration-150 ${dark ? 'text-zinc-500 hover:text-slate-900 dark:hover:text-white' : 'text-zinc-600 hover:text-zinc-900'}`}
      >
        <X size={10} />
      </button>
    </span>
  );
}

/**
 * DP-FIND-08 — client mirror of the server's workflow matrix
 * (app/actions/task.actions.ts). Same ordering, same adjacency rule.
 *
 * This is an AFFORDANCE, not the control: updateTaskStatus re-derives the
 * current status from the database and re-checks independently. Duplicating it
 * here is what lets an invalid drop be refused instantly instead of after a
 * round trip that visibly moves the card and then silently fails.
 */
const WORKFLOW_ORDER: TaskStatus[] = ['backlog', 'in_progress', 'review', 'deployed'];

function isValidTransition(from: TaskStatus, to: TaskStatus): boolean {
  const a = WORKFLOW_ORDER.indexOf(from);
  const b = WORKFLOW_ORDER.indexOf(to);
  if (a === -1 || b === -1) return false;
  return Math.abs(a - b) <= 1;
}

// `icon` dropped with the boxed column headers that rendered it — the labels
// are now uppercase tracked text and nothing reads a glyph. Kept as a field it
// would be dead data that still forces four icon imports.
const STATUSES: { key: TaskStatus; label: string; tier3Label?: string }[] = [
  { key: 'backlog', label: 'Backlog' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'review', label: 'Review' },
  { key: 'deployed', label: 'Deployed', tier3Label: 'Completed' },
];

/**
 * DP-FIND-65 — priority indicator for Kanban cards.
 *
 * A glowing dot rather than a text badge: the card header already carries the
 * task id and avatar, and a fourth text chip there would crowd the row at the
 * 220px minimum column width. Colour + ring conveys rank at a glance; `title`
 * and `aria-label` carry the actual word, so the meaning is never colour-only
 * (a colour-blind operator gets the same information on hover and via a
 * screen reader).
 *
 * Warm, muted Humanist Depth tones — deliberately not raw red/yellow/green.
 */
function PriorityDot({ priority }: { priority?: TaskPriority }) {
  // Absent priority renders nothing rather than defaulting to a value the
  // database never stated — an invented "MEDIUM" dot would read as real data.
  if (!priority) return null;

  const styles: Record<TaskPriority, { dot: string; ring: string }> = {
    LOW:      { dot: 'bg-zinc-400',    ring: 'ring-zinc-400/25' },
    MEDIUM:   { dot: 'bg-sky-400',     ring: 'ring-sky-400/25' },
    HIGH:     { dot: 'bg-amber-400',   ring: 'ring-amber-400/30' },
    CRITICAL: { dot: 'bg-rose-500',    ring: 'ring-rose-500/35' },
  };
  const s = styles[priority] ?? styles.MEDIUM;

  return (
    <span
      title={`Priority: ${priority}`}
      aria-label={`Priority ${priority}`}
      className={`h-2 w-2 shrink-0 rounded-full ring-4 ${s.dot} ${s.ring} ${
        priority === 'CRITICAL' ? 'animate-pulse' : ''
      }`}
    />
  );
}

function StatusBadge({ status, dark }: { status: TaskStatus; dark: boolean }) {
  const map: Record<TaskStatus, string> = {
    backlog: dark ? 'text-zinc-400 bg-zinc-800/50' : 'text-zinc-600 bg-zinc-100',
    in_progress: dark ? 'text-blue-400 bg-blue-500/10' : 'text-blue-600 bg-blue-100',
    review: dark ? 'text-amber-400 bg-amber-500/20' : 'text-amber-600 bg-amber-100',
    deployed: dark ? 'text-emerald-400 bg-emerald-500/10' : 'text-emerald-600 bg-emerald-100',
  };
  const labels: Record<TaskStatus, string> = {
    backlog: 'Backlog', in_progress: 'In Progress', review: 'Review', deployed: 'Deployed',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide transition-colors duration-150 ${map[status]}`}>
      {labels[status]}
    </span>
  );
}

// Narrowed to exactly what this component uses (name + initials) rather
// than the full User shape — its one caller now resolves assignees against
// live public.profiles (AssignableProfileRow), which has no `initials`
// field of its own to hand through unchanged.
function Avatar({ user }: { user?: { name: string; initials: string } }) {
  if (!user) return <div className="h-6 w-6 rounded-full bg-zinc-800 shrink-0" />;
  return (
    <div className="h-6 w-6 text-[10px] shrink-0 rounded-full bg-zinc-800 grid place-items-center font-semibold text-zinc-200" title={user.name}>
      {user.initials}
    </div>
  );
}

/** Mirrors app/page.tsx's deriveInitials() — public.profiles has no
 *  precomputed initials column, only full_name, so this app-side derivation
 *  is duplicated locally rather than shared, matching this codebase's own
 *  established convention for small per-file server/data helpers (e.g.
 *  getSupabaseServerClient duplicated across each app/actions/*.ts file). */
function deriveInitials(name: string): string {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');
  return initials || '??';
}

interface MissionBoardProps {
  currentUser: User;
  tasks: Task[];
  setTasks: (fn: (prev: Task[]) => Task[]) => void;
  dark: boolean;
  auditLog: AuditLogEntry[];
  onAddAuditEntry: (entry: AuditLogEntry) => void;
  /**
   * Server-first delete (see DashboardShell's handleDeleteTask / task.actions.ts
   * deleteTask). Same callback already wired into DepartmentOps and
   * ExecutiveVault — the Board's own handleDelete used to call setTasks
   * directly instead, which never reached the database (UAT-011 zombie task).
   */
  onDeleteTask: (id: string) => void;
}

export default function MissionBoard({ currentUser, tasks, setTasks, dark, auditLog, onAddAuditEntry, onDeleteTask }: MissionBoardProps) {
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [selectedTaskInitialTab, setSelectedTaskInitialTab] = useState<'details' | 'files' | 'comments' | undefined>(undefined);
  const [filters, setFilters] = useState<TaskFilterState>(EMPTY_TASK_FILTERS);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null);
  /** DP-FIND-08 — surfaced when a drop is refused or a persist fails. */
  const [transitionError, setTransitionError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'kanban' | 'terrain'>('kanban');
  /**
   * Optimistic/rollback/refresh cycle for board status drags.
   *
   * `transitionError` below is kept SEPARATE and is not folded into the hook:
   * it carries the workflow-rule refusal, which is decided client-side before
   * any action runs, so it has no server round trip to attach to. Both render
   * through the same banner.
   */
  const statusAction = useOptimisticAction();
  // ── PROJECTS. Scoped by projects_select_scoped, so a Tier 2/3 operator
  // receives their own department plus the 'Global' default — the same set
  // their tasks can belong to.
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ProjectRow | null>(null);
  const cancelAction = useOptimisticAction();

  const operationalProjects = useMemo(
    () => projects.filter(p => isDailyOperatorProjectStatus(p.status)),
    [projects]
  );
  const closedProjectIds = useMemo(
    () => new Set(projects.filter(p => !isDailyOperatorProjectStatus(p.status)).map(p => p.id)),
    [projects]
  );

  const [showNewProject, setShowNewProject] = useState(false);
  const [projTitle, setProjTitle] = useState('');
  const [projDepartment, setProjDepartment] = useState(currentUser.department);
  const [projBudget, setProjBudget] = useState('');
  const [projDueDate, setProjDueDate] = useState('');
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [projError, setProjError] = useState<string | null>(null);

  const [showNewTask, setShowNewTask] = useState(false);
  /** Mandatory on the task form — tasks.project_id is NOT NULL. */
  const [draftProjectId, setDraftProjectId] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftAssignee, setDraftAssignee] = useState(currentUser.id);
  const [draftDueDate, setDraftDueDate] = useState('');
  const [draftDepartment, setDraftDepartment] = useState(currentUser.department);
  const [draftPriority, setDraftPriority] = useState<TaskPriority>('MEDIUM');
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [newTaskError, setNewTaskError] = useState<string | null>(null);
  const [newTaskEntered, setNewTaskEntered] = useState(false);

  // Live public.profiles read, replacing every USERS (mock array) lookup
  // in this file. Fetched once per currentUser.department: for an
  // executive (the only caller of the New Task modal this feeds) the
  // server returns the full, unfiltered roster regardless of the
  // department argument, so this is also what draftDeptUsers/
  // assigneeOptions/the department-remap logic below filter client-side.
  // For a non-executive viewer it returns just their own department —
  // correct, since selectVisibleTasks() already restricts what tasks (and
  // therefore what assignees) they can see to that same department.
  const [allProfiles, setAllProfiles] = useState<AssignableProfileRow[]>([]);
  const [profilesError, setProfilesError] = useState<string | null>(null);
  // DP-FIND-51 — the roster arrives asynchronously while the form is already
  // interactive. Without an explicit in-flight flag, an empty `allProfiles`
  // is indistinguishable from "this department genuinely has nobody", so the
  // assignee <select> renders empty and the form stays submittable against a
  // roster that has not resolved yet.
  const [isLoadingProfiles, setIsLoadingProfiles] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingProfiles(true);
    fetchAssignableProfiles(currentUser.department)
      .then(result => {
        if (cancelled) return;
        if ('error' in result) {
          setProfilesError(result.error);
          setAllProfiles([]);
        } else {
          setProfilesError(null);
          setAllProfiles(result);
        }
      })
      .catch(err => {
        if (cancelled) return;
        // DP-FIND-63 — masked.
        console.error('[MissionBoard] fetchAssignableProfiles threw:', err);
        setProfilesError('Personnel could not be loaded. Please try again.');
        setAllProfiles([]);
      })
      // Cleared in both outcomes. Leaving it set on the error path would
      // disable the form permanently with a spinner that never resolves.
      .finally(() => {
        if (!cancelled) setIsLoadingProfiles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser.department]);

  // Live pre-submit duplicate-title warning (project-scoped, case-insensitive,
  // trimmed) — findDuplicateTaskTitle mirrors createTask()'s own server-side
  // check, which is the real enforcement point; this only lets the operator
  // see the conflict while typing, before they submit.
  const duplicateTitleTask = useMemo(
    () => findDuplicateTaskTitle(tasks, draftProjectId, draftTitle),
    [tasks, draftProjectId, draftTitle]
  );

  // Draft New Task modal — assignee options are strictly re-derived from
  // the selected department (DP-BUG-01), never a full unfiltered roster.
  const draftDeptUsers = useMemo(
    () => allProfiles.filter(p => p.department === draftDepartment),
    [allProfiles, draftDepartment]
  );

  /**
   * DP-FIND-52 — clear the assignee whenever the department changes.
   *
   * draftAssignee is seeded with currentUser.id and the option list is
   * re-derived from draftDepartment. Switching department therefore left a
   * stale id selected that is no longer in the visible options: the <select>
   * showed a blank value while state still held the old operator, and
   * submitting wrote an assignee from the WRONG department — a real
   * cross-department delegation, silently. That protection is intentional
   * and is NOT what the isLoadingProfiles guard below removes: it is still
   * fully in effect once the roster has loaded — see the "recurrence" note.
   *
   * Reset to '' (not to currentUser.id) so the field is visibly unset and the
   * operator must make a deliberate choice. Guarded on `showNewTask` so this
   * cannot stomp a selection while the modal is closed.
   *
   * RECURRENCE FIX — premature reset during the roster's initial load.
   * allProfiles starts empty while fetchAssignableProfiles() is still
   * in flight (see DP-FIND-51 above), so draftDeptUsers is also empty for
   * that whole window — including the instant this modal opens, before the
   * operator has touched anything. Without this guard, that transient empty
   * list looked identical to "the seeded default isn't in this department"
   * and wiped draftAssignee (e.g. the seeded currentUser.id) to '' before
   * the real roster ever arrived, which is what actually produced an
   * unexpectedly-blank assignee field — not the department-change logic
   * itself, which only runs correctly once isLoadingProfiles clears. Same
   * fix already applied to TaskPanel.tsx's analogous effect.
   */
  useEffect(() => {
    if (!showNewTask) return;
    if (isLoadingProfiles) return;
    setDraftAssignee(prev => (draftDeptUsers.some(p => p.id === prev) ? prev : ''));
  }, [draftDepartment, draftDeptUsers, showNewTask, isLoadingProfiles]);

  useEffect(() => {
    if (!showNewTask) {
      setNewTaskEntered(false);
      return;
    }
    const id = requestAnimationFrame(() => setNewTaskEntered(true));
    return () => cancelAnimationFrame(id);
  }, [showNewTask]);

  // Sprint 13 — global "/" focuses search, ignored while another field is
  // already being typed into so it never hijacks normal text entry.
  useEffect(() => {
    function handleGlobalKeydown(e: KeyboardEvent) {
      if (e.key !== '/') return;
      const target = e.target as HTMLElement | null;
      const isEditable = !!target && (
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
      );
      if (isEditable) return;
      e.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener('keydown', handleGlobalKeydown);
    return () => window.removeEventListener('keydown', handleGlobalKeydown);
  }, []);

  const exec = isExecutive(currentUser);
  const t = {
    bg: dark ? 'bg-bgApp text-zinc-300' : 'bg-slate-50 text-slate-600',
    card: dark ? 'bg-bgPanel border-zinc-800' : 'bg-white border-slate-200/80 shadow-sm',
    input: dark ? 'bg-bgPanel border-zinc-800 text-white' : 'bg-white border-slate-200 text-slate-900',
    text: dark ? 'text-white' : 'text-slate-900',
    sub: dark ? 'text-zinc-500' : 'text-slate-500',
  };

  // Single chokepoint: all tier-based visibility is resolved exclusively by
  // selectVisibleTasks(). This is the Sprint 2 silo — it is never bypassed.
  // Tier 3: Further filter to only show tasks where assigneeId === currentUser.id.
  const visibleTasks = useMemo(
    () => {
      // UAT-013 FIX — ASSIGNMENT OVERRIDES SEGREGATION.
      //
      // A task specifically assigned to the current user must always be
      // visible to them here, regardless of department or whether it is a
      // top-level task or a delegated sub-task. Computed from the full
      // `tasks` array — never from `nonExecutive` or `base` below — so
      // neither the Executive Ops segregation filter nor
      // selectVisibleTasks()'s department scoping can strip a row this
      // viewer is the assignee of before this chokepoint adds it back.
      //
      // Previously two independent filters each silently dropped an
      // assigned task with no assignee exception: the Executive Ops
      // segregation filter below removed every 'Executive Ops' row
      // unconditionally, and the old Tier 3 branch additionally required
      // `t.parentTaskId !== null` — so a TOP-LEVEL task a Tier 1 executive
      // assigned directly to a Tier 3 operator (via either this board's own
      // "Draft New Task" form or the Executive Vault) never appeared on
      // that operator's My Desk, in any department, sub-task or not.
      const assignedToMe = tasks.filter(t => t.assigneeId === currentUser.id);

      // EXECUTIVE OPS SEGREGATION.
      //
      // Applied FIRST, before the tier and sub-task filters, so nothing
      // downstream can reintroduce a row it removes — every derived value on
      // this screen (swimlanes, velocity counters, the intelligence ticker,
      // the terrain) reads from visibleTasks, so one chokepoint covers them
      // all rather than each needing its own guard.
      //
      // ⚠ DELIBERATELY NOT DONE AT THE QUERY LEVEL, despite the guardrail
      // preferring it. fetchTasks() feeds DashboardShell's single `tasks`
      // array, which is passed to BOTH MissionBoard and ExecutiveVault
      // (DashboardShell.tsx:339). A .neq('department', 'Executive Ops') in
      // that fetch would empty the Vault as well — deleting the destination
      // these tasks are being isolated INTO. The filter has to sit on the
      // board's own pipeline, which is where it is.
      //
      // Slug-normalised rather than compared to the literal 'Executive Ops':
      // tasks.department is free text and has held both the label and the
      // slug, so a raw === match silently lets one spelling through.
      const nonExecutive = tasks.filter(t => toDepartmentSlug(t.department) !== 'executive-ops');

      const base = selectVisibleTasks(currentUser, nonExecutive);
      const scoped = tierAsString(currentUser.tier).includes('Tier 3')
        ? base.filter(t => t.assigneeId === currentUser.id)
        : base.filter(t => t.parentTaskId === null);

      // Union with assignedToMe, deduped by the real primary key (rowId,
      // falling back to the display id for a locally-constructed Task that
      // predates one). guardrail: this ONLY ever adds rows already filtered
      // to `assigneeId === currentUser.id` above — it cannot leak an
      // unrelated departmental or global task to anyone.
      const seen = new Set(scoped.map(t => t.rowId ?? t.id));
      return [...scoped, ...assignedToMe.filter(t => !seen.has(t.rowId ?? t.id))]
        .filter(t => !t.projectId || !closedProjectIds.has(t.projectId));
    },
    [currentUser, tasks, closedProjectIds]
  );

  // Task 4 — Notification deep-linking. This app has no Next.js routes to
  // push a `?taskId=` query param onto (single-page, client-state views),
  // so Sidebar dispatches this window CustomEvent (after switching
  // currentView to 'board') instead of a router navigation. Looked up
  // against visibleTasks (RBAC-scoped), never raw `tasks` — a deep link
  // can only ever open a task this user could already see on their board.
  // Note: visibleTasks excludes sub-tasks for Tier 1/2 (the Kanban only
  // shows top-level tasks for them), so a notification referencing a
  // sub-task id will find nothing and silently no-op for those tiers.
  useEffect(() => {
    function handleOpenTask(e: Event) {
      const { taskId, initialTab } = (e as CustomEvent<{ taskId: string; initialTab?: 'details' | 'files' | 'comments' }>).detail;
      const target = visibleTasks.find(tk => tk.id === taskId);
      if (target) {
        setSelectedTask(target);
        setSelectedTaskInitialTab(initialTab);
      }
    }
    window.addEventListener('dp:open-task', handleOpenTask);
    return () => window.removeEventListener('dp:open-task', handleOpenTask);
  }, [visibleTasks]);

  // The old board-narrowing project filter (activeProject/PROJECTS) was a mock
  // dimension with no backing column, and stayed removed. tasks.project_id now
  // exists, but project scoping is expressed as SWIMLANES rather than as a
  // filter: a filter shows one project and hides the rest, which is what used
  // to blank the board. Lanes show every project the operator can see at once,
  // so nothing is silently withheld.

  // Sprint 13 — composable filter pipeline (assignee/department/status).
  // SECURITY CRITICAL: applyFilters() only ever receives visibleTasks
  // (the selectVisibleTasks() output) — never the raw tasks prop. Filters
  // narrow; they never widen.
  const filtered = useMemo(
    () => applyFilters(visibleTasks, filters),
    [visibleTasks, filters]
  );

  // Assignee filter options are derived from visibleTasks itself, so the
  // list is already bounded to the RBAC-authorized corpus — a Tier 2 lead
  // can never see (or filter by) an assignee outside their department.
  const assigneeOptions = useMemo(() => {
    const ids = new Set(visibleTasks.map(tk => tk.assigneeId).filter(Boolean));
    return allProfiles.filter(p => ids.has(p.id));
  }, [visibleTasks, allProfiles]);

  // Sprint 13 — fenced global search. Searches the FULL RBAC-visible corpus
  // (all projects), not just the active one, since this is a "jump to task"
  // tool rather than a board-narrowing filter. Never reads raw `tasks`.
  const searchResults = useMemo(
    () => searchVisibleTasks(visibleTasks, search).slice(0, 8),
    [visibleTasks, search]
  );
  const searchOpen = searchFocused && searchResults.length > 0;

  const reviewCount = useMemo(() => filtered.filter(tk => tk.status === 'review').length, [filtered]);

  // Velocity Counters derived purely from selectVisibleTasks output
  const velocityCounters = useMemo(() => {
    let active = 0;
    let completed = 0;
    visibleTasks.forEach(t => {
      if (t.status === 'deployed') {
        completed += 1;
      } else {
        active += 1;
      }
    });
    return { active, completed };
  }, [visibleTasks]);

  // Executive Metric Bar — Tier 1 exclusive (Sprint 3). Derived fresh from
  // the full RBAC-visible task corpus on every render; no stored counters.
  // Deliberately NOT project-scoped: this bar is a Tier 1 view of the whole
  // RBAC-visible corpus. Narrowing it to one project would make the headline
  // numbers disagree with the lanes rendered directly beneath them.
  const executiveMetrics = useMemo(() => {
    if (!exec) return null;
    return deriveExecutiveMetrics(visibleTasks);
  }, [exec, visibleTasks]);

  const overdueCount = useMemo(() => {
    const todayDay = toCalendarDay('2026-07-19T02:11:04Z') ?? '2026-07-19';
    return tasks.filter(tk => {
      const due = toCalendarDay(tk.dueDate);
      return tk.status !== 'deployed' && !!due && due < todayDay;
    }).length;
  }, [tasks]);

  const unassignedCount = useMemo(() => {
    return tasks.filter(tk => !tk.assigneeId).length;
  }, [tasks]);

  const accessDeniedCount7d = useMemo(() => {
    const today = new Date('2026-07-19T02:11:04Z');
    const sevenDaysAgo = new Date(today);
    sevenDaysAgo.setDate(today.getDate() - 7);
    return auditLog.filter(log => {
      if (log.type !== 'ACCESS_DENIED') return false;
      const logDate = new Date(log.timestamp);
      return logDate >= sevenDaysAgo && logDate <= today;
    }).length;
  }, [auditLog]);

  const handleUpdate = (updated: Task) => {
    setTasks(prev => prev.map(tk => tk.id === updated.id ? updated : tk));
    setSelectedTask(updated);
  };

  /**
   * UAT-011 ZOMBIE TASK FIX. This previously called setTasks directly — a
   * local-state filter with no database call, so the row survived untouched
   * in public.tasks and reappeared on the next refresh. onDeleteTask (backed
   * by the deleteTask Server Action) is now the same server-first path
   * DepartmentOps and ExecutiveVault already use: the panel closes
   * immediately, and the shared `tasks` array (passed down from
   * DashboardShell, not a local copy) only drops the row once the DELETE is
   * confirmed against the database.
   */
  const handleDelete = (id: string) => {
    onDeleteTask(id);
    setSelectedTask(null);
  };

  // Optimistic drag-and-drop: local state updates instantly on drop (same
  // status change a user could already make via TaskPanel's status pills,
  // just by dragging instead). updateTaskStatus() then runs in the
  // background per the Optimistic UI doctrine — it's never awaited here,
  // and a failure only logs to the console rather than reverting the UI or
  // blocking the user, since this app has no toast/notification context to
  // surface it through (same reasoning as TimelineCalendar.tsx's RBAC
  // rejection banner, which — unlike this — is a hard block the user
  // needs to see immediately; a background sync failure is not). No new
  // authority is introduced: Tier 3's board is already scoped to only
  // their own tasks via the existing visibleTasks/filtered pipeline above,
  // and RLS is the real enforcement point for the write itself regardless.
  // DP-DIR-004: newStatus is passed straight through — public.tasks.status
  // natively stores this same lowercase vocabulary (verified, Schema Truth
  // Pass 2026-08-04), so there is no longer a translation step here.
  /**
   * UUID LEAK FIX — parent uuid -> human display key.
   *
   * task.parentTaskId holds the raw public.tasks.id (uuid), because that is
   * what the FK column stores. The card rendered it directly, so a delegated
   * sub-task announced "Objective: 8086c631-4f2a-...". The UUID was always in
   * that field; it only became VISIBLE once DP-FIND-81 made delegation
   * actually succeed, so sub-tasks with parents started existing.
   *
   * Resolved against the tasks already in memory — no extra query. Task.rowId
   * (added in Wave 1) is what makes the lookup possible at all; before it,
   * the client held no uuid to match against.
   */
  const parentRefByRowId = useMemo(() => {
    const map = new Map<string, { ref: string; title: string }>();
    for (const t of tasks) {
      if (t.rowId) map.set(t.rowId, { ref: t.id, title: t.title });
    }
    return map;
  }, [tasks]);

  /**
   * TIER 1 ONLY. `exec` is isExecutive(currentUser) — the codebase's canonical
   * check. This gates the AFFORDANCE; createProject re-asserts tier 1 on the
   * server and projects_insert_tier1 enforces it at the database. Three
   * layers, of which only the last two are security.
   */
  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projTitle.trim() || isCreatingProject) return;

    setProjError(null);
    setIsCreatingProject(true);

    // Blank budget -> undefined -> persisted as NULL, never 0. GH₵0.00 would
    // read as a deliberate nil allocation rather than "not set yet".
    const parsedBudget = projBudget.trim() === '' ? undefined : Number(projBudget);
    if (parsedBudget !== undefined && (!Number.isFinite(parsedBudget) || parsedBudget < 0)) {
      setIsCreatingProject(false);
      setProjError('Budget must be a positive amount, or left blank.');
      return;
    }

    const result = await createProject({
      title: projTitle.trim(),
      department: projDepartment,
      totalBudget: parsedBudget,
      dueDate: projDueDate || null,
    });
    setIsCreatingProject(false);

    if ('error' in result) {
      // Draft retained — a rejected project must not discard the input.
      setProjError(result.error);
      return;
    }

    setShowNewProject(false);
    setProjTitle('');
    setProjBudget('');
    setProjDueDate('');
    await loadProjects();
    // Preselect the new project so the next task lands in it.
    setDraftProjectId(result.project.id);
  };

  const loadProjects = useCallback(async () => {
    setProjectsLoading(true);
    try {
      const result = await fetchProjects();
      if ('error' in result) { setProjectsError(result.error); setProjects([]); }
      else { setProjectsError(null); setProjects(result); }
    } catch (err) {
      console.error('[MissionBoard] fetchProjects threw:', err);
      setProjectsError('Projects could not be loaded.');
      setProjects([]);
    }
    setProjectsLoading(false);
  }, []);

  useEffect(() => { loadProjects(); }, [loadProjects]);

  /** Checklist rollups keyed by tasks.id — the authoritative sub-task source. */
  const [subtaskRollups, setSubtaskRollups] = useState<Map<string, SubtaskRollup>>(new Map());

  const loadSubtaskRollups = useCallback(async () => {
    const result = await fetchSubtaskRollups();
    if ('error' in result) {
      // Non-fatal: the bar simply does not render. A failed progress fetch must
      // never blank the board itself.
      console.error('[MissionBoard] fetchSubtaskRollups failed:', result.error);
      return;
    }
    setSubtaskRollups(new Map(result.map(r => [r.taskId, r])));
  }, []);

  // Re-runs whenever `tasks` changes identity. That prop is replaced by the RSC
  // payload that revalidatePath('/', 'layout') produces after any subtask
  // mutation, so a checklist toggle in the panel repaints the card without any
  // manual cross-component signalling.
  useEffect(() => { loadSubtaskRollups(); }, [loadSubtaskRollups, tasks]);

  /** id -> project, for swimlane headers and the task form. */
  const projectById = useMemo(
    () => new Map(operationalProjects.map(p => [p.id, p])),
    [operationalProjects]
  );

  /**
   * SWIMLANES. Tasks grouped by project, in the projects' own creation order
   * so lane order is stable across renders rather than following whichever
   * task happened to load first.
   *
   * A task whose project is not in `projects` (RLS withheld it, or it was
   * archived) is collected into an "Unscoped" lane rather than dropped — a
   * task silently vanishing from the board is worse than one shown without a
   * project header.
   */
  // ── COMMAND FILTER — URL-BACKED ─────────────────────────────────────────
  //
  // Was useState(''), which lost the selection on every navigation away and
  // back, and made the filtered view impossible to share or reload into.
  //
  // The URL is now the single source of truth: there is deliberately NO local
  // mirror of this value. A useState synced to searchParams via useEffect is
  // the usual shape here and it is a bug factory — two stores for one fact,
  // with a render in between where they disagree (browser Back updates the URL
  // but not the state until the effect flushes, so the dropdown briefly shows
  // the wrong project).
  // Namespaced so it cannot collide with another app on the same origin.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  /** '' means All Projects — binds straight to <select value>. */
  const selectedProjectId = searchParams.get('projectId') ?? '';

  /**
   * DP-BUG-TBD (UAT-009) — seed the task form from the board's existing
   * project context at open, before the modal's first paint.
   *
   * selectedProjectId is the URL-backed Command Filter (`?projectId=`), the
   * same value the swimlanes and header dropdown already read. A non-empty
   * value is copied into draftProjectId so the operator is not asked to pick
   * the same project a second time. All Projects leaves it as '', so the
   * placeholder and submit guard still require an explicit choice.
   *
   * Copied once at open, not kept in sync: once the form is open the
   * operator's own <select> choice must win over a later filter change.
   * All Projects falls back to any in-hand draft (handleCreateProject
   * preselects a just-authorised project) rather than inventing one.
   */
  const openNewTask = () => {
    setDraftProjectId(prev => selectedProjectId || prev);
    setShowNewTask(true);
  };

  /**
   * Writes the filter to the URL.
   *
   * router.replace, not push: a filter change is not a navigation step. With
   * push, an operator trying five projects would need five Back presses to
   * leave the board.
   *
   * scroll:false is REQUIRED — Next scrolls to top on navigation by default,
   * so without it changing the dropdown would yank a scrolled board back to
   * the first swimlane.
   *
   * Built from the EXISTING params, never from scratch: this route also
   * carries ?taskId= and ?chatId= deep links from the notification tray, and
   * a fresh URLSearchParams would silently drop them mid-session.
   */
  const handleProjectFilterChange = useCallback((projectId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    // Deleted rather than set to '': ?projectId= is noise in a shared link,
    // and `.get()` returns '' for it anyway, so the two are equivalent to read
    // and only one is clean to look at.
    if (projectId) params.set('projectId', projectId);
    else params.delete('projectId');

    // Mirrored to localStorage on every DELIBERATE change — never on the
    // hydration path below, or a shared link would overwrite the recipient's
    // own remembered filter just by being opened.
    //
    // try/catch because localStorage throws, it does not return null: Safari
    // private mode and a full quota both raise, and an unhandled throw here
    // would abort the URL update too, making the dropdown appear frozen.
    try {
      if (projectId) window.localStorage.setItem(PROJECT_FILTER_KEY, projectId);
      else window.localStorage.removeItem(PROJECT_FILTER_KEY);
    } catch {
      // Persistence is a convenience; the URL remains the source of truth.
    }

    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [router, pathname, searchParams]);

  const handleConfirmCancelProject = () => {
    if (!exec || !cancelTarget) return;
    const target = cancelTarget;
    void cancelAction.execute({
      optimisticUpdate: () => {
        setProjects(prev => prev.map(p => (
          p.id === target.id ? { ...p, status: 'CANCELLED' } : p
        )));
      },
      action: () => cancelProject(target.id),
      rollbackUpdate: () => {
        setProjects(prev => prev.map(p => (
          p.id === target.id ? { ...p, status: target.status } : p
        )));
      },
      onSuccess: () => {
        setCancelTarget(null);
        if (selectedProjectId === target.id) handleProjectFilterChange('');
        void loadProjects();
      },
    });
  };

  /**
   * HYDRATION FROM STORAGE — runs once, after mount.
   *
   * ⚠ localStorage is read in an EFFECT, never during render. The server has
   * no localStorage, so a render-time read produces markup the client cannot
   * reproduce, and React throws a hydration mismatch on the whole tree. An
   * effect runs only on the client, after the first paint has already matched.
   *
   * Restores only when the URL is SILENT on the matter. An explicit
   * ?projectId= always wins — a shared link must show the sender's filter, not
   * the recipient's last session. Cleared-to-All-Projects is written as a
   * removal above, so this cannot resurrect a filter the operator just cleared.
   */
  const hydratedFromStorage = useRef(false);

  useEffect(() => {
    // Once per mount. Without this, replacing the URL re-runs the effect via
    // the searchParams dependency and it fights itself.
    if (hydratedFromStorage.current) return;
    hydratedFromStorage.current = true;

    if (searchParams.get('projectId')) return; // URL wins.

    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(PROJECT_FILTER_KEY);
    } catch {
      return; // Unavailable storage is simply no stored preference.
    }
    if (!stored) return;

    const params = new URLSearchParams(searchParams.toString());
    params.set('projectId', stored);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [router, pathname, searchParams]);

  /**
   * Drops a remembered project that no longer resolves.
   *
   * A deleted or newly-invisible project would otherwise leave the board
   * permanently empty with a dropdown showing a value that is not in its own
   * option list — which renders as blank in most browsers, so the operator
   * sees an empty board and no indication why.
   *
   * Waits for a non-empty `projects`, since an empty array during the initial
   * fetch would clear a perfectly valid selection.
   */
  useEffect(() => {
    if (!selectedProjectId || projectsLoading) return;
    if (projects.length === 0) return;
    if (operationalProjects.some(p => p.id === selectedProjectId)) return;
    handleProjectFilterChange('');
  }, [selectedProjectId, projectsLoading, projects.length, operationalProjects, handleProjectFilterChange]);

  const swimlanes = useMemo(() => {
    const byProject = new Map<string, Task[]>();
    const unscoped: Task[] = [];

    for (const task of filtered) {
      if (task.projectId && projectById.has(task.projectId)) {
        const list = byProject.get(task.projectId) ?? [];
        list.push(task);
        byProject.set(task.projectId, list);
      } else {
        unscoped.push(task);
      }
    }

    const lanes: { project: ProjectRow | null; tasks: Task[] }[] = operationalProjects
      // A selected project with zero tasks must still produce a lane: the
      // backlog "+ New Task" control lives on the lane, so omitting empty
      // projects hid task creation after the Command Filter narrowed the
      // board (UAT-015). All Projects is unchanged — empty projects stay
      // out of the stack until they have work, or until one is selected.
      .filter(p => byProject.has(p.id) || p.id === selectedProjectId)
      .map(p => ({ project: p as ProjectRow | null, tasks: byProject.get(p.id) ?? [] }));

    if (unscoped.length > 0) lanes.push({ project: null, tasks: unscoped });
    return lanes;
  }, [filtered, operationalProjects, projectById, selectedProjectId]);

  /** Swimlanes actually on screen after the Command Filter. Empty-state
   *  "+ New Task" must key off THIS, not the unfiltered stack: other
   *  projects having tasks used to suppress the empty state while the
   *  filter simultaneously hid every lane. */
  const visibleSwimlanes = useMemo(
    () => swimlanes.filter(({ project }) => !selectedProjectId || project?.id === selectedProjectId),
    [swimlanes, selectedProjectId]
  );

  /** Status of the card currently in flight, for drop-target affordances. */
  const draggedStatus = draggedTaskId
    ? tasks.find(tk => tk.id === draggedTaskId)?.status ?? null
    : null;

  const handleDropOnColumn = (newStatus: TaskStatus) => {
    const taskId = draggedTaskId;
    setDraggedTaskId(null);
    setDragOverCol(null);
    if (!taskId) return;

    const moving = tasks.find(tk => tk.id === taskId);
    const previousStatus = moving?.status;

    // ── DP-FIND-08 — refuse the skip BEFORE any optimistic update ──────────
    //
    // Stays OUTSIDE the hook, deliberately. This is a business rule about
    // which transitions are legal, not rollback plumbing — and it must run
    // first, because a refused drop should never move the card at all. Nothing
    // is mutated, so there is no animation to reverse: the card simply stays
    // put, which IS the snap-back.
    if (previousStatus && !isValidTransition(previousStatus, newStatus)) {
      setTransitionError(
        `Tasks advance one stage at a time — ${previousStatus.replace('_', ' ')} cannot jump to ${newStatus.replace('_', ' ')}.`
      );
      return;
    }
    if (!moving || !previousStatus) return;

    setTransitionError(null);

    // Captured before the optimistic update — reading status inside the
    // rollback closure would read the already-updated value.
    void statusAction.execute({
      optimisticUpdate: () =>
        setTasks(prev => prev.map(tk => (tk.id === taskId ? { ...tk, status: newStatus } : tk))),
      action: () => updateTaskStatus(taskId, newStatus),
      rollbackUpdate: () =>
        setTasks(prev => prev.map(tk => (tk.id === taskId ? { ...tk, status: previousStatus } : tk))),
    });
  };

  const handleNewTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exec) {
      console.error('ACCESS_DENIED: Task creation requires Tier 1 clearance.');
      return;
    }
    if (!draftTitle.trim()) return;
    if (!draftProjectId) {
      setNewTaskError('Select a project. Every task must belong to one.');
      return;
    }
    if (!draftDueDate.trim()) return;
    // Pre-submit duplicate check (project-scoped, case-insensitive, trimmed).
    // The real enforcement is createTask()'s own server-side check below —
    // this only saves a round trip for the common case where the live
    // `tasks` list already answers the question.
    const dupeTask = findDuplicateTaskTitle(tasks, draftProjectId, draftTitle);
    if (dupeTask) {
      setNewTaskError(`A task titled "${draftTitle.trim()}" already exists in this project (${dupeTask.id}). Choose a different title.`);
      return;
    }

    setNewTaskError(null);
    setIsCreatingTask(true);
    // createTask() only persists title/department/priority — public.tasks
    // has no assignee, due date, or project columns yet (see lib/data.ts's
    // mapTaskRowToTask). draftAssignee/draftDueDate are still collected
    // above for UI continuity but aren't sent anywhere right now.
    // No local setTasks append here by design: createTask()'s
    // revalidatePath('/') is solely responsible for the new task becoming
    // visible, via DashboardShell's tasks-prop sync effect.
    // scope 'global' — a top-level task in the company-wide corpus. The server
    // independently verifies Tier 1; the exec gate on this form is UX.
    //
    // try/catch is REQUIRED, not defensive: createTask THROWS on an
    // unauthorized scope, and this handler previously had none — a refusal
    // would have surfaced as an unhandled rejection, leaving the form stuck in
    // its "creating…" state with no message. The pre-existing !user throw had
    // the same hole.
    let result: Awaited<ReturnType<typeof createTask>>;
    try {
      result = await createTask({
      title: draftTitle,
      department: draftDepartment,
      // Now the user's actual selection rather than a hardcoded constant.
      priority: draftPriority,
      // BUG FIX (due_date lifecycle): draftDueDate is validated as required
      // by the guard at the top of this handler, yet was never included in
      // this payload — the form collected the date and then threw it away.
      dueDate: draftDueDate,
      // Same fix for the assignee: the operator dropdown below has always
      // been populated from live profiles, but its selection was discarded
      // at this boundary because public.tasks had nowhere to put it.
      assigneeId: draftAssignee,
      // Command & Control: tasks.project_id is NOT NULL, so this is mandatory.
      // The submit button is disabled until a project is chosen, and the
      // Server Action refuses a blank one independently.
      projectId: draftProjectId,
      }, 'global');
    } catch (err: unknown) {
      setIsCreatingTask(false);
      console.error('[MissionBoard] createTask threw:', err instanceof Error ? err.message : String(err));
      setNewTaskError(
        err instanceof Error && err.message.startsWith('Unauthorized')
          ? 'Only Tier 1 executives may create tasks on the Global Mission Board.'
          : 'The task could not be created. Please try again.'
      );
      return;
    }
    setIsCreatingTask(false);

    if ('error' in result) {
      setNewTaskError(result.error);
      return;
    }

    setDraftTitle('');
    setDraftDueDate('');
    setDraftDepartment(currentUser.department);
    setDraftAssignee(currentUser.id);
    setDraftProjectId('');
    setShowNewTask(false);
  };

  return (
    /* No overflow-auto here any more — <main> in DashboardShell owns the
       scroll now, so the board renders at its natural height and the whole
       page moves as one document. */
    <div className={`flex-1 flex flex-col p-8 ${t.bg}`}>
      {/* Header — title claims the left edge; every control is pushed to the
          far right. flex-wrap is load-bearing rather than defensive: below the
          md breakpoint the title, a w-64 input and the New Project button
          cannot share one line, and without it the input would be crushed to
          a few characters instead of dropping to its own row. */}
      <div className="flex flex-wrap items-center justify-between mb-3 gap-x-4 gap-y-2">
        <div className="flex items-baseline gap-4">
          <h1 className={`text-base font-semibold tracking-tight ${t.text}`}>
            {tierAsString(currentUser.tier).includes('Tier 3') ? `My Desk | ${currentUser.name.split(' ')[0].toUpperCase()}'S ASSIGNMENTS` : 'Mission Board | GLOBAL OPERATIONS'}
          </h1>
          {/* Velocity counters moved out of the control cluster and in beside
              the title: they read on the heading, and leaving them between the
              search field and the action button was what crowded the right
              edge in the first place. */}
          <div className="hidden sm:flex items-center gap-3 text-xs font-semibold">
            <div className="flex items-center gap-1.5">
              <span className={t.sub}>ACTIVE:</span>
              <span className={`font-mono transition-colors duration-150 ${t.text}`}>{velocityCounters.active}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className={t.sub}>COMPLETED:</span>
              <span className={`font-mono transition-colors duration-150 ${t.text}`}>{velocityCounters.completed}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-1 flex-wrap items-center justify-end gap-x-4 gap-y-2">
        {/* Project-switcher dropdown removed — PROJECTS (lib/data.ts) is a
            mock dimension with no backing column on public.tasks, and the
            board no longer filters by it (see the comment above filtered/
            executiveMetrics). Leaving the control in place but functionally
            inert would have been worse than removing it: a dropdown a user
            can change with zero visible effect reads as broken, not neutral. */}
          {/* Command Filter. Options come from `projects` (the RLS-scoped
              fetch), not from the tasks array: a project with zero tasks is
              still a legitimate thing to select, and deriving the list from
              tasks would silently drop it. shrink-0 keeps it from collapsing
              when the header wraps. */}
          <select
            value={selectedProjectId}
            onChange={e => handleProjectFilterChange(e.target.value)}
            aria-label="Filter by project"
            // `dp-select` restores the class every other select in this codebase
            // carries and this one was missing — it applies appearance-none plus
            // the inline-SVG caret. Without it the browser draws its own arrow
            // and its own control chrome, which is half of why this dropdown
            // looked unstyled next to the rest of the header.
            //
            // bg is now EXPLICIT rather than bg-transparent. A transparent
            // select reads fine closed (it borrows the header behind it) and
            // breaks open: the popup is painted by the OS, so on Windows/Chrome
            // it renders white while the inherited text-zinc-300 stays light
            // grey — light-on-light, effectively invisible.
            className={`dp-select shrink-0 cursor-pointer rounded-md border px-2.5 py-1.5 pr-9 text-sm outline-none transition-colors ${
              dark
                ? 'border-white/10 bg-zinc-900 text-white focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/40'
                : 'border-zinc-300 bg-white text-zinc-900 focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/30'
            }`}
          >
            {/* ⚠ EVERY <option> CARRIES ITS OWN COLOURS, DELIBERATELY.
                Option elements are rendered by the platform, not the page —
                they do NOT inherit background or colour from the parent select
                on Windows or Linux. Styling only the select leaves the open
                list at OS defaults, which is the bug being fixed here. The
                classes look redundant against the select's own; they are not. */}
            <option
              value=""
              className={dark ? 'bg-zinc-900 text-zinc-400' : 'bg-white text-zinc-500'}
            >
              All Projects
            </option>
            {operationalProjects.map(p => (
              <option
                key={p.id}
                value={p.id}
                className={dark ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-900'}
              >
                [{p.display_key}] {p.title}
              </option>
            ))}
          </select>

          {/* w-64, not flex-1: a growing input was what starved the title of
              breathing room. min-w-0 lets it shrink below 16rem rather than
              forcing an overflow when the row gets tight. */}
          <div className="relative w-64 min-w-0">
          <Search size={16} className={`absolute left-3 top-1/2 -translate-y-1/2 ${t.sub}`} />
          <input
            ref={searchInputRef}
            value={search}
            onChange={e => setSearch(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onKeyDown={e => {
              if (e.key === 'Escape') {
                setSearch('');
                searchInputRef.current?.blur();
              }
            }}
            placeholder="Search tasks... (press /)"
            className={`w-full rounded-full border pl-9 pr-4 py-1 text-sm outline-none ${t.input}`}
          />
          {searchOpen && (
            <div
              className={`absolute left-0 right-0 top-full mt-1 z-30 max-h-72 overflow-y-auto rounded-xl border ${
                dark ? 'bg-zinc-950 border-zinc-800' : 'bg-bgOffWhite border-zinc-400'
              }`}
            >
              {searchResults.map(result => (
                <button
                  key={result.id}
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    setSelectedTask(result);
                    setSelectedTaskInitialTab(undefined);
                    setSearch('');
                    searchInputRef.current?.blur();
                  }}
                  className={`flex w-full items-center gap-3 px-3 py-2 text-left transition-colors duration-150 ${dark ? 'hover:bg-zinc-900' : 'hover:bg-zinc-300'}`}
                >
                  <span className={`font-mono text-[11px] shrink-0 ${t.sub}`}>{result.id}</span>
                  <span className={`text-xs truncate ${t.text}`}>{result.title}</span>
                </button>
              ))}
            </div>
          )}
          </div>

          {/* TIER 1 ONLY — project authorisation is a command decision. Moved
              up from the filter bar so the header carries the primary action
              instead of burying it among the filter chips. Gating the
              affordance here is UX; createProject and projects_insert_tier1
              are the actual boundaries and neither changed. */}
          {exec && (
            <button
              type="button"
              onClick={() => setShowNewProject(true)}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-blue-900/20 transition-opacity hover:opacity-90"
            >
              <Plus size={13} />
              New Project
            </button>
          )}
        </div>
      </div>

      {/* Tier 1 Unified Intelligence Ticker — consolidates global
          audit stats, project-scoped executive metrics, department
          distribution, and the review-bottleneck count into a single
          low-profile row. L1 RBAC Exclusion: structurally absent for
          Tier 2 sessions, never conditionally hidden via CSS. */}
      {exec && (
        <div className={`flex flex-wrap gap-x-3 gap-y-1 items-center px-3 py-1.5 text-[10px] uppercase tracking-tight ${dark ? 'bg-zinc-950/40 border border-zinc-800/80 text-zinc-400' : 'bg-white border border-slate-200/80 shadow-sm text-slate-600'} shrink-0 mb-2 rounded-lg`}>
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-cyan-400">Intelligence ·</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span>Overdue (All):</span>
            <span className="font-mono font-bold text-red-400 transition-colors duration-150">{overdueCount}</span>
          </div>
          <div className={`h-3 w-px ${dark ? 'bg-zinc-800/40' : 'bg-slate-200'}`} />
          <div className="flex items-center gap-1.5">
            <span>Unassigned:</span>
            <span className="font-mono font-bold text-amber-500 transition-colors duration-150">{unassignedCount}</span>
          </div>
          <div className={`h-3 w-px ${dark ? 'bg-zinc-800/40' : 'bg-slate-200'}`} />
          <div className="flex items-center gap-1.5">
            <span>Access Denied (7d):</span>
            <span className="font-mono font-bold text-cyan-400 transition-colors duration-150">{accessDeniedCount7d}</span>
          </div>
          {executiveMetrics && <ExecutiveMetricBar metrics={executiveMetrics} dark={dark} />}
          <div className={`h-3 w-px ${dark ? 'bg-zinc-800/40' : 'bg-slate-200'}`} />
          <div className="flex items-center gap-1.5">
            <span>Review Pending:</span>
            <span className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono font-bold normal-case transition-colors duration-150 ${dark ? 'bg-amber-500/10 text-amber-400' : 'bg-amber-100 text-amber-600'}`}>
              {reviewCount} {reviewCount === 1 ? 'Task' : 'Tasks'}
            </span>
          </div>
        </div>
      )}

      {/* Mobile-only Filter/Command trigger (directive 4) — replaces the
          full filter row below on small screens so it doesn't clutter the
          primary view. The dot indicates an active filter without having
          to open the overlay to check. */}
      <button
        type="button"
        onClick={() => setShowMobileFilters(true)}
        className={`md:hidden inline-flex items-center gap-2 self-start rounded-full border px-3 py-1.5 text-xs font-medium mb-3 ${t.input}`}
      >
        <SlidersHorizontal size={14} />
        Filter / Command
        {(filters.status || filters.assigneeId || filters.department) && (
          <span className={`h-1.5 w-1.5 rounded-full ${dark ? 'bg-white' : 'bg-zinc-900'}`} />
        )}
      </button>

      {showMobileFilters && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowMobileFilters(false)} />
          <div className={`absolute bottom-0 left-0 right-0 max-h-[80vh] overflow-y-auto rounded-t-2xl border-t p-5 space-y-3 ${dark ? 'bg-bgPanel border-zinc-800' : 'bg-bgOffWhite border-zinc-400'}`}>
            <div className="flex items-center justify-between mb-1">
              <h2 className={`text-sm font-bold uppercase tracking-wide ${t.text}`}>Filters</h2>
              <button type="button" onClick={() => setShowMobileFilters(false)} className={t.sub} aria-label="Close filters">
                <X size={18} />
              </button>
            </div>

            <select
              value={filters.status ?? 'ALL'}
              onChange={e => setFilters(f => ({ ...f, status: e.target.value === 'ALL' ? null : e.target.value as TaskStatus }))}
              className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-pointer ${t.input}`}
            >
              <option value="ALL">All Statuses</option>
              {STATUSES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>

            {!tierAsString(currentUser.tier).includes('Tier 3') && (
              <select
                value={filters.assigneeId ?? 'ALL'}
                onChange={e => setFilters(f => ({ ...f, assigneeId: e.target.value === 'ALL' ? null : e.target.value }))}
                className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-pointer ${t.input}`}
              >
                <option value="ALL">All Assignees</option>
                {assigneeOptions.map(u => <option key={u.id} value={u.id}>{u.full_name}</option>)}
              </select>
            )}

            {exec && (
              <select
                value={filters.department ?? 'ALL'}
                onChange={e => setFilters(f => ({ ...f, department: e.target.value === 'ALL' ? null : e.target.value }))}
                className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-pointer ${t.input}`}
              >
                <option value="ALL">All Departments</option>
                {SWITCHABLE_DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            )}

            {(filters.status || filters.assigneeId || filters.department) && (
              <div className="flex flex-wrap gap-2 pt-1">
                {filters.status && (
                  <FilterChip
                    label={`STATUS: ${STATUSES.find(s => s.key === filters.status)?.label ?? filters.status}`}
                    onRemove={() => setFilters(f => ({ ...f, status: null }))}
                    dark={dark}
                  />
                )}
                {filters.assigneeId && (
                  <FilterChip
                    label={`ASSIGNEE: ${allProfiles.find(p => p.id === filters.assigneeId)?.full_name ?? filters.assigneeId}`}
                    onRemove={() => setFilters(f => ({ ...f, assigneeId: null }))}
                    dark={dark}
                  />
                )}
                {filters.department && (
                  <FilterChip
                    label={`DEPT: ${filters.department}`}
                    onRemove={() => setFilters(f => ({ ...f, department: null }))}
                    dark={dark}
                  />
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setFilters(EMPTY_TASK_FILTERS)}
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-medium ${t.input}`}
            >
              Clear All
            </button>
          </div>
        </div>
      )}

      {/* Sprint 13 — composable board filter bar (desktop only — the mobile
          equivalent is the overlay above). Every select narrows
          `visibleTasks` (the selectVisibleTasks() output) via applyFilters()
          — it can only ever shrink the authorized corpus. */}
      <div className="hidden md:flex flex-wrap items-center gap-2 mb-3">
        <select
          value={filters.status ?? 'ALL'}
          onChange={e => setFilters(f => ({ ...f, status: e.target.value === 'ALL' ? null : e.target.value as TaskStatus }))}
          className={`dp-select rounded-full border px-3 py-1.5 text-xs font-medium outline-none cursor-pointer ${t.input}`}
        >
          <option value="ALL">All Statuses</option>
          {STATUSES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>

        {/* Assignee dimension hidden for Tier 3: their visibleTasks corpus
            is already single-assignee (themselves) by definition, same
            rationale as the Department exclusion below. */}
        {!tierAsString(currentUser.tier).includes('Tier 3') && (
          <select
            value={filters.assigneeId ?? 'ALL'}
            onChange={e => setFilters(f => ({ ...f, assigneeId: e.target.value === 'ALL' ? null : e.target.value }))}
            className={`dp-select rounded-full border px-3 py-1.5 text-xs font-medium outline-none cursor-pointer ${t.input}`}
          >
            <option value="ALL">All Assignees</option>
            {assigneeOptions.map(u => <option key={u.id} value={u.id}>{u.full_name}</option>)}
          </select>
        )}

        {/* L1 DOM Exclusion: this control is structurally absent for Tier 2/3
            — not merely hidden via CSS — since lower tiers already have a
            single-department corpus by definition. */}
        {exec && (
          <select
            value={filters.department ?? 'ALL'}
            onChange={e => setFilters(f => ({ ...f, department: e.target.value === 'ALL' ? null : e.target.value }))}
            className={`dp-select rounded-full border px-3 py-1.5 text-xs font-medium outline-none cursor-pointer ${t.input}`}
          >
            <option value="ALL">All Departments</option>
            {SWITCHABLE_DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        )}

        {filters.status && (
          <FilterChip
            label={`STATUS: ${STATUSES.find(s => s.key === filters.status)?.label ?? filters.status}`}
            onRemove={() => setFilters(f => ({ ...f, status: null }))}
            dark={dark}
          />
        )}
        {filters.assigneeId && (
          <FilterChip
            label={`ASSIGNEE: ${allProfiles.find(p => p.id === filters.assigneeId)?.full_name ?? filters.assigneeId}`}
            onRemove={() => setFilters(f => ({ ...f, assigneeId: null }))}
            dark={dark}
          />
        )}
        {filters.department && (
          <FilterChip
            label={`DEPT: ${filters.department}`}
            onRemove={() => setFilters(f => ({ ...f, department: null }))}
            dark={dark}
          />
        )}
        {(filters.status || filters.assigneeId || filters.department) && (
          <button
            type="button"
            onClick={() => setFilters(EMPTY_TASK_FILTERS)}
            className={`text-[10px] font-mono uppercase tracking-tight transition-colors duration-150 ${t.sub} ${dark ? 'hover:text-slate-900 dark:hover:text-white' : 'hover:text-zinc-900'}`}
          >
            Clear All
          </button>
        )}

        {/* Intelligence Node Topology — 3D view toggle, adjacent to the
            filter bar. Switches the main view area only; RBAC filtering
            above (visibleTasks -> applyFilters) is unaffected by which
            view renders it. */}
        <div className={`ml-auto inline-flex items-center gap-1 rounded-full border p-1 ${dark ? 'bg-bgPanel border-zinc-800' : 'bg-white border-slate-200/80 shadow-sm'}`}>
          <button
            type="button"
            onClick={() => setViewMode('kanban')}
            aria-label="Kanban view"
            aria-pressed={viewMode === 'kanban'}
            className={`p-1.5 rounded-full transition-colors duration-150 ${
              viewMode === 'kanban' ? (dark ? 'bg-white text-black' : 'bg-zinc-900 text-white') : t.sub
            }`}
          >
            <LayoutGrid size={14} />
          </button>
          {/* Workload Terrain. Available to every tier, NOT gated to Tier 1:
              the encoding is RBAC-safe by construction — buildTerritories()
              aggregates only what selectVisibleTasks() already returned, so a
              Tier 3 operator sees a terrain built from their own tasks alone.
              Gating the affordance would withhold a view that discloses
              nothing. */}
          <button
            type="button"
            onClick={() => setViewMode('terrain')}
            aria-label="Workload Terrain view"
            aria-pressed={viewMode === 'terrain'}
            className={`p-1.5 rounded-full transition-colors duration-150 ${
              viewMode === 'terrain' ? (dark ? 'bg-white text-black' : 'bg-zinc-900 text-white') : t.sub
            }`}
          >
            <Mountain size={14} />
          </button>
        </div>
      </div>

      {/* ── New Project modal (Tier 1) ─────────────────────────────────── */}
      {showNewProject && exec && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setShowNewProject(false)}
        >
          <form
            onSubmit={handleCreateProject}
            onClick={e => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl ${dark ? 'bg-bgModal border-zinc-800' : 'bg-white border-zinc-200'}`}
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className={`text-xl font-semibold ${dark ? 'text-white' : 'text-zinc-900'}`}>Authorise Project</h2>
                <p className={`mt-0.5 text-xs ${t.sub}`}>Tier 1 command authority.</p>
              </div>
              <button type="button" onClick={() => setShowNewProject(false)} className={t.sub}>
                <X size={20} />
              </button>
            </div>

            <label className={`block text-xs font-bold mb-2 ${t.sub}`}>
              Title <span className="text-[10px] font-medium text-zinc-500">(Required)</span>
            </label>
            <input
              value={projTitle}
              onChange={e => setProjTitle(e.target.value)}
              maxLength={120}
              placeholder="Gov AI Tender"
              className={`mb-4 w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
            />

            <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Department</label>
            <select
              value={projDepartment}
              onChange={e => setProjDepartment(e.target.value)}
              className={`dp-select mb-4 w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
            >
              {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
            </select>

            <label className={`block text-xs font-bold mb-2 ${t.sub}`}>
              Total Budget <span className="text-[10px] font-medium text-zinc-500">(Optional)</span>
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={projBudget}
              onChange={e => setProjBudget(e.target.value)}
              placeholder="Leave blank if not yet agreed"
              className={`mb-1 w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
            />
            {/* Stated because the distinction is load-bearing downstream: the
                Ledger renders NULL as 'N/A' and 0 as GH₵0.00. */}
            <p className={`mb-4 text-[10px] ${t.sub}`}>Blank stores no budget — not GH₵0.00.</p>

            <label className={`block text-xs font-bold mb-2 ${t.sub}`}>
              Due Date <span className="text-[10px] font-medium text-zinc-500">(Optional)</span>
            </label>
            <input
              type="date"
              value={projDueDate}
              onChange={e => setProjDueDate(e.target.value)}
              className={`dp-date mb-4 w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
            />

            {projError && <p className="mb-3 text-xs font-medium text-rose-400">{projError}</p>}

            <button
              type="submit"
              disabled={!projTitle.trim() || isCreatingProject}
              className="w-full rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isCreatingProject ? 'Authorising…' : 'Authorise Project'}
            </button>
          </form>
        </div>
      )}

      {cancelTarget && exec && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => { if (!cancelAction.isPending) setCancelTarget(null); }}
        >
          <div
            onClick={e => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl ${dark ? 'bg-bgModal border-zinc-800' : 'bg-white border-zinc-200'}`}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 className={`text-xl font-semibold ${dark ? 'text-white' : 'text-zinc-900'}`}>Cancel Project</h2>
                <p className={`mt-0.5 text-xs ${t.sub}`}>Tier 1 command authority. Soft-archive only — no records are deleted.</p>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={cancelAction.isPending}
                className={t.sub}
              >
                <X size={20} />
              </button>
            </div>
            <p className={`text-sm ${t.text}`}>
              [{cancelTarget.display_key}] {cancelTarget.title} will leave the daily board.
              Unspent budget is clawed back onto the financial ledger as a reversing entry.
              Tasks remain attached.
            </p>
            {cancelAction.error && (
              <p className="mt-3 text-xs font-medium text-rose-400">{cancelAction.error}</p>
            )}
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={cancelAction.isPending}
                className={`rounded-2xl px-4 py-2 text-sm font-medium ${t.sub}`}
              >
                Keep project
              </button>
              <button
                type="button"
                onClick={handleConfirmCancelProject}
                disabled={cancelAction.isPending}
                className="rounded-2xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {cancelAction.isPending ? 'Cancelling…' : 'Confirm cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DP-FIND-08 — a refused drop must SAY why. Without this the card simply
          fails to move and the operator concludes the drag did not register. */}
      {/* Two failure sources, one banner. `transitionError` is the client-side
          workflow-rule refusal (amber — you asked for something disallowed);
          `statusAction.error` is a server refusal after an optimistic move
          already rolled back (rose — the system could not do it). Different
          colours because they call for different responses. */}
      {(transitionError || statusAction.error) && (
        <div className={`mb-3 flex items-start justify-between gap-4 rounded-xl border px-4 py-3 ${
          transitionError
            ? 'border-amber-500/40 bg-amber-500/10'
            : 'border-rose-500/40 bg-rose-500/10'
        }`}>
          <p className={`text-sm font-medium ${transitionError ? 'text-amber-400' : 'text-rose-400'}`}>
            {transitionError ?? statusAction.error}
          </p>
          <button
            type="button"
            onClick={() => { setTransitionError(null); statusAction.clearError(); }}
            className={`shrink-0 text-xs font-semibold uppercase tracking-wide ${
              transitionError ? 'text-amber-400 hover:text-amber-300' : 'text-rose-400 hover:text-rose-300'
            }`}
          >
            Dismiss
          </button>
        </div>
      )}

      {viewMode === 'terrain' ? (
        <div className="flex flex-1 min-h-0 flex-col">
          {/* `filtered` deliberately NOT passed. The terrain is an executive
              overview of the whole authorised corpus; feeding it the
              search/filter-narrowed set would make territories shrink as
              someone types, which is the opposite of a wall display's job.
              `visibleTasks` is still the RBAC-scoped array — the tier gate is
              upstream of both, and buildTerritories re-applies it regardless. */}
          <WorkloadTerrain
            tasks={visibleTasks}
            currentUser={currentUser}
            error={profilesError}
            isLoading={isLoadingProfiles}
          />
        </div>
      ) : (
      /* Zero-container-lock: no flex-1, no min-h-0, no overflow-y-auto. The
         stack renders every lane at full natural height and <main> scrolls.
         gap-10 replaces the old border-drawn separation — with the lane boxes
         gone, whitespace is what divides one project from the next. */
      <div className="flex flex-col gap-10 pb-3">
        {/* ── PROJECT SWIMLANES ──────────────────────────────────────────
            Vertically stacked lanes, each wrapping its OWN horizontal strip
            of status columns. The board was previously one flat strip;
            grouping by project makes operational scope readable without
            opening anything.

            Drag-and-drop is unaffected: handleDropOnColumn only ever changes
            `status`, never `project_id`, so a card cannot leave its lane by
            being dragged. Cross-project moves are deliberately not a drag
            gesture — that is a scope change, not a workflow step. */}
        {visibleSwimlanes.length === 0 && (
          <div className={`rounded-xl border border-dashed py-12 text-center ${dark ? 'border-zinc-800' : 'border-slate-300'}`}>
            <p className={`text-sm font-medium ${t.sub}`}>No tasks match the current filters.</p>

            {/* ── RBAC LEAK CLOSED ──────────────────────────────────────────
                This button was the ONLY task-creation trigger on the board with
                no gate. Its twin on the backlog column header (further down) has
                always carried `exec &&`; this one did not, so any Tier 2 or
                Tier 3 operator who filtered the board to zero results was handed
                a "+ New Task" affordance the rest of the view withholds from
                them. Filtering to empty is ordinary use, not an edge case.

                Gated on `exec` — the same binding the column header uses — so
                the two cannot drift apart again. `exec` is
                isExecutive(currentUser), which resolves Tier 1 ONLY.

                ⚠ NOT `currentUser.clearance === 1`. The User type has no
                `clearance` field at all; `clearance` is a free-text column on
                public.profiles holding a label ("Tier 2", "Restricted"), not
                the permission axis. That comparison would evaluate
                `undefined === 1` — permanently false — and would have hidden
                the button from Tier 1 executives as well, turning a permission
                leak into a total loss of the feature. `tier` is the axis, and
                isExecutive() is its single declarative reader. */}
            {exec && (
              <button
                onClick={openNewTask}
                className={`text-xs font-medium ${t.sub} hover:text-slate-900 dark:hover:text-white transition-colors duration-150`}
              >
                + New Task
              </button>
            )}
          </div>
        )}

        {visibleSwimlanes
          // Purely presentational: this narrows which lanes RENDER and never
          // widens them. The RBAC-scoped corpus behind `swimlanes` is
          // unchanged, so the filter cannot surface a project the operator
          // could not already see. The Unscoped lane (project === null) hides
          // whenever a specific project is selected, which is correct — it is
          // by definition not that project.
          .map(({ project, tasks: laneTasks }) => (
          <section key={project?.id ?? '__unscoped'} className="flex flex-col">
            {/* Lane header — typographic hierarchy only. The rounded-xl border
                and tinted fill are gone: with lanes separated by gap-10 the box
                was drawing a boundary whitespace already communicated. Scale
                and weight now carry the hierarchy (text-lg semibold title vs
                text-[11px] muted metadata). */}
            <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              {project ? (
                <>
                  <span className="font-mono text-[11px] text-cyan-400">{project.display_key}</span>
                  <h2 className={`text-lg font-semibold tracking-tight ${dark ? 'text-white' : 'text-zinc-900'}`}>
                    {project.title}
                  </h2>
                  <span className={`text-[11px] ${t.sub}`}>{project.department}</span>
                  {/* Status reduced from a filled pill to coloured text. The
                      colour still carries the signal; the chip around it was
                      the structural noise. ARCHIVED/COMPLETE stay muted so
                      only live states draw the eye. */}
                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${
                    project.status === 'ACTIVE'
                      ? 'text-emerald-500'
                      : project.status === 'ON_HOLD'
                        ? 'text-amber-500'
                        : t.sub
                  }`}>
                    {project.status.replace('_', ' ')}
                  </span>
                  {project.due_date && (
                    <span className={`text-[11px] ${t.sub}`}>Due {fmtDate(project.due_date)}</span>
                  )}
                  {exec && isCancellableProjectStatus(project.status) && (
                    <button
                      type="button"
                      onClick={() => { cancelAction.clearError(); setCancelTarget(project); }}
                      className="text-[11px] font-medium text-rose-400 transition-colors hover:text-rose-300"
                    >
                      Cancel Project
                    </button>
                  )}
                  <span className={`ml-auto text-[11px] ${t.sub}`}>
                    {laneTasks.length} {laneTasks.length === 1 ? 'task' : 'tasks'}
                  </span>
                </>
              ) : (
                <>
                  {/* Tasks whose project is unreadable (RLS) or archived.
                      Shown rather than dropped — a task disappearing from the
                      board is worse than one lacking a header. */}
                  <h2 className={`text-lg font-semibold tracking-tight ${dark ? 'text-zinc-300' : 'text-zinc-700'}`}>Unscoped</h2>
                  <span className={`text-[11px] ${t.sub}`}>Project not visible to you</span>
                  <span className={`ml-auto text-[11px] ${t.sub}`}>
                    {laneTasks.length} {laneTasks.length === 1 ? 'task' : 'tasks'}
                  </span>
                </>
              )}
            </div>

          {/* overflow-x-auto is RETAINED: this is the horizontal mobile snap
              strip, not a vertical lock, and removing it would break the
              swipe-between-columns gesture below md. Only the VERTICAL
              constraints were the target.

              Default align-items:stretch is also retained on purpose — it
              makes every column in a lane share the tallest column's height,
              so an empty column is still a full-height drop target rather
              than a thin sliver (guardrail 1). */}
          <div className="flex gap-6 overflow-x-auto no-scrollbar pb-2 snap-x snap-mandatory scroll-smooth md:snap-none">
        {STATUSES.map(col => {
          const columnTasks = laneTasks.filter(tk => tk.status === col.key);
          return (
            <section
              key={col.key}
              onDragOver={e => { e.preventDefault(); setDragOverCol(col.key); }}
              onDragLeave={() => setDragOverCol(prev => (prev === col.key ? null : prev))}
              onDrop={e => { e.preventDefault(); handleDropOnColumn(col.key); }}
              // DP-FIND-61's `min-h-0` is REMOVED, not lost: it existed only to
              // let this column shrink so its inner list could own a scroll.
              // There is no inner scroll any more — the column renders every
              // card at natural height and the page scrolls — so min-h-0 would
              // now do the opposite of what it was added for.
              //
              // No rounded-xl/border box either: the drag tint below is the
              // only case where this element paints anything at all.
              className={`w-[85vw] shrink-0 snap-center md:w-auto md:shrink md:flex-1 md:min-w-[220px] md:snap-align-none flex flex-col rounded-lg transition-colors duration-150 ${
                dark ? '' : 'border border-slate-200/80 bg-white/70 p-2'
              } ${
                // Only tint a column the current drag may legally enter. An
                // illegal target gets no affordance at all, so the rule is
                // visible during the drag rather than only on release.
                dragOverCol === col.key && draggedStatus && isValidTransition(draggedStatus, col.key)
                  ? (dark ? 'bg-zinc-900/40' : 'bg-slate-100/80')
                  : dragOverCol === col.key && draggedStatus
                    ? 'bg-rose-500/5 ring-1 ring-rose-500/30'
                    : ''
              }`}
            >
              {/* Column header — a text label, not a container. The icon is
                  dropped: uppercase + tracking-wider already reads as a
                  section marker, and the glyph was decoration competing with
                  the project title directly above it. */}
              <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-3 px-1">
                <div className="flex items-baseline gap-2">
                  <h3 className={`text-xs font-semibold uppercase tracking-wider ${dark ? 'text-zinc-400' : 'text-slate-500'}`}>
                    {tierAsString(currentUser.tier).includes('Tier 3') && col.tier3Label ? col.tier3Label : col.label}
                  </h3>
                  <span className={`font-mono text-[11px] ${t.sub}`}>{columnTasks.length}</span>
                </div>
                {col.key === 'backlog' && exec && (
                  <button
                    onClick={openNewTask}
                    className={`shrink-0 text-xs font-medium ${t.sub} hover:text-slate-900 dark:hover:text-white transition-colors duration-150`}
                  >
                    + New Task
                  </button>
                )}
              </header>
              {/* The column body no longer owns a scroll — this is the change
                  that unlocks the page. overflow-y-auto and min-h-0 are both
                  gone; every card renders and <main> handles the overflow.
                  pr-1 went with the scrollbar it was clearing.

                  flex-1 STAYS, and is load-bearing for drag-and-drop: it makes
                  this element fill the stretched column height, so the drop
                  zone's bounding box covers the whole lane rather than
                  stopping at the last card (guardrail 1). The drop handler is
                  on the parent <section>, so the box is measured from natural
                  DOM height either way. */}
              <div className="flex-1">
                {columnTasks.length === 0 ? (
                  <div
                    className={`grid min-h-[7rem] place-items-center rounded-xl border border-dashed px-3 py-6 text-center transition-colors duration-150 ${
                      dragOverCol === col.key
                        ? 'border-blue-500/60 bg-blue-500/5'
                        : dark ? 'border-white/10' : 'border-slate-200'
                    }`}
                  >
                    <p className={`text-[11px] font-medium ${t.sub}`}>
                      {dragOverCol === col.key ? 'Release to move here' : 'Drop a task here'}
                    </p>
                  </div>
                ) : (
                <div className="grid gap-2">
                {columnTasks.map(task => {
                  const assigneeProfile = allProfiles.find(p => p.id === task.assigneeId);
                  const assignee = assigneeProfile
                    ? { name: assigneeProfile.full_name, initials: deriveInitials(assigneeProfile.full_name) }
                    : undefined;
                  // Sourced from public.subtasks — the SAME table TaskPanel's
                  // checklist reads. It previously counted CHILD TASKS
                  // (parent_task_id) while the panel counted checklist rows, so
                  // one task showed two different "N/M" figures and ticking an
                  // item moved only the panel. Child tasks are already
                  // represented on the board as their own cards with a parent
                  // chip, so nothing is lost by not double-counting them here.
                  const rollup     = task.rowId ? subtaskRollups.get(task.rowId) : undefined;
                  const subTotal   = rollup?.total ?? 0;
                  const subDone    = rollup?.completed ?? 0;
                  const subPct     = subTotal > 0 ? Math.round((subDone / subTotal) * 100) : 0;
                  // Strictly: every subtask done AND at least one exists. The
                  // `subTotal > 0` guard is what stops an empty checklist from
                  // reporting "Ready to Review" on a backlog card, since
                  // 0 === 0 is otherwise true.
                  const subAllDone = subTotal > 0 && subDone === subTotal;
                  const isDragging = draggedTaskId === task.id;
                  return (
                    <button
                      key={task.id}
                      draggable
                      onDragStart={e => {
                        e.dataTransfer.effectAllowed = 'move';
                        setDraggedTaskId(task.id);
                      }}
                      onDragEnd={() => {
                        setDraggedTaskId(null);
                        setDragOverCol(null);
                      }}
                      onClick={() => { setSelectedTask(task); setSelectedTaskInitialTab(undefined); }}
                      className={`w-full text-left rounded-xl border p-3 cursor-pointer hover:border-zinc-600 transition-colors duration-200 ${t.card} ${
                        subAllDone
                          ? dark ? 'border-emerald-800/60' : 'border-emerald-300/70'
                          : ''
                      } ${isDragging ? 'opacity-50 border-dashed border-2 border-zinc-500' : ''}`}
                    >
                      <div className="flex items-center justify-between mb-2 gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {/* DP-FIND-65 — live public.tasks.priority, mapped by
                              mapTaskRowToTask (lib/data.ts). Not derived from
                              anything client-side and not defaulted here. */}
                          <PriorityDot priority={task.priority} />
                          <span className={`font-mono text-[11px] truncate ${t.sub}`}>{task.id}</span>
                        </div>
                        <Avatar user={assignee} />
                      </div>
                      {task.parentTaskId && (() => {
                        const parentRef = parentRefByRowId.get(task.parentTaskId);
                        // A parent outside the caller's visible set (RLS, or a
                        // department silo) resolves to nothing. Render a
                        // neutral label rather than the uuid — the operator
                        // learns the task is delegated without being shown a
                        // primary key they cannot act on.
                        return (
                          <div
                            className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1 truncate"
                            title={parentRef ? parentRef.title : undefined}
                          >
                            Objective: {parentRef ? parentRef.ref : 'Parent task'}
                          </div>
                        );
                      })()}
                      {/* line-clamp-2, not truncate (P2-1). createTask caps titles at 120
                          chars; at 13px in a ~220px column that wraps to ~6 lines and
                          triples the card height. Because Kanban columns are
                          align-items:stretch, ONE such card inflates every sibling
                          column in the swimlane. Two lines is enough to disambiguate
                          most titles, where a single-line truncate would not.
                          `title` carries the full text for the hover tooltip. */}
                      <p
                        title={task.title}
                        className={`text-[13px] font-medium leading-snug mb-2 line-clamp-2 ${t.text}`}
                      >{task.title}</p>
                      <div className="flex items-center justify-between">
                        <StatusBadge status={task.status} dark={dark} />
                        {task.dueDate && <span className={`text-[11px] font-medium ${t.sub}`}>{fmtDate(task.dueDate)}</span>}
                      </div>

                      {/* ── Sub-task Roll-Up Indicator ──────────────────── */}
                      {subTotal > 0 && (
                        <div className={`mt-2.5 pt-2 border-t ${dark ? 'border-zinc-800/60' : 'border-slate-200/80'}`}>
                          {/* Progress bar track */}
                          <div className={`w-full h-1 rounded-full mb-1.5 ${dark ? 'bg-zinc-800' : 'bg-slate-200'}`}>
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${subAllDone ? 'bg-emerald-500' : 'bg-blue-500/70'}`}
                              style={{ width: `${subPct}%` }}
                            />
                          </div>
                          {/* Fraction / ready label */}
                          {subAllDone ? (
                            <span className="text-xs text-emerald-500/80 font-semibold tracking-wide">
                              ✓ Ready to Review
                            </span>
                          ) : (
                            <span className="text-xs text-zinc-500 font-medium">
                              {subDone}/{subTotal} Completed
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
                </div>
                )}
              </div>
            </section>
          );
        })}
          </div>
          </section>
        ))}
      </div>
      )}

      {selectedTask && (
        <TaskPanel
          // Forces a clean remount per task id, so initialTab (and the
          // drawer's other per-task local state) never bleeds over from
          // whatever task was previously open — needed for notification
          // deep-links to reliably land on the requested tab.
          key={selectedTask.id}
          task={selectedTask}
          tasks={tasks}
          currentUser={currentUser}
          dark={dark}
          showDelete={exec}
          initialTab={selectedTaskInitialTab}
          onClose={() => setSelectedTask(null)}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onAddAuditEntry={onAddAuditEntry}
        />
      )}

      {/* L1 DOM EXCLUSION. Both triggers are gated and handleNewTask re-checks
          `exec` before submitting, so this is the third layer — but it is the
          one that keeps the form out of the DOM entirely rather than merely
          unreachable. Matches how the Tier 1 intelligence ticker is handled
          above: structurally absent for lower tiers, never hidden with CSS. */}
      {showNewTask && exec && (
        <div className={`fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 transition-opacity duration-150 ${newTaskEntered ? 'opacity-100' : 'opacity-0'}`}>
          <div className={`w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border p-6 ${dark ? 'bg-bgPanel border-zinc-800' : 'bg-bgOffWhite border-zinc-400'}`}>
            <div className="mb-5">
              <h2 className={`text-xl font-bold ${t.text}`}>Draft New Task</h2>
            </div>
            {newTaskError && (
              <div className={`mb-4 rounded-xl border px-3.5 py-2.5 text-sm ${dark ? 'border-red-900 bg-red-950/40 text-red-400' : 'border-red-300 bg-red-50 text-red-600'}`}>
                {newTaskError}
              </div>
            )}
            <form onSubmit={handleNewTask} className="space-y-4">
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Task Title</label>
                <input
                  autoFocus
                  value={draftTitle}
                  onChange={e => setDraftTitle(e.target.value)}
                  placeholder="What needs to be done?"
                  className={`w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                />
                {duplicateTitleTask && (
                  <p className="mt-1.5 text-xs font-medium text-rose-400">
                    A task titled &quot;{draftTitle.trim()}&quot; already exists in this project ({duplicateTitleTask.id}).
                  </p>
                )}
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>
                  Project <span className="text-[10px] font-medium text-zinc-500">(Required)</span>
                </label>
                {/* Command & Control: no orphaned tasks. When the board is
                    filtered to a project, openNewTask already seeded
                    draftProjectId from ?projectId= — the blank option is the
                    All Projects fallback so nothing is silently invented. */}
                <select
                  value={draftProjectId}
                  onChange={e => setDraftProjectId(e.target.value)}
                  disabled={projectsLoading || operationalProjects.length === 0}
                  className={`dp-select mb-4 w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input} disabled:opacity-50`}
                >
                  <option value="">
                    {projectsLoading ? 'Loading projects…' : 'Select a project'}
                  </option>
                  {operationalProjects.map(p => (
                    <option key={p.id} value={p.id}>{p.display_key} — {p.title}</option>
                  ))}
                </select>
                {!projectsLoading && operationalProjects.length === 0 && (
                  <p className="mb-4 text-[11px] font-medium text-amber-400">
                    No projects available. A Tier 1 operator must authorise one before tasks can be created.
                  </p>
                )}
                {projectsError && (
                  <p className="mb-4 text-[11px] font-medium text-rose-400">{projectsError}</p>
                )}

                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Due Date <span className="text-[10px] font-medium text-zinc-500">(Required)</span></label>
                <input
                  type="date"
                  value={draftDueDate}
                  onChange={e => setDraftDueDate(e.target.value)}
                  className={`dp-date w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                />
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>
                  Assignee
                  {/* DP-FIND-51 — the roster's in-flight state is stated, not
                      implied by an empty dropdown. */}
                  {isLoadingProfiles && (
                    <span className="ml-2 text-[10px] font-medium text-zinc-500">Loading personnel…</span>
                  )}
                </label>
                <select
                  value={draftAssignee}
                  onChange={e => setDraftAssignee(e.target.value)}
                  // DP-FIND-51: also disabled while the roster resolves. An
                  // enabled-but-empty select invites a selection that cannot
                  // be made, and previously left draftAssignee holding its
                  // seeded default with no matching option on screen.
                  disabled={!draftDepartment || isLoadingProfiles}
                  className={`dp-select w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input} disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  {/* Cross-referenced against the department chosen below
                      (draftDepartment), not currentUser.department — this
                      form is exec-only, so the old `exec ||` bypass meant
                      the assignee list never actually narrowed to the
                      selected department at all. */}
                  {/* No `role` column on public.profiles (verified against
                      the live schema) — and department is redundant to show
                      here anyway, since draftDeptUsers is already filtered
                      to draftDepartment. */}
                  {draftDeptUsers.map(p => (
                    <option key={p.id} value={p.id}>{p.full_name}</option>
                  ))}
                </select>
                {profilesError && (
                  <p className="mt-1.5 text-xs font-medium text-rose-400">{profilesError}</p>
                )}
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Department</label>
                <select
                  value={draftDepartment}
                  onChange={e => {
                    const newDept = e.target.value;
                    setDraftDepartment(newDept);
                    // SILENT ASSIGNEE SWAP — FIXED.
                    //
                    // This used to fall back to `deptUsers[0]?.id` — the first
                    // operator in the new department, chosen by array index.
                    // Changing department therefore silently reassigned the
                    // task to an arbitrary person the executive never picked,
                    // with the select showing a confident name as if it were a
                    // deliberate choice. Clearing an invalid assignee is
                    // correct; substituting a different one is not.
                    //
                    // Reset to '' so the "Select assignee" empty state shows
                    // and the choice must be made explicitly.
                    const deptUsers = allProfiles.filter(p => p.department === newDept);
                    if (!deptUsers.some(u => u.id === draftAssignee)) {
                      setDraftAssignee('');
                    }
                  }}
                  className={`dp-select w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                >
                  {SWITCHABLE_DEPARTMENTS.map(dept => (
                    <option key={dept} value={dept}>{dept}</option>
                  ))}
                </select>
              </div>
              <div>
                {/* Priority was previously hardcoded to 'MEDIUM' at the
                    createTask() call with no way for a user to choose it —
                    the column was written but never actually captured. */}
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Priority</label>
                <select
                  value={draftPriority}
                  onChange={e => setDraftPriority(e.target.value as TaskPriority)}
                  className={`dp-select w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                >
                  {TASK_PRIORITIES.map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-between gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowNewTask(false);
                    setDraftTitle('');
                    setDraftDueDate('');
                    setDraftDepartment(currentUser.department);
                    setDraftAssignee(currentUser.id);
                    setDraftProjectId('');
                  }}
                  className={`rounded-2xl border px-5 py-3 text-sm transition-colors duration-150 ${dark ? 'border-zinc-600 text-zinc-300 hover:bg-zinc-800/80' : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'}`}
                >
                  Cancel
                </button>
                {/* DP-FIND-54 — bound to validation, not only the in-flight
                    flag. handleSubmit already bails on `!draftTitle.trim()`,
                    but it did so SILENTLY: clicking Deploy with an empty title
                    returned early with no error, no spinner and no task, so
                    the button appeared simply not to work. The control is now
                    disabled until the form can actually succeed. The handler's
                    guard stays — `disabled` is an affordance, not a boundary. */}
                {/* DP-FIND-51/54/56 — the CTA now states the full contract:
                    title, department, a REQUIRED due date, a resolved roster,
                    and no submission already in flight. handleSubmit bailed
                    silently on a missing title or due date, so the button
                    simply appeared not to work. Handler guards remain — a
                    disabled attribute is an affordance, never a boundary. */}
                <button
                  type="submit"
                  disabled={
                    !draftTitle.trim() ||
                    // Mandatory hierarchy field — blocks submission outright.
                    !draftProjectId ||
                    !draftDepartment ||
                    !draftDueDate.trim() ||
                    isLoadingProfiles ||
                    isCreatingTask ||
                    !!duplicateTitleTask
                  }
                  className={`rounded-2xl px-5 py-3 text-sm font-semibold transition-colors duration-150 disabled:opacity-60 disabled:cursor-not-allowed ${dark ? 'bg-zinc-900 text-white hover:bg-zinc-800' : 'bg-zinc-100 text-black hover:bg-zinc-200'}`}
                >
                  {/* DP-FIND-70 — renamed from "Deploy Task". "Deployed" is the TERMINAL
    kanban status, so a Deploy button on the CREATE form implied the new
    task would land there rather than in Backlog, which is where it
    actually goes. */}
                  {isCreatingTask ? 'Creating…' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
