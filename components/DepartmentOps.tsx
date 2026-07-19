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
  AlertTriangle, TrendingUp, Layers, CalendarClock, Trash2,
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
    review:      { label: 'REVIEW',      color: 'text-indigo-400 bg-indigo-500/10' },
    deployed:    { label: 'COMPLETED',    color: 'text-emerald-500 bg-emerald-500/10' },
  };
  const m = map[status] ?? map.backlog;
  return (
    <select
      value={status}
      onChange={e => onChange(e.target.value)}
      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border border-transparent outline-none cursor-pointer focus:ring-0 select-none ${m.color} ${dark ? 'bg-zinc-900/60' : 'bg-zinc-100/60'}`}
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
      <option value="review" className={dark ? 'bg-zinc-950 text-indigo-400 font-semibold' : 'bg-white text-indigo-600 font-semibold'}>REVIEW</option>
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
  onAddTask: (t: Task) => void;
  onUpdateTask?: (t: Task) => void;
  onDeleteTask?: (id: string) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DepartmentOps({ currentUser, tasks, dark, onAddTask, onUpdateTask, onDeleteTask }: DepartmentOpsProps) {
  const exec = isExecutive(currentUser);

  // For Tier 1 executives: allow switching the viewed department
  const [activeDepartment, setActiveDepartment] = useState(currentUser.department);
  const [selectedTaskId, setSelectedTaskId]     = useState<string | null>(null);

  // Sub-task inline draft
  const [subTaskTitle, setSubTaskTitle]           = useState('');
  const [subTaskAssigneeId, setSubTaskAssigneeId] = useState('');
  const [subTaskDueDate, setSubTaskDueDate]       = useState('');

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


  // ── Derived metrics (Sprint 9 pure function) ──────────────────────────────
  const metrics = useMemo(() => deriveDepartmentMetrics(deptTasks), [deptTasks]);

  // ── Selected parent task ──────────────────────────────────────────────────
  const selectedTask = useMemo(
    () => parentMissions.find(t => t.id === selectedTaskId) ?? null,
    [parentMissions, selectedTaskId]
  );

  // Sub-tasks of the selected parent
  const subTasks = useMemo(
    () => selectedTask ? deptTasks.filter(t => t.parentTaskId === selectedTask.id) : [],
    [deptTasks, selectedTask]
  );

  // ── Sub-task inline submit ────────────────────────────────────────────────
  const handleAddSubTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subTaskTitle.trim() || !subTaskAssigneeId || !selectedTask) return;

    const prefixes: Record<string, string> = {
      'Software': 'SW', 'Design': 'DS', 'Data': 'DT',
      'Comms & PR': 'PR', 'Executive Ops': 'EX',
    };
    const prefix = prefixes[activeDepartment] ?? 'DP';

    const newTask: Task = {
      id: `${prefix}-${Math.floor(100 + Math.random() * 900)}`,
      parentTaskId: selectedTask.id,
      projectId: selectedTask.projectId,           // inherit parent's project context
      department: activeDepartment,
      title: subTaskTitle,
      assigneeId: subTaskAssigneeId,
      status: 'backlog',
    };

    onAddTask(newTask);
    setSubTaskTitle('');
    setSubTaskAssigneeId('');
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

  // Keep track of which parent tasks are expanded
  const [expandedParentIds, setExpandedParentIds] = useState<Record<string, boolean>>({});

  const toggleParentExpand = (parentId: string) => {
    setExpandedParentIds(prev => ({
      ...prev,
      [parentId]: !prev[parentId],
    }));
  };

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
              setSelectedTaskId(null);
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
          { label: 'Backlog',     value: metrics.backlog,  icon: CircleDashed, accent: 'text-zinc-400' },
          { label: 'In Progress', value: metrics.active,   icon: Timer,        accent: 'text-amber-400' },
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
          <span className={`font-mono text-[10px] ${t.textSub}`}>{parentMissions.length} Objectives</span>
        </div>

        <div className="divide-y divide-zinc-800/50 overflow-y-auto" style={{ maxHeight: 'calc(100vh - 360px)' }}>
          {parentMissions.length === 0 ? (
            <div className={`text-xs text-center py-10 ${t.textSub}`}>
              No parent objectives defined for this department.
            </div>
          ) : (
            parentMissions.map(parent => {
              const isExpanded = !!expandedParentIds[parent.id];
              const children = deptTasks.filter(t => t.parentTaskId === parent.id);
              const statusDotMap: Record<string, string> = {
                backlog: 'bg-zinc-500', in_progress: 'bg-amber-400',
                review: 'bg-indigo-400', deployed: 'bg-emerald-500',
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
                            const assignee = USERS.find(u => u.id === child.assigneeId);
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
                                      className={`text-[10px] rounded-lg border px-2 py-0.5 outline-none cursor-pointer shrink-0 ${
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
                                          onUpdateTask?.({ ...child, status: newStatus as any });
                                        }}
                                      />
                                  }
                                  {!exec && currentUser.tier.includes('Tier 2') && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (window.confirm("Are you sure you want to delete this sub-task?")) {
                                          onDeleteTask?.(child.id);
                                        }
                                      }}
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
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!subTaskTitle.trim() || !subTaskAssigneeId) return;

                            const prefixes: Record<string, string> = {
                              'Software': 'SW', 'Design': 'DS', 'Data': 'DT',
                              'Comms & PR': 'PR', 'Executive Ops': 'EX',
                            };
                            const prefix = prefixes[activeDepartment] ?? 'DP';
                            const parentNum = parent.id.split('-')[1] || parent.id;

                            const newTask: Task = {
                              id: `${prefix}-${parentNum}.${children.length + 1}`,
                              parentTaskId: parent.id,
                              department: activeDepartment,
                              title: subTaskTitle,
                              assigneeId: subTaskAssigneeId,
                              status: 'backlog',
                              projectId: parent.projectId,
                              dueDate: subTaskDueDate || undefined,
                            };

                            onAddTask(newTask);
                            setSubTaskTitle('');
                            setSubTaskAssigneeId('');
                            setSubTaskDueDate('');
                          }}
                          className={`flex items-center gap-2 p-2 rounded-xl border mt-2 ${
                            dark ? 'bg-[#121212] border-zinc-800' : 'bg-white border-zinc-200'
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
                            className={`text-[10px] rounded-lg border px-2 py-1 outline-none cursor-pointer shrink-0 ${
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
                            className={`text-[10px] rounded-lg border px-2 py-1 outline-none cursor-pointer shrink-0 ${
                              dark
                                ? 'bg-zinc-900 border-zinc-700 text-zinc-300 focus:border-zinc-500'
                                : 'bg-zinc-50 border-zinc-200 text-zinc-700 focus:border-zinc-400'
                            }`}
                          >
                            <option value="" disabled className="bg-zinc-900 text-white">Select Tier 3 Assignee…</option>
                            {USERS.filter(u =>
                              u.department === activeDepartment &&
                              u.tier.includes('Tier 3') &&
                              u.id !== currentUser.id
                            ).map(u => (
                              <option key={u.id} value={u.id} className="bg-zinc-900 text-white">
                                {u.name} ({u.role})
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            disabled={selectedTaskId !== parent.id || !subTaskTitle.trim() || !subTaskAssigneeId}
                            className="text-[10px] font-bold px-3 py-1 rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                          >
                            Add
                          </button>
                        </form>
                      )}

                    </div>
                  )}

                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
