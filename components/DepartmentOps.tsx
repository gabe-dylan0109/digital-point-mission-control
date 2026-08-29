'use client';

import { useState, useMemo, useEffect } from 'react';
import type { Task, TaskStatus, User } from '../lib/types';
import {
  isExecutive,
  selectVisibleTasks,
  deriveDepartmentMetrics,
  tierAsString,
  findDuplicateTaskTitle,
} from '../lib/data';
import { createTask, fetchAssignableProfiles, type AssignableProfileRow } from '../app/actions/task.actions';
import {
  CircleDashed, Timer, Eye,
  AlertTriangle, TrendingUp, Layers, CalendarClock, Trash2,
} from 'lucide-react';

// ─── Sub-components ───────────────────────────────────────────────────────────

/** Narrowed to what the avatar actually needs — public.profiles has no
 *  role/color/tier columns, so requiring the full `User` here would force
 *  fabricating fields just to satisfy the prop. */
/** Mirrors app/page.tsx's derivation — profiles stores full_name only. */
function deriveInitials(name: string): string {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');
  return initials || '??';
}

function Avatar({ user }: { user: { name: string; initials: string } | undefined }) {
  if (!user) {
    return <div className="h-6 w-6 shrink-0 rounded-full bg-zinc-800" />;
  }
  return (
    <div
      className="h-6 w-6 text-[10px] shrink-0 rounded-full grid place-items-center font-semibold bg-zinc-800 text-zinc-200"
      title={user.name}
    >
      {user.initials}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; color: string }> = {
    backlog:     { label: 'Backlog',     color: 'text-zinc-400 bg-zinc-800/50' },
    in_progress: { label: 'In Progress', color: 'text-amber-500 bg-amber-500/10' },
    review:      { label: 'Review',      color: 'text-cyan-400 bg-blue-500/10' },
    deployed:    { label: 'Deployed',    color: 'text-emerald-500 bg-emerald-500/10' },
  };
  const m = map[status] ?? map.backlog;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${m.color}`}>
      {m.label}
    </span>
  );
}

function InteractiveStatusSelect({
  status,
  onChange,
  dark,
}: {
  status: string;
  onChange: (newStatus: string) => void;
  dark: boolean;
}) {
  const map: Record<string, { label: string; color: string }> = {
    backlog:     { label: 'BACKLOG',     color: 'text-zinc-400 bg-zinc-800/50' },
    in_progress: { label: 'IN PROGRESS', color: 'text-amber-500 bg-amber-500/10' },
    review:      { label: 'REVIEW',      color: 'text-cyan-400 bg-blue-500/10' },
    deployed:    { label: 'COMPLETED',    color: 'text-emerald-500 bg-emerald-500/10' },
  };
  const m = map[status] ?? map.backlog;
  return (
    <select
      value={status}
      onChange={e => onChange(e.target.value)}
      className={`dp-select inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border border-transparent outline-none cursor-pointer focus:ring-0 select-none ${m.color} ${dark ? 'bg-zinc-900/60' : 'bg-zinc-100/60'}`}
      style={{
        appearance: 'none',
        WebkitAppearance: 'none',
        textAlignLast: 'center',
        paddingRight: '6px',
        paddingLeft: '6px',
        colorScheme: 'dark',
      }}
    >
      <option value="backlog" className={dark ? 'bg-zinc-950 text-zinc-400 font-semibold' : 'bg-white text-zinc-600 font-semibold'}>BACKLOG</option>
      <option value="in_progress" className={dark ? 'bg-zinc-950 text-amber-500 font-semibold' : 'bg-white text-amber-600 font-semibold'}>IN PROGRESS</option>
      <option value="review" className={dark ? 'bg-zinc-950 text-cyan-400 font-semibold' : 'bg-white text-blue-600 font-semibold'}>REVIEW</option>
      <option value="deployed" className={dark ? 'bg-zinc-950 text-emerald-500 font-semibold' : 'bg-white text-emerald-600 font-semibold'}>COMPLETED</option>
    </select>
  );
}

const fmtDate = (d: string) =>
  new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

// ─── Props ────────────────────────────────────────────────────────────────────

interface DepartmentOpsProps {
  currentUser: User;
  tasks: Task[];
  dark: boolean;
  // onAddTask removed: sub-task delegation now writes directly to
  // public.tasks via the createTask Server Action, so there is no local-only
  // task to hand back up to the shell. Leaving the prop would have implied a
  // client-state creation path that no longer exists.
  onUpdateTask?: (t: Task) => void;
  onDeleteTask?: (id: string) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DepartmentOps({ currentUser, tasks, dark, onUpdateTask, onDeleteTask }: DepartmentOpsProps) {
  const exec = isExecutive(currentUser);

  // For Tier 1 executives: allow switching the viewed department
  const [activeDepartment, setActiveDepartment] = useState(currentUser.department);
  const [selectedTaskId, setSelectedTaskId]     = useState<string | null>(null);

  // Sub-task inline draft
  const [subTaskTitle, setSubTaskTitle]           = useState('');
  const [subTaskAssigneeId, setSubTaskAssigneeId] = useState('');
  const [subTaskDueDate, setSubTaskDueDate]       = useState('');
  /**
   * DP-FIND-90 — STATE ISOLATION, keyed by task id.
   *
   * These were scalars (`isDelegating: boolean`, `subTaskError: string|null`)
   * shared by every row in the mapped hierarchy. Delegating under one parent
   * therefore drove the spinner and error banner for ALL parents — the render
   * guarded it with `selectedTaskId === parent.id`, which papered over the
   * leak instead of removing it: the moment two rows could be open at once,
   * or selection changed mid-flight, the wrong row would light up.
   *
   * Record<taskId, …> makes each row's state genuinely its own, so isolation
   * is structural rather than a render-time coincidence.
   */
  const [delegatingByTask, setDelegatingByTask] = useState<Record<string, boolean>>({});
  const [subTaskErrorByTask, setSubTaskErrorByTask] = useState<Record<string, string | null>>({});

  // C-1 FIX: live public.profiles roster. This dropdown previously listed
  // lib/data.ts's mock USERS, whose ids ('u-kwame') are not UUIDs — every
  // delegation therefore sent an invalid assignee_id to createTask and was
  // rejected by the uuid/FK constraint. These ids are real profiles.id
  // values, satisfying Guardrail #1.
  const [profiles, setProfiles] = useState<AssignableProfileRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchAssignableProfiles(activeDepartment)
      .then(result => {
        if (cancelled || 'error' in result) return;
        setProfiles(result);
      })
      .catch(() => { /* dropdown stays empty; submit is guarded on a chosen id */ });
    return () => { cancelled = true; };
  }, [activeDepartment]);

  /** Identity lookup for rendering assignee names on existing sub-tasks. */
  const profileById = useMemo(
    () => new Map(profiles.map(p => [p.id, p])),
    [profiles]
  );

  /**
   * Delegation candidates: Tier 3 staff in the active department, excluding
   * the caller. The Tier 3 rule is preserved from the mock implementation —
   * `tier` is now read from the live profiles row rather than parsed out of
   * a descriptive mock string. Department scoping is applied server-side by
   * fetchAssignableProfiles for non-executives; re-applied here so a Tier 1
   * caller (who receives the full roster by design) still delegates only
   * within the department they are viewing.
   */
  const delegationCandidates = useMemo(
    () => profiles.filter(p =>
      p.tier === 3 && p.department === activeDepartment && p.id !== currentUser.id
    ),
    [profiles, activeDepartment, currentUser.id]
  );

  // ── L3 Silo — MUST go through selectVisibleTasks ──────────────────────────
  // selectVisibleTasks enforces Tier 2 users to only see their own dept tasks.
  const visibleTasks = useMemo(
    () => selectVisibleTasks(currentUser, tasks),
    [currentUser, tasks]
  );

  // For Tier 1 users who are browsing a different department, narrow further
  const deptTasks = useMemo(
    () => visibleTasks.filter(t => t.department === activeDepartment),
    [visibleTasks, activeDepartment]
  );

  // All departments visible to this user (for the Tier 1 switcher)
  const departments = useMemo(
    () => Array.from(new Set(visibleTasks.map(t => t.department))).sort(),
    [visibleTasks]
  );

  // Parent epics / independent top-level tasks in this department
  const parentMissions = useMemo(
    () => deptTasks.filter(t => !t.parentTaskId),
    [deptTasks]
  );


  // ── Derived metrics (Sprint 9 pure function) ──────────────────────────────
  const metrics = useMemo(() => deriveDepartmentMetrics(deptTasks), [deptTasks]);

  // ── Theme tokens ──────────────────────────────────────────────────────────
  const t = {
    page:       dark ? 'bg-bgApp text-zinc-300' : 'bg-zinc-50 text-zinc-700',
    panel:      dark ? 'bg-bgPanel border-zinc-800' : 'bg-white border-zinc-200',
    panelHover: dark ? 'hover:border-zinc-700' : 'hover:border-zinc-300',
    card:       dark ? 'bg-bgInput border-zinc-700/50' : 'bg-zinc-50 border-zinc-200',
    cardActive: dark ? 'border-white bg-zinc-800/50' : 'border-zinc-800 bg-zinc-100',
    textH:      dark ? 'text-white' : 'text-zinc-900',
    textSub:    dark ? 'text-zinc-500' : 'text-zinc-600',
    tabActive:  dark ? 'bg-zinc-800 text-white shadow-sm' : 'bg-zinc-200 text-zinc-900 shadow-sm',
    tabInactive:dark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-600 hover:text-zinc-700',
    input:      dark ? 'bg-bgInput border-zinc-800 text-white focus:border-zinc-500' : 'bg-white border-zinc-200 text-zinc-900 focus:border-zinc-400',
    select:     dark ? 'bg-bgApp border-zinc-700 text-white focus:border-zinc-500' : 'bg-white border-zinc-300 text-zinc-900 focus:border-zinc-400',
    colHeader:  dark ? 'text-zinc-300' : 'text-zinc-700',
    taskCard:   dark ? 'bg-bgPanel border-zinc-800 text-zinc-100 hover:border-zinc-600' : 'bg-white border-zinc-200 text-zinc-900 hover:border-zinc-400',
  };

  // ─────────────────────────────────────────────────────────────────────────

  // Keep track of which parent tasks are expanded
  const [expandedParentIds, setExpandedParentIds] = useState<Record<string, boolean>>({});

  // Task 3 — custom delete confirmation, replacing window.confirm. There is
  // no shared <DeleteModal /> component anywhere in this codebase (checked
  // before writing this); TaskPanel.tsx's own inline "Delete Task?" modal
  // is the real existing pattern, replicated here for visual consistency.
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const toggleParentExpand = (parentId: string) => {
    setExpandedParentIds(prev => ({
      ...prev,
      [parentId]: !prev[parentId],
    }));
  };

  // h-screen REMOVED (P1-1). It forced 100vh regardless of the parent,
  // overriding both <main>'s height AND its bottom padding — so the mobile
  // tab bar covered the last rows of every list and they could not be
  // scrolled into view. flex-1 alone already sizes this correctly against
  // the flex parent; h-screen was actively defeating it.
  return (
    <div className={`flex-1 ${t.page} overflow-y-auto no-scrollbar p-8 font-sans`}>

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className={`flex items-start justify-between mb-6 pb-5 border-b ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
        <div>
          <h1 className={`text-3xl font-bold tracking-tight ${t.textH} tracking-tight flex items-center gap-3`}>
            <Layers size={22} className="text-cyan-400" />
            Department Ops
          </h1>
          <p className={`text-xs mt-1 uppercase tracking-widest ${t.textSub}`}>
            {activeDepartment} · Command Center
          </p>
        </div>

        {/* Tier 1 department switcher */}
        {exec && (
          <select
            value={activeDepartment}
            onChange={e => {
              setActiveDepartment(e.target.value);
              setSelectedTaskId(null);
            }}
            className={`dp-select ${t.select} border text-sm rounded-lg px-4 py-2 outline-none transition-colors cursor-pointer`}
          >
            {departments.map(dept => (
              <option key={dept} value={dept}>{dept}</option>
            ))}
          </select>
        )}
      </div>

      {/* ── Metrics Bar ────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        {[
          { label: 'Backlog',     value: metrics.backlog,  icon: CircleDashed, accent: 'text-zinc-400' },
          { label: 'In Progress', value: metrics.active,   icon: Timer,        accent: 'text-amber-400' },
          { label: 'In Review',   value: metrics.review,   icon: Eye,          accent: 'text-cyan-400' },
          { label: 'Deployed',    value: metrics.deployed, icon: TrendingUp,   accent: 'text-emerald-400' },
        ].map(({ label, value, icon: Icon, accent }) => (
          <div key={label} className={`${t.panel} border rounded-xl p-5 flex items-center gap-4`}>
            <Icon size={20} className={accent} />
            <div>
              <p className={`font-mono text-2xl font-bold ${t.textH}`}>
                {String(value).padStart(2, '0')}
              </p>
              <p className={`text-[11px] uppercase tracking-wide ${t.textSub} mt-0.5`}>{label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Overdue + upcoming deadline strip */}
      {(metrics.overdueCount > 0 || metrics.upcomingDeadlines.length > 0) && (
        <div className={`flex flex-wrap gap-3 mb-6`}>
          {metrics.overdueCount > 0 && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-semibold">
              <AlertTriangle size={13} />
              <span className="font-mono font-bold">{metrics.overdueCount}</span> overdue task{metrics.overdueCount !== 1 ? 's' : ''}
            </div>
          )}
          {metrics.upcomingDeadlines.slice(0, 3).map(task => (
            <div key={task.id} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs">
              <CalendarClock size={13} />
              <span className="font-mono text-[10px] text-amber-500">{task.id}</span>
              <span className="truncate max-w-[160px]">{task.title}</span>
              {task.dueDate && <span className="font-mono text-[10px] opacity-70 shrink-0">→ {fmtDate(task.dueDate)}</span>}
            </div>
          ))}
        </div>
      )}

      {/* ── Expandable Task Tree (Hierarchical Data Grid) ──────────────────── */}
      <div className={`border rounded-xl overflow-hidden flex flex-col ${
        dark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
      }`}>
        <div className={`px-6 py-4 border-b flex items-center justify-between shrink-0 ${
          dark ? 'border-zinc-800' : 'border-zinc-200'
        }`}>
          <span className={`text-[10px] font-bold uppercase tracking-widest ${t.textSub}`}>
            Hierarchical Task Grid
          </span>
          <span className={`font-mono text-[10px] ${t.textSub}`}>{parentMissions.length} {parentMissions.length === 1 ? 'Objective' : 'Objectives'}</span>
        </div>

        <div className="divide-y divide-zinc-800/50 overflow-y-auto" style={{ maxHeight: 'calc(100vh - 360px)' }}>
          {parentMissions.length === 0 ? (
            <div className={`text-xs text-center py-10 ${t.textSub}`}>
              No parent objectives defined for this department.
            </div>
          ) : (
            parentMissions.map(parent => {
              const isExpanded = !!expandedParentIds[parent.id];
              // DP-FIND-81 (READ): parentTaskId holds a uuid, so it must be
              // compared against parent.rowId. Comparing it to parent.id (the
              // display key) was ALWAYS false — every parent silently rendered
              // zero children even when sub-tasks existed.
              const children = parent.rowId
                ? deptTasks.filter(t => t.parentTaskId === parent.rowId)
                : [];
              const statusDotMap: Record<string, string> = {
                backlog: 'bg-zinc-500', in_progress: 'bg-amber-400',
                review: 'bg-cyan-400', deployed: 'bg-emerald-500',
              };

              return (
                <div key={parent.id} className="flex flex-col">
                  {/* Parent Row */}
                  <div
                    onClick={() => toggleParentExpand(parent.id)}
                    className={`flex items-center justify-between px-6 py-4 cursor-pointer transition-colors ${
                      dark ? 'hover:bg-zinc-900/50' : 'hover:bg-zinc-100'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className={`text-zinc-500 transition-transform ${isExpanded ? 'rotate-90' : ''}`}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                          <path d="M9 18l6-6-6-6"/>
                        </svg>
                      </span>
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotMap[parent.status] ?? 'bg-zinc-500'}`} />
                      <span className={`font-mono text-xs ${t.textSub} shrink-0`}>{parent.id}</span>
                      <span className={`text-sm font-semibold leading-snug truncate ${t.textH}`}>{parent.title}</span>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      {parent.dueDate && (
                        <span className={`font-mono text-[10px] ${t.textSub}`}>{fmtDate(parent.dueDate)}</span>
                      )}
                      <StatusBadge status={parent.status} />
                    </div>
                  </div>

                  {/* Accordion Child Section */}
                  {isExpanded && (
                    <div className={`pl-12 pr-6 pb-4 border-l-2 ml-8 mb-2 flex flex-col gap-2 ${
                      dark ? 'border-zinc-800/80 bg-zinc-900/10' : 'border-zinc-200 bg-zinc-50/30'
                    }`}>
                      {children.length === 0 ? (
                        <div className={`text-[11px] py-2 ${t.textSub}`}>No delegated sub-tasks yet.</div>
                      ) : (
                        <div className="divide-y divide-zinc-800/30">
                          {children.map(child => {
                            // W-1 FIX: resolved against live profiles. The
                            // mock lookup could never match a real
                            // assignee_id UUID, so this always rendered the
                            // '—' fallback regardless of who was assigned.
                            const assigneeProfile = child.assigneeId ? profileById.get(child.assigneeId) : undefined;
                            const assignee = assigneeProfile
                              ? { name: assigneeProfile.full_name, initials: deriveInitials(assigneeProfile.full_name) }
                              : undefined;
                            return (
                              <div key={child.id} className="flex items-center justify-between py-2 text-xs group">
                                <div className="flex items-center gap-2 min-w-0 flex-1 pr-4">
                                  <span className={`font-mono text-[10px] ${t.textSub}`}>{child.id}</span>
                                  <span className={`font-medium ${t.textH} truncate`}>{child.title}</span>
                                </div>
                                <div className="flex items-center gap-4 shrink-0">
                                  <div className="flex items-center gap-2">
                                    <Avatar user={assignee} />
                                    <span className={`${t.textSub} text-[11px]`}>{assignee?.name ?? '—'}</span>
                                  </div>
                                  {!exec ? (
                                    <input
                                      type="date"
                                      value={child.dueDate || ''}
                                      onChange={e => {
                                        onUpdateTask?.({ ...child, dueDate: e.target.value || undefined });
                                      }}
                                      className={`dp-date text-[10px] rounded-lg border px-2 py-0.5 outline-none cursor-pointer shrink-0 ${
                                        dark
                                          ? 'bg-zinc-900 border-zinc-700 text-zinc-300 focus:border-zinc-500'
                                          : 'bg-zinc-50 border-zinc-200 text-zinc-700 focus:border-zinc-400'
                                      }`}
                                    />
                                  ) : (
                                    child.dueDate && (
                                      <span className={`font-mono text-[10px] ${t.textSub}`}>
                                        {child.dueDate}
                                      </span>
                                    )
                                  )}
                                  {exec
                                    ? <StatusBadge status={child.status} />
                                    : <InteractiveStatusSelect
                                        status={child.status}
                                        dark={dark}
                                        onChange={newStatus => {
                                          onUpdateTask?.({ ...child, status: newStatus as TaskStatus });
                                        }}
                                      />
                                  }
                                  {!exec && tierAsString(currentUser.tier).includes('Tier 2') && (
                                    <button
                                      type="button"
                                      onClick={() => setPendingDeleteId(child.id)}
                                      className="text-zinc-500 hover:text-red-400 p-0.5 rounded transition-colors hidden group-hover:block"
                                      aria-label="Delete sub-task"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Inline Sub-Task Creation form — Tier 2 Dept Leads only */}
                      {!exec && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!subTaskTitle.trim() || !subTaskAssigneeId) return;
                            // Pre-submit duplicate check (project-scoped, same
                            // project as the parent task — see the projectId
                            // comment on the createTask() call below). The
                            // real enforcement is createTask()'s own
                            // server-side check; this only saves a round trip.
                            const dupeSubTask = findDuplicateTaskTitle(tasks, parent.projectId, subTaskTitle);
                            if (dupeSubTask) {
                              setSubTaskErrorByTask(prev => ({
                                ...prev,
                                [parent.id]: `A task titled "${subTaskTitle.trim()}" already exists in this project (${dupeSubTask.id}).`,
                              }));
                              return;
                            }

                            // PERSISTENCE DOCTRINE: this previously built a
                            // Task object in memory via mintSubTaskId() and
                            // handed it to onAddTask() — local React state
                            // only, so every delegated sub-task vanished on
                            // refresh. It now writes a real public.tasks row
                            // with parent_task_id set, which is what makes it
                            // a genuine child of `parent`.
                            //
                            // Trade-off, flagged rather than hidden: the old
                            // dotted namespace (DP-004 -> DP-004.1) is gone.
                            // display_id is now allocated by the database-aware
                            // sequential generator in createTask, so a
                            // delegated sub-task gets an ordinary id. The
                            // parent link is carried by parent_task_id — a real
                            // FK — instead of by string convention.
                            // Keyed writes — only THIS parent's row changes.
                            setSubTaskErrorByTask(prev => ({ ...prev, [parent.id]: null }));
                            setDelegatingByTask(prev => ({ ...prev, [parent.id]: true }));
                            // scope 'delegated' — a Department Head raising a
                            // sub-task INSIDE their own department. This is the
                            // Tier 2 path the server deliberately permits, and
                            // it is why createTask could not simply be gated to
                            // Tier 1 wholesale: doing so would have broken
                            // delegation, which is a legitimate Tier 2 feature.
                            let result: Awaited<ReturnType<typeof createTask>>;
                            try {
                              result = await createTask({
                              title: subTaskTitle.trim(),
                              department: activeDepartment,
                              priority: 'MEDIUM',
                              assigneeId: subTaskAssigneeId,
                              dueDate: subTaskDueDate || undefined,
                              // DP-FIND-81 (WRITE): parent.rowId, NOT parent.id.
                              // parent.id is the display key ('DP-002'); sending
                              // it to a uuid column raised
                              // 22P02 invalid input syntax for type uuid and
                              // crashed every delegation.
                              parentTaskId: parent.rowId,
                              // A sub-task belongs to the SAME project as its
                              // parent — inherited, never chosen separately.
                              // Letting a child sit in a different project
                              // would break the swimlane grouping and mean a
                              // task tree spanning two operational scopes.
                              projectId: parent.projectId ?? '',
                              }, 'delegated');
                            } catch (err: unknown) {
                              setDelegatingByTask(prev => ({ ...prev, [parent.id]: false }));
                              console.error('[DepartmentOps] createTask threw:', err instanceof Error ? err.message : String(err));
                              setSubTaskErrorByTask(prev => ({
                                ...prev,
                                [parent.id]: 'The sub-task could not be delegated. Please try again.',
                              }));
                              return;
                            }
                            setDelegatingByTask(prev => ({ ...prev, [parent.id]: false }));

                            if ('error' in result) {
                              setSubTaskErrorByTask(prev => ({ ...prev, [parent.id]: result.error }));
                              return;
                            }

                            setSubTaskTitle('');
                            setSubTaskAssigneeId('');
                            setSubTaskDueDate('');
                          }}
                          className={`flex items-center gap-2 p-2 rounded-xl border mt-2 ${
                            dark ? 'bg-bgPanel border-zinc-800' : 'bg-white border-zinc-200'
                          }`}
                        >
                          <input
                            value={selectedTaskId === parent.id ? subTaskTitle : ''}
                            onChange={e => {
                              setSelectedTaskId(parent.id);
                              setSubTaskTitle(e.target.value);
                            }}
                            placeholder="Add delegated sub-task…"
                            className={`flex-1 text-[11px] bg-transparent outline-none placeholder:text-zinc-600 ${
                              dark ? 'text-white' : 'text-zinc-900'
                            }`}
                          />
                          <input
                            type="date"
                            value={selectedTaskId === parent.id ? subTaskDueDate : ''}
                            onChange={e => {
                              setSelectedTaskId(parent.id);
                              setSubTaskDueDate(e.target.value);
                            }}
                            className={`dp-date text-[10px] rounded-lg border px-2 py-1 outline-none cursor-pointer shrink-0 ${
                              dark
                                ? 'bg-zinc-900 border-zinc-700 text-zinc-300 focus:border-zinc-500'
                                : 'bg-zinc-50 border-zinc-200 text-zinc-700 focus:border-zinc-400'
                            }`}
                          />
                          <select
                            value={selectedTaskId === parent.id ? subTaskAssigneeId : ''}
                            onChange={e => {
                              setSelectedTaskId(parent.id);
                              setSubTaskAssigneeId(e.target.value);
                            }}
                            style={{ colorScheme: 'dark' }}
                            className={`dp-select text-[10px] rounded-lg border px-2 py-1 outline-none cursor-pointer shrink-0 ${
                              dark
                                ? 'bg-zinc-900 border-zinc-700 text-zinc-300 focus:border-zinc-500'
                                : 'bg-zinc-50 border-zinc-200 text-zinc-700 focus:border-zinc-400'
                            }`}
                          >
                            <option value="" disabled className="bg-zinc-900 text-white">Select Tier 3 Assignee…</option>
                            {delegationCandidates.length === 0 && (
                              <option value="" disabled className="bg-zinc-900 text-white">
                                No Tier 3 personnel in this department
                              </option>
                            )}
                            {/* `role` is not a public.profiles column — the
                                department is shown instead of fabricating one. */}
                            {delegationCandidates.map(p => (
                              <option key={p.id} value={p.id} className="bg-zinc-900 text-white">
                                {p.full_name} ({p.department ?? 'Unassigned'})
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            disabled={
                              Boolean(delegatingByTask[parent.id]) ||
                              selectedTaskId !== parent.id ||
                              !subTaskTitle.trim() ||
                              !subTaskAssigneeId ||
                              (selectedTaskId === parent.id && !!findDuplicateTaskTitle(tasks, parent.projectId, subTaskTitle))
                            }
                            className="text-[10px] font-bold px-3 py-1 rounded-lg bg-blue-600 text-white hover:bg-blue-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                          >
                            {delegatingByTask[parent.id] ? 'Saving…' : 'Add'}
                          </button>
                        </form>
                      )}
                      {/* No selectedTaskId guard needed any more: the error is
                          stored under this parent's own key, so it cannot
                          appear on a sibling row. */}
                      {subTaskErrorByTask[parent.id] && (
                        <p className="mt-1 text-[10px] font-medium text-rose-400">{subTaskErrorByTask[parent.id]}</p>
                      )}
                      {/* Live pre-submit duplicate warning — see the same
                          check inside the form's onSubmit above. */}
                      {selectedTaskId === parent.id && !subTaskErrorByTask[parent.id] && (() => {
                        const liveDupe = findDuplicateTaskTitle(tasks, parent.projectId, subTaskTitle);
                        return liveDupe ? (
                          <p className="mt-1 text-[10px] font-medium text-rose-400">
                            A task titled &quot;{subTaskTitle.trim()}&quot; already exists in this project ({liveDupe.id}).
                          </p>
                        ) : null;
                      })()}

                    </div>
                  )}

                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Custom delete confirmation — replaces window.confirm (Task 3),
          styled to match TaskPanel.tsx's existing "Delete Task?" modal. */}
      {pendingDeleteId && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPendingDeleteId(null)}
        >
          <div
            className={`rounded-2xl border p-6 w-full max-w-sm ${dark ? 'bg-[#121212] border-zinc-800' : 'bg-white border-zinc-200'}`}
            onClick={e => e.stopPropagation()}
          >
            <h2 className={`text-lg font-bold mb-2 ${dark ? 'text-white' : 'text-zinc-900'}`}>Delete Sub-Task?</h2>
            <p className={`text-sm mb-6 ${t.textSub}`}>
              Are you sure you want to delete this sub-task? This action cannot be undone.
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setPendingDeleteId(null)}
                className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                  dark ? 'bg-zinc-800 text-white hover:bg-zinc-700' : 'bg-zinc-100 text-black hover:bg-zinc-200'
                }`}
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onDeleteTask?.(pendingDeleteId);
                  setPendingDeleteId(null);
                }}
                className="rounded-xl px-4 py-2.5 text-sm font-semibold bg-red-500 text-white hover:bg-red-600 transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
