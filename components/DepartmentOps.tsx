'use client';

import React, { useState, useMemo } from 'react';
import type { Task, User } from '../lib/types';
import {
  USERS,
  isExecutive,
  selectVisibleTasks,
  deriveDepartmentMetrics,
} from '../lib/data';
import {
  CircleDashed, Timer, Eye, CheckCircle2, X,
  AlertTriangle, TrendingUp, Layers, CalendarClock,
} from 'lucide-react';

// ─── Status config ────────────────────────────────────────────────────────────

const STATUSES: { key: string; label: string; icon: React.ElementType }[] = [
  { key: 'backlog',     label: 'Backlog',     icon: CircleDashed },
  { key: 'in_progress', label: 'In Progress', icon: Timer },
  { key: 'review',      label: 'Review',      icon: Eye },
  { key: 'deployed',    label: 'Deployed',    icon: CheckCircle2 },
];

// ─── Sub-components ───────────────────────────────────────────────────────────

function Avatar({ user }: { user: User | undefined }) {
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
    review:      { label: 'Review',      color: 'text-indigo-400 bg-indigo-500/10' },
    deployed:    { label: 'Deployed',    color: 'text-emerald-500 bg-emerald-500/10' },
  };
  const m = map[status] ?? map.backlog;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${m.color}`}>
      {m.label}
    </span>
  );
}

const fmtDate = (d: string) =>
  new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

// ─── Props ────────────────────────────────────────────────────────────────────

interface DepartmentOpsProps {
  currentUser: User;
  tasks: Task[];
  dark: boolean;
  onAddTask: (t: Task) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DepartmentOps({ currentUser, tasks, dark, onAddTask }: DepartmentOpsProps) {
  const exec = isExecutive(currentUser);

  // For Tier 1 executives: allow switching the viewed department
  const [activeDepartment, setActiveDepartment] = useState(currentUser.department);
  const [activeTab, setActiveTab]               = useState<'board' | 'metrics'>('board');
  const [activeParentContext, setActiveParentContext] = useState<string>('independent');

  // Draft modal state
  const [isDraftingTask, setIsDraftingTask]   = useState(false);
  const [draftTitle, setDraftTitle]           = useState('');
  const [draftAssigneeId, setDraftAssigneeId] = useState('');
  const [draftDueDate, setDraftDueDate]       = useState('');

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

  // Users belonging to the currently-viewed department (from the closed USERS roster)
  const deptUsers = useMemo(
    () => USERS.filter(u => u.department === activeDepartment),
    [activeDepartment]
  );

  // Parent epics / independent top-level tasks in this department
  const parentMissions = useMemo(
    () => deptTasks.filter(t => !t.parentTaskId),
    [deptTasks]
  );

  // Kanban board tasks scoped to the active parent context
  const boardTasks = useMemo(
    () => deptTasks.filter(t =>
      activeParentContext === 'independent' ? !t.parentTaskId : t.parentTaskId === activeParentContext
    ),
    [deptTasks, activeParentContext]
  );

  // ── Derived metrics (Sprint 9 pure function) ──────────────────────────────
  const metrics = useMemo(() => deriveDepartmentMetrics(deptTasks), [deptTasks]);

  // ── Capacity helper (sub-tasks only, scoped to deptTasks) ─────────────────
  const calculateUserCapacity = (userId: string) => {
    const activeSubTasks = deptTasks.filter(
      t => t.assigneeId === userId && t.parentTaskId && t.status !== 'deployed'
    ).length;
    const maxCapacity = 8;
    const percentage  = Math.min((activeSubTasks / maxCapacity) * 100, 100);
    let colorClass = 'bg-cyan-500';
    if (activeSubTasks >= 4 && activeSubTasks <= 6) colorClass = 'bg-amber-500';
    if (activeSubTasks >= 7) colorClass = 'bg-red-500';
    return { activeTasks: activeSubTasks, percentage, colorClass, maxCapacity };
  };

  // ── Draft task submit ─────────────────────────────────────────────────────
  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() || !draftAssigneeId) return;

    const prefixes: Record<string, string> = {
      'Software':     'SW',
      'Design':       'DS',
      'Data':         'DT',
      'Comms & PR':   'PR',
      'Executive Ops':'EX',
    };
    const prefix = prefixes[activeDepartment] ?? 'DP';

    const newTask: Task = {
      id: `${prefix}-${Math.floor(100 + Math.random() * 900)}`,
      parentTaskId: activeParentContext === 'independent' ? null : activeParentContext,
      department: activeDepartment,
      title: draftTitle,
      assigneeId: draftAssigneeId,
      dueDate: draftDueDate || undefined,
      status: 'backlog',
    };

    onAddTask(newTask);
    setIsDraftingTask(false);
    setDraftTitle('');
    setDraftAssigneeId('');
    setDraftDueDate('');
  };

  // ── Theme tokens ──────────────────────────────────────────────────────────
  const t = {
    page:       dark ? 'bg-[#0a0a0a] text-zinc-300' : 'bg-zinc-50 text-zinc-700',
    panel:      dark ? 'bg-[#121212] border-zinc-800' : 'bg-white border-zinc-200',
    panelHover: dark ? 'hover:border-zinc-700' : 'hover:border-zinc-300',
    card:       dark ? 'bg-[#1a1a1a] border-zinc-700/50' : 'bg-zinc-50 border-zinc-200',
    cardActive: dark ? 'border-white bg-zinc-800/50' : 'border-zinc-800 bg-zinc-100',
    textH:      dark ? 'text-white' : 'text-zinc-900',
    textSub:    dark ? 'text-zinc-500' : 'text-zinc-400',
    tabActive:  dark ? 'bg-zinc-800 text-white shadow-sm' : 'bg-zinc-200 text-zinc-900 shadow-sm',
    tabInactive:dark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-700',
    input:      dark ? 'bg-[#1a1a1a] border-zinc-800 text-white focus:border-zinc-500' : 'bg-white border-zinc-200 text-zinc-900 focus:border-zinc-400',
    select:     dark ? 'bg-[#0a0a0a] border-zinc-700 text-white focus:border-zinc-500' : 'bg-white border-zinc-300 text-zinc-900 focus:border-zinc-400',
    colHeader:  dark ? 'text-zinc-300' : 'text-zinc-700',
    taskCard:   dark ? 'bg-[#121212] border-zinc-800 text-zinc-100 hover:border-zinc-600' : 'bg-white border-zinc-200 text-zinc-900 hover:border-zinc-400',
  };

  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div className={`flex-1 h-screen ${t.page} overflow-y-auto p-8 font-sans`}>

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className={`flex items-start justify-between mb-6 pb-5 border-b ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
        <div>
          <h1 className={`text-2xl font-bold ${t.textH} tracking-tight flex items-center gap-3`}>
            <Layers size={22} className="text-indigo-400" />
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
              setActiveParentContext('independent');
            }}
            className={`${t.select} border text-sm rounded-lg px-4 py-2 outline-none transition-colors cursor-pointer`}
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
          { label: 'In Progress', value: metrics.active,   icon: Timer,        accent: 'text-amber-400' },
          { label: 'Backlog',     value: metrics.backlog,  icon: CircleDashed, accent: 'text-zinc-400' },
          { label: 'In Review',   value: metrics.review,   icon: Eye,          accent: 'text-indigo-400' },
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

      {/* ── View Toggle ────────────────────────────────────────────────────── */}
      <div className="flex justify-between items-center mb-6">
        <div className={`flex gap-1.5 ${dark ? 'bg-[#121212]' : 'bg-zinc-100'} w-fit p-1 rounded-lg border ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
          {(['board', 'metrics'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-1.5 text-xs font-bold rounded-md transition-all ${
                activeTab === tab ? t.tabActive : t.tabInactive
              }`}
            >
              {tab === 'board' ? 'Task Board' : 'Capacity Metrics'}
            </button>
          ))}
        </div>

        {activeTab === 'board' && (
          <button
            onClick={() => setIsDraftingTask(true)}
            className={`text-sm font-medium transition-colors flex items-center gap-1.5 ${t.textSub} hover:${t.textH}`}
          >
            + New Task
          </button>
        )}
      </div>

      {/* ── KANBAN BOARD ───────────────────────────────────────────────────── */}
      {activeTab === 'board' && (
        <div className="flex gap-5 items-start h-[calc(100vh-420px)] pb-4">

          {/* Operations Context panel */}
          <div className={`w-[280px] flex-shrink-0 ${t.panel} border rounded-xl p-4 h-full overflow-y-auto`}>
            <h2 className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${t.textSub} flex items-center gap-2`}>
              <div className="w-2 h-2 rounded-full bg-indigo-500" />
              Operations Context
            </h2>
            <div className="space-y-2.5">
              <div
                onClick={() => setActiveParentContext('independent')}
                className={`border rounded-lg p-3 cursor-pointer transition-colors hover:border-zinc-500 ${
                  activeParentContext === 'independent' ? t.cardActive : t.card
                }`}
              >
                <div className={`text-sm font-semibold ${t.textH} mb-0.5 leading-snug`}>Independent Operations</div>
                <div className={`text-xs ${t.textSub}`}>Isolated department tasks</div>
              </div>

              {parentMissions.map((epic: Task) => (
                <div
                  key={epic.id}
                  onClick={() => setActiveParentContext(epic.id)}
                  className={`border rounded-lg p-3 cursor-pointer transition-colors hover:border-zinc-500 ${
                    activeParentContext === epic.id ? t.cardActive : t.card
                  }`}
                >
                  <div className={`text-[10px] font-bold font-mono ${t.textSub} mb-0.5`}>{epic.id}</div>
                  <div className={`text-sm font-semibold ${t.textH} leading-snug`}>{epic.title}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Kanban columns */}
          <div className="flex-1 flex gap-4 h-full overflow-x-auto">
            {STATUSES.map(col => {
              const columnTasks = boardTasks.filter(t => t.status === col.key);
              return (
                <section key={col.key} className="flex-1 min-w-[240px] flex flex-col">
                  <header className="flex items-center gap-2 mb-3 px-1">
                    <col.icon size={14} className={t.textSub} />
                    <h3 className={`text-sm font-semibold ${t.colHeader}`}>{col.label}</h3>
                    <span className={`font-mono text-[11px] ${t.textSub}`}>{columnTasks.length}</span>
                  </header>

                  <div className="grid gap-2.5 overflow-y-auto pb-4">
                    {columnTasks.map((task: Task) => {
                      const assignee = USERS.find(u => u.id === task.assigneeId);
                      return (
                        <div
                          key={task.id}
                          className={`rounded-xl border p-3.5 shadow-sm transition-all hover:shadow-md ${t.taskCard} cursor-default`}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <span className={`font-mono text-[10px] ${t.textSub}`}>{task.id}</span>
                            <Avatar user={assignee} />
                          </div>
                          <p className={`text-sm font-medium leading-snug mb-2.5 ${t.textH}`}>{task.title}</p>
                          <div className="flex items-center justify-between">
                            <StatusBadge status={task.status} />
                            {task.dueDate && (
                              <span className={`font-mono text-[10px] ${t.textSub}`}>{fmtDate(task.dueDate)}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* ── CAPACITY METRICS ───────────────────────────────────────────────── */}
      {activeTab === 'metrics' && (
        <>
          {/* Velocity hero */}
          <div className="mb-8">
            <h2 className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${t.textSub}`}>
              Sprint Velocity
            </h2>
            <div className={`${t.panel} border rounded-xl p-7 flex items-center gap-7`}>
              <div className={`font-mono text-6xl font-bold ${t.textH} tracking-tighter`}>
                {String(metrics.deployed).padStart(2, '0')}
              </div>
              <div>
                <div className={`text-lg font-bold ${t.textH}`}>Tasks Deployed</div>
                <div className={`text-sm ${t.textSub} mt-0.5`}>
                  Total operational output based on visible task scope.
                </div>
                {metrics.overdueCount > 0 && (
                  <div className="flex items-center gap-1.5 mt-2 text-red-400 text-xs font-semibold">
                    <AlertTriangle size={12} />
                    {metrics.overdueCount} overdue — attention required
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Team capacity cards */}
          <div>
            <h2 className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${t.textSub}`}>
              Team Capacity Load
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {deptUsers.map((member: User) => {
                const capacity = calculateUserCapacity(member.id);
                return (
                  <div
                    key={member.id}
                    className={`${t.panel} border rounded-xl p-6 ${t.panelHover} transition-colors`}
                  >
                    <div className="flex items-center gap-4 mb-5">
                      <div className={`w-11 h-11 rounded-full ${member.color ?? 'bg-zinc-700'} flex items-center justify-center text-white font-bold text-sm shadow-inner`}>
                        {member.initials}
                      </div>
                      <div>
                        <h3 className={`font-bold text-sm ${t.textH}`}>{member.name}</h3>
                        <p className={`text-[10px] uppercase tracking-wide ${t.textSub}`}>{member.role}</p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex justify-between text-xs font-bold">
                        <span className={t.textSub}>ACTIVE TASKS</span>
                        <span className={`font-mono ${t.textH}`}>
                          {capacity.activeTasks} / {capacity.maxCapacity}
                        </span>
                      </div>
                      <div className={`w-full h-2 ${dark ? 'bg-zinc-900' : 'bg-zinc-200'} rounded-full overflow-hidden`}>
                        <div
                          className={`h-full rounded-full transition-all duration-700 ease-out ${capacity.colorClass}`}
                          style={{ width: `${capacity.percentage}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px]">
                        <span className={`${t.textSub}`}>
                          {capacity.percentage >= 87.5 ? '🔴 At capacity' : capacity.percentage >= 50 ? '🟡 Moderate' : '🟢 Available'}
                        </span>
                        <span className={`font-mono ${t.textSub}`}>{Math.round(capacity.percentage)}%</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* ── Draft Task Modal ────────────────────────────────────────────────── */}
      {isDraftingTask && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-md p-6 rounded-2xl shadow-2xl border ${dark ? 'bg-[#121212] border-zinc-800' : 'bg-white border-zinc-200'}`}>
            <div className="flex justify-between items-center mb-5">
              <h2 className={`text-base font-bold ${t.textH}`}>Draft New Task</h2>
              <button
                onClick={() => setIsDraftingTask(false)}
                className={`${t.textSub} hover:${t.textH} transition-colors`}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="grid gap-4">
              {activeParentContext !== 'independent' && (
                <div>
                  <label className={`block text-xs font-medium mb-1.5 ${t.textSub}`}>Parent Mission</label>
                  <input
                    disabled
                    value={parentMissions.find(m => m.id === activeParentContext)?.title ?? activeParentContext}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${t.input} cursor-not-allowed opacity-60`}
                  />
                </div>
              )}

              <div>
                <label className={`block text-xs font-medium mb-1.5 ${t.textSub}`}>Task Title</label>
                <input
                  autoFocus
                  value={draftTitle}
                  onChange={e => setDraftTitle(e.target.value)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-colors ${t.input}`}
                  placeholder="What needs to be done?"
                />
              </div>

              <div>
                <label className={`block text-xs font-medium mb-1.5 ${t.textSub}`}>
                  Assignee ({activeDepartment})
                </label>
                <select
                  value={draftAssigneeId}
                  onChange={e => setDraftAssigneeId(e.target.value)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-colors ${t.input}`}
                >
                  <option value="" disabled>Select an assignee</option>
                  {deptUsers.map(u => (
                    <option key={u.id} value={u.id}>{u.name} — {u.role}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={`block text-xs font-medium mb-1.5 ${t.textSub}`}>Due Date</label>
                <input
                  type="date"
                  value={draftDueDate}
                  onChange={e => setDraftDueDate(e.target.value)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-colors cursor-pointer ${t.input}`}
                />
              </div>

              <div className="flex gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => setIsDraftingTask(false)}
                  className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${dark ? 'bg-zinc-800 text-white hover:bg-zinc-700' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!draftTitle.trim() || !draftAssigneeId}
                  className="flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Add Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
