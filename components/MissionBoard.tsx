'use client';

import { useState, useMemo, useEffect } from 'react';
import type { Task, TaskStatus, User, Project } from '../lib/types';
import { USERS, PROJECTS, DEPARTMENTS, fmtDate, isExecutive, selectVisibleTasks, deriveExecutiveMetrics, type AuditLogEntry } from '../lib/data';
import TaskPanel from './TaskPanel';
import ExecutiveMetricBar from './ExecutiveMetricBar';
import {
  CircleDashed, Timer, Eye, CheckCircle2, Search, ChevronDown
} from 'lucide-react';

const SWITCHABLE_DEPARTMENTS = DEPARTMENTS.filter(d => d !== 'COMPANY-WIDE');

/**
 * DepartmentSwitcher — Tier 1 exclusive segmented control (Sprint 3).
 *
 * Purely a UI scoping control: its selected value composes ON TOP of
 * whatever selectVisibleTasks() already returned. It never bypasses or
 * replaces the Sprint 2 department silo — for Tier 1 that silo already
 * returns every task, and this switcher simply narrows the client-side
 * view further.
 */
function DepartmentSwitcher({ value, onChange, dark }: { value: string; onChange: (v: string) => void; dark: boolean }) {
  const base = dark ? 'text-zinc-400 hover:text-white' : 'text-zinc-500 hover:text-zinc-900';
  const active = dark ? 'bg-white text-black shadow-sm' : 'bg-zinc-900 text-white shadow-sm';
  const track = dark ? 'bg-[#121212] border-zinc-800' : 'bg-zinc-100 border-zinc-200';

  return (
    <div className={`inline-flex items-center gap-1 rounded-full border p-1 ${track}`}>
      {['ALL', ...SWITCHABLE_DEPARTMENTS].map(dept => (
        <button
          key={dept}
          type="button"
          onClick={() => onChange(dept)}
          className={`px-2.5 py-1 rounded-full text-xs font-semibold uppercase tracking-tight transition-colors duration-150 ${value === dept ? active : base}`}
        >
          {dept}
        </button>
      ))}
    </div>
  );
}

const STATUSES: { key: TaskStatus; label: string; tier3Label?: string; icon: React.ElementType }[] = [
  { key: 'backlog', label: 'Backlog', icon: CircleDashed },
  { key: 'in_progress', label: 'In Progress', icon: Timer },
  { key: 'review', label: 'Review', icon: Eye },
  { key: 'deployed', label: 'Deployed', tier3Label: 'Completed', icon: CheckCircle2 },
];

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

function Avatar({ user }: { user?: User }) {
  if (!user) return <div className="h-6 w-6 rounded-full bg-zinc-800 shrink-0" />;
  return (
    <div className="h-6 w-6 text-[10px] shrink-0 rounded-full bg-zinc-800 grid place-items-center font-semibold text-zinc-200" title={user.name}>
      {user.initials}
    </div>
  );
}

interface MissionBoardProps {
  currentUser: User;
  tasks: Task[];
  setTasks: (fn: (prev: Task[]) => Task[]) => void;
  dark: boolean;
  auditLog: AuditLogEntry[];
  onAddAuditEntry: (entry: AuditLogEntry) => void;
}

export default function MissionBoard({ currentUser, tasks, setTasks, dark, auditLog, onAddAuditEntry }: MissionBoardProps) {
  const [activeProject, setActiveProject] = useState<Project>(PROJECTS[0]);
  const [search, setSearch] = useState('');
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [deptScope, setDeptScope] = useState('ALL');
  const [showNewTask, setShowNewTask] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftAssignee, setDraftAssignee] = useState(currentUser.id);
  const [draftDueDate, setDraftDueDate] = useState('');
  const [draftDepartment, setDraftDepartment] = useState(currentUser.department);
  const [newTaskEntered, setNewTaskEntered] = useState(false);

  useEffect(() => {
    if (!showNewTask) {
      setNewTaskEntered(false);
      return;
    }
    const id = requestAnimationFrame(() => setNewTaskEntered(true));
    return () => cancelAnimationFrame(id);
  }, [showNewTask]);

  const exec = isExecutive(currentUser);
  const t = {
    bg: dark ? 'bg-[#0a0a0a] text-zinc-300' : 'bg-zinc-50 text-zinc-600',
    card: dark ? 'bg-[#121212] border-zinc-800 shadow-sm' : 'bg-white border-zinc-200 shadow-sm',
    input: dark ? 'bg-[#121212] border-zinc-800 text-white' : 'bg-white border-zinc-200 text-zinc-900',
    text: dark ? 'text-white' : 'text-zinc-900',
    sub: dark ? 'text-zinc-500' : 'text-zinc-400',
  };

  // Single chokepoint: all tier-based visibility is resolved exclusively by
  // selectVisibleTasks(). This is the Sprint 2 silo — it is never bypassed.
  // Tier 3: Further filter to only show tasks where assigneeId === currentUser.id.
  const visibleTasks = useMemo(
    () => {
      const base = selectVisibleTasks(currentUser, tasks);
      if (currentUser.tier.includes('Tier 3')) {
        return base.filter(t => t.assigneeId === currentUser.id && t.parentTaskId !== null);
      }
      return base.filter(t => t.parentTaskId === null);
    },
    [currentUser, tasks]
  );

  const filtered = useMemo(() => {
    // The DepartmentSwitcher (Tier 1 only) and search compose ON TOP of
    // visibleTasks — they narrow the client-side view but never widen it
    // beyond what selectVisibleTasks() already permits.
    //
    // Tier 3 exception: sub-tasks created via DepartmentOps may have been
    // seeded without a projectId. We surface them on "My Desk" so the board
    // is never blank for Tier 3 staff.
    const isTier3 = currentUser.tier.includes('Tier 3');
    let list = visibleTasks.filter(tk =>
      tk.projectId === activeProject.id || (isTier3 && !tk.projectId)
    );
    if (exec && deptScope !== 'ALL') list = list.filter(tk => tk.department === deptScope);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(tk => tk.title.toLowerCase().includes(q) || tk.id.toLowerCase().includes(q));
    }
    return list;
  }, [visibleTasks, activeProject, exec, deptScope, search, currentUser.tier]);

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
  // the current project's visible tasks on every render; no stored counters.
  const executiveMetrics = useMemo(() => {
    if (!exec) return null;
    const projectScoped = visibleTasks.filter(tk => tk.projectId === activeProject.id);
    return deriveExecutiveMetrics(projectScoped);
  }, [exec, visibleTasks, activeProject]);

  const overdueCount = useMemo(() => {
    const today = new Date('2026-07-19T02:11:04Z'); // Current simulated environment date
    today.setHours(0, 0, 0, 0);
    return tasks.filter(tk => tk.status !== 'deployed' && tk.dueDate && new Date(tk.dueDate) < today).length;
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

  const handleDelete = (id: string) => {
    setTasks(prev => prev.filter(tk => tk.id !== id));
    setSelectedTask(null);
  };

  const handleNewTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!exec) {
      console.error('ACCESS_DENIED: Task creation requires Tier 1 clearance.');
      return;
    }
    if (!draftTitle.trim()) return;
    if (!draftDueDate.trim()) return;
    const prefixes: Record<string, string> = { Software: 'DP', Design: 'DP', Data: 'DP', 'Comms & PR': 'DP', 'Executive Ops': 'EX' };
    const prefix = prefixes[draftDepartment] || 'DP';
    const newTask: Task = {
      id: `${prefix}-${Math.floor(100 + Math.random() * 900)}`,
      title: draftTitle,
      status: 'backlog',
      department: draftDepartment,
      assigneeId: draftAssignee,
      parentTaskId: null,
      dueDate: draftDueDate,
      projectId: activeProject.id,
    };
    setTasks(prev => [...prev, newTask]);
    setDraftTitle('');
    setDraftDueDate('');
    setDraftDepartment(currentUser.department);
    setDraftAssignee(currentUser.id);
    setShowNewTask(false);
  };

  return (
    <div className={`flex-1 overflow-auto flex flex-col p-3 ${t.bg}`}>
      {/* Header */}
      <div className="flex items-center justify-between mb-3 gap-3">
        <div>
          <h1 className={`text-base font-bold ${t.text} tracking-tight`}>
            {currentUser.tier.includes('Tier 3') ? `My Desk | ${currentUser.name.split(' ')[0].toUpperCase()}'S ASSIGNMENTS` : 'Mission Board | GLOBAL OPERATIONS'}
          </h1>
        </div>
        <div className="relative">
          <select
            value={activeProject.id}
            onChange={e => setActiveProject(PROJECTS.find(p => p.id === e.target.value) || PROJECTS[0])}
            className={`appearance-none rounded-full border pl-4 pr-10 py-1.5 text-sm font-medium outline-none cursor-pointer ${t.input}`}
          >
            {PROJECTS.map(p => (
              <option key={p.id} value={p.id}>{p.tag} {p.label}</option>
            ))}
          </select>
          <ChevronDown size={14} className={`absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none ${t.sub}`} />
        </div>
        <div className="relative flex-1 max-w-xs">
          <Search size={16} className={`absolute left-3 top-1/2 -translate-y-1/2 ${t.sub}`} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search tasks or IDs..."
            className={`w-full rounded-full border pl-9 pr-4 py-1 text-sm outline-none ${t.input}`}
          />
        </div>
        {/* Velocity Counters */}
        <div className="flex items-center gap-3 text-xs font-semibold">
          <div className="flex items-center gap-1.5">
            <span className={t.sub}>ACTIVE:</span>
            <span className={`font-mono transition-colors duration-150 ${t.text}`}>{velocityCounters.active}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={t.sub}>COMPLETED:</span>
            <span className={`font-mono transition-colors duration-150 ${t.text}`}>{velocityCounters.completed}</span>
          </div>
        </div>
        {/* L1 RBAC Exclusion: DepartmentSwitcher is structurally absent
            from the render tree for Tier 2 — not merely hidden via CSS. */}
        {exec && (
          <DepartmentSwitcher value={deptScope} onChange={setDeptScope} dark={dark} />
        )}
      </div>

      {/* Tier 1 Unified Intelligence Ticker — consolidates company-wide
          audit stats, project-scoped executive metrics, department
          distribution, and the review-bottleneck count into a single
          low-profile row. L1 RBAC Exclusion: structurally absent for
          Tier 2 sessions, never conditionally hidden via CSS. */}
      {exec && (
        <div className={`flex flex-wrap gap-x-3 gap-y-1 items-center px-3 py-1.5 text-[10px] uppercase tracking-tight ${dark ? 'bg-zinc-950/40 border border-zinc-800/80 text-zinc-400' : 'bg-zinc-100/50 border border-zinc-200 text-zinc-500'} shrink-0 mb-2 rounded-lg`}>
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-indigo-400">Intelligence ·</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span>Overdue (All):</span>
            <span className="font-mono font-bold text-red-400 transition-colors duration-150">{overdueCount}</span>
          </div>
          <div className="h-3 w-px bg-zinc-800/40" />
          <div className="flex items-center gap-1.5">
            <span>Unassigned:</span>
            <span className="font-mono font-bold text-amber-500 transition-colors duration-150">{unassignedCount}</span>
          </div>
          <div className="h-3 w-px bg-zinc-800/40" />
          <div className="flex items-center gap-1.5">
            <span>Access Denied (7d):</span>
            <span className="font-mono font-bold text-indigo-400 transition-colors duration-150">{accessDeniedCount7d}</span>
          </div>
          {executiveMetrics && <ExecutiveMetricBar metrics={executiveMetrics} dark={dark} />}
          <div className="h-3 w-px bg-zinc-800/40" />
          <div className="flex items-center gap-1.5">
            <span>Review Pending:</span>
            <span className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono font-bold normal-case transition-colors duration-150 ${dark ? 'bg-amber-500/10 text-amber-400' : 'bg-amber-100 text-amber-600'}`}>
              {reviewCount} {reviewCount === 1 ? 'Task' : 'Tasks'}
            </span>
          </div>
        </div>
      )}

      {/* Kanban */}
      <div className="flex gap-3 flex-1 overflow-x-auto pb-3">
        {STATUSES.map(col => {
          const columnTasks = filtered.filter(tk => tk.status === col.key);
          return (
            <section key={col.key} className="flex-1 min-w-[220px] flex flex-col">
              <header className="flex items-center justify-between mb-2 px-1">
                <div className="flex items-center gap-2">
                  <col.icon size={14} className={t.sub} />
                  <h3 className={`text-sm font-semibold ${dark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {currentUser.tier.includes('Tier 3') && col.tier3Label ? col.tier3Label : col.label}
                  </h3>
                  <span className={`font-mono text-[11px] ${t.sub}`}>{columnTasks.length}</span>
                </div>
                {col.key === 'backlog' && exec && (
                  <button
                    onClick={() => setShowNewTask(true)}
                    className={`text-xs font-medium ${t.sub} hover:text-white transition-colors duration-150`}
                  >
                    + New Task
                  </button>
                )}
              </header>
              <div className="grid gap-2">
                {columnTasks.map(task => {
                  const assignee   = USERS.find(u => u.id === task.assigneeId);
                  const subTasks   = tasks.filter(t => t.parentTaskId === task.id);
                  const subTotal   = subTasks.length;
                  const subDone    = subTasks.filter(t => t.status === 'deployed').length;
                  const subPct     = subTotal > 0 ? Math.round((subDone / subTotal) * 100) : 0;
                  const subAllDone = subTotal > 0 && subDone === subTotal;
                  return (
                    <button
                      key={task.id}
                      onClick={() => setSelectedTask(task)}
                      className={`w-full text-left rounded-xl border p-3 cursor-pointer hover:border-zinc-600 transition-all duration-200 hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none motion-reduce:transition-none motion-reduce:hover:translate-x-0 motion-reduce:hover:translate-y-0 ${t.card} ${
                        subAllDone
                          ? dark ? 'border-emerald-800/60' : 'border-emerald-300/70'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className={`font-mono text-[11px] ${t.sub}`}>{task.id}</span>
                        <Avatar user={assignee} />
                      </div>
                      {task.parentTaskId && (
                        <div className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1">
                          Objective: {task.parentTaskId}
                        </div>
                      )}
                      <p className={`text-[13px] font-medium leading-snug mb-2 ${t.text}`}>{task.title}</p>
                      <div className="flex items-center justify-between">
                        <StatusBadge status={task.status} dark={dark} />
                        {task.dueDate && <span className={`text-[11px] font-medium ${t.sub}`}>{fmtDate(task.dueDate)}</span>}
                      </div>

                      {/* ── Sub-task Roll-Up Indicator ──────────────────── */}
                      {subTotal > 0 && (
                        <div className={`mt-2.5 pt-2 border-t ${dark ? 'border-zinc-800/60' : 'border-zinc-100'}`}>
                          {/* Progress bar track */}
                          <div className={`w-full h-1 rounded-full mb-1.5 ${dark ? 'bg-zinc-800' : 'bg-zinc-100'}`}>
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${subAllDone ? 'bg-emerald-500' : 'bg-indigo-500/70'}`}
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
            </section>
          );
        })}
      </div>

      {selectedTask && (
        <TaskPanel
          task={selectedTask}
          currentUser={currentUser}
          dark={dark}
          showDelete={exec}
          onClose={() => setSelectedTask(null)}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onAddAuditEntry={onAddAuditEntry}
        />
      )}

      {showNewTask && (
        <div className={`fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 transition-opacity duration-150 ${newTaskEntered ? 'opacity-100' : 'opacity-0'}`}>
          <div className={`w-full max-w-md rounded-2xl border p-6 ${dark ? 'bg-[#121212] border-zinc-800' : 'bg-white border-zinc-200'}`}>
            <div className="mb-5">
              <h2 className={`text-xl font-bold ${t.text}`}>Draft New Task</h2>
            </div>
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
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Due Date <span className="text-[10px] font-medium text-zinc-500">(Required)</span></label>
                <input
                  type="date"
                  value={draftDueDate}
                  onChange={e => setDraftDueDate(e.target.value)}
                  className={`w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                />
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Assignee</label>
                <select
                  value={draftAssignee}
                  onChange={e => setDraftAssignee(e.target.value)}
                  className={`w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                >
                  {USERS.filter(u => exec || u.department === currentUser.department).map(u => (
                    <option key={u.id} value={u.id}>{u.name} — {u.role}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Department</label>
                <select
                  value={draftDepartment}
                  onChange={e => setDraftDepartment(e.target.value)}
                  className={`w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                >
                  {DEPARTMENTS.filter(d => d !== 'COMPANY-WIDE').map(dept => (
                    <option key={dept} value={dept}>{dept}</option>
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
                  }}
                  className={`rounded-2xl border px-5 py-3 text-sm transition-colors duration-150 ${dark ? 'border-zinc-600 text-zinc-300 hover:bg-zinc-800/80' : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`rounded-2xl px-5 py-3 text-sm font-semibold transition-colors duration-150 ${dark ? 'bg-zinc-900 text-white hover:bg-zinc-800' : 'bg-zinc-100 text-black hover:bg-zinc-200'}`}
                >
                  Deploy Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
