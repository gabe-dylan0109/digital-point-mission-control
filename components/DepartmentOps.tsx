/* eslint-disable @typescript-eslint/no-unused-vars */
import React, { useState, useMemo } from 'react';
import type { Task, User } from '../app/page';
import { CircleDashed, Timer, Eye, CheckCircle2, X } from 'lucide-react';

// Replicate the styling used in the MissionBoard exactly
const STATUSES = [
  { key: 'backlog',     label: 'Backlog',     icon: CircleDashed },
  { key: 'in_progress', label: 'In Progress', icon: Timer },
  { key: 'review',      label: 'Review',      icon: Eye },
  { key: 'deployed',    label: 'Deployed',    icon: CheckCircle2 },
];

function Avatar({ user }: { user: User }) {
  if (!user) {
    return <div className="h-6 w-6 text-[10px] shrink-0 rounded-full bg-zinc-800" />;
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
  const map: Record<string, { label: string, color: string }> = {
    backlog: { label: 'Backlog', color: 'text-zinc-400 bg-zinc-800/50' },
    in_progress: { label: 'In Progress', color: 'text-amber-500 bg-amber-500/10' },
    review: { label: 'Review', color: 'text-indigo-400 bg-indigo-500/10' },
    deployed: { label: 'Deployed', color: 'text-emerald-500 bg-emerald-500/10' },
  };
  const m = map[status] || map.backlog;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${m.color}`}>
      {m.label}
    </span>
  );
}

const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

export default function DepartmentOps({ currentUser, allUsers, allTasks, onAddSubTask, onTaskClick }: { currentUser: User, allUsers: Record<string, User>, allTasks: Task[], onAddSubTask: (t: Task) => void, onTaskClick: (t: Task) => void }) {
  const isExecutive = currentUser.tier === 1 || currentUser.tier === 'Tier 1 — Executive';
  
  // RBAC State
  const [activeDepartment, setActiveDepartment] = useState(currentUser.department);
  const [activeTab, setActiveTab] = useState('board');
  const [activeParentContext, setActiveParentContext] = useState('independent'); // defaults to independent tasks

  // Sub-task Drafting State
  const [isDraftingSubtask, setIsDraftingSubtask] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftAssigneeId, setDraftAssigneeId] = useState('');
  const [draftDueDate, setDraftDueDate] = useState('');

  // Derive departments
  const departments = useMemo(() => {
    return Array.from(new Set(allUsers.map((u: User) => u.department)));
  }, [allUsers]);

  // Filter Data
  const deptUsers = useMemo(() => {
    return allUsers.filter((u: User) => u.department === activeDepartment);
  }, [allUsers, activeDepartment]);

  // Tasks belonging to this department
  const deptTasks = useMemo(() => {
    return allTasks.filter((t: Task) => t.department === activeDepartment);
  }, [allTasks, activeDepartment]);

  // Parent Epics assigned to this department
  const parentMissions = useMemo(() => {
    return deptTasks.filter((t: Task) => !t.parentTaskId);
  }, [deptTasks]);

  // Sub-tasks for this department (for capacity calculations)
  const allDeptSubTasks = useMemo(() => {
    return deptTasks.filter((t: Task) => t.parentTaskId);
  }, [deptTasks]);

  // Kanban Board filtered tasks (based on active context)
  const boardTasks = useMemo(() => {
    return deptTasks.filter((t: Task) => 
      activeParentContext === 'independent' ? !t.parentTaskId : t.parentTaskId === activeParentContext
    );
  }, [deptTasks, activeParentContext]);

  // Velocity Metric (Sub-Tasks in 'Deployed' status)
  const deployedCount = useMemo(() => {
    return allDeptSubTasks.filter((t: Task) => t.status === 'deployed').length;
  }, [allDeptSubTasks]);

  // Capacity Calculator Function (ONLY counts sub-tasks now!)
  const calculateUserCapacity = (userName: string) => {
    // Resolve user ID
    const userObj = allUsers.find((u: User) => u.name === userName || u.id === userName);
    const userId = userObj ? userObj.id : userName;

    const activeSubTasks = allDeptSubTasks.filter((t: Task) => t.assigneeId === userId && t.status !== 'deployed').length;
    const maxCapacity = 8;
    const percentage = Math.min((activeSubTasks / maxCapacity) * 100, 100);
    
    let colorClass = 'bg-cyan-500';
    if (activeSubTasks >= 4 && activeSubTasks <= 6) colorClass = 'bg-amber-500';
    if (activeSubTasks >= 7) colorClass = 'bg-red-500';
    
    return { activeTasks: activeSubTasks, percentage, colorClass, maxCapacity };
  };

  const handleCreateSubTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() || !draftAssigneeId) return;

    const prefixes: Record<string, string> = {
      software: 'SW',
      design: 'DS',
      data: 'DT',
      comms: 'PR',
      executive: 'EX'
    };
    const prefix = prefixes[activeDepartment] || 'DP';

    const newTask = {
      id: `${prefix}-${Math.floor(100 + Math.random() * 900)}`, // Generate prefix-based ID
      parentTaskId: activeParentContext === 'independent' ? null : activeParentContext,
      department: activeDepartment,
      title: draftTitle,
      assigneeId: draftAssigneeId,
      dueDate: draftDueDate,
      status: 'backlog',
      priority: 'Medium',
      audit: [{ ts: new Date().toISOString(), actorId: currentUser.id, event: 'Task created' }]
    };

    if (onAddSubTask) {
      onAddSubTask(newTask);
    }

    setIsDraftingSubtask(false);
    setDraftTitle('');
    setDraftAssigneeId('');
    setDraftDueDate('');
  };

  return (
    <div className="flex-1 h-screen bg-[#0a0a0a] overflow-y-auto p-10 text-zinc-300 font-sans">
      
      {/* HEADER & RBAC SWITCHER */}
      <div className="flex items-center justify-between mb-8 border-b border-zinc-800 pb-6">
        <div>
          <h1 className="text-3xl font-bold text-white tracking-tight">Department Ops</h1>
          <p className="text-sm text-zinc-500 mt-1 uppercase tracking-widest">{activeDepartment} VISUALIZATION</p>
        </div>
        
        {isExecutive && (
          <select 
            value={activeDepartment}
            onChange={(e) => setActiveDepartment(e.target.value)}
            className="bg-[#121212] border border-zinc-700 text-white text-sm rounded-lg px-4 py-2 outline-none focus:border-zinc-500 transition-colors cursor-pointer"
          >
            {departments.map((dept: unknown) => (
              <option key={dept} value={dept}>{dept}</option>
            ))}
          </select>
        )}
      </div>

      {/* VIEW TOGGLE & NEW TASK BUTTON */}
      <div className="flex justify-between items-center mb-8">
        <div className="flex gap-2 bg-[#121212] w-fit p-1 rounded-lg border border-zinc-800">
          <button 
            onClick={() => setActiveTab('board')}
            className={`px-4 py-1.5 text-xs font-bold rounded-md transition-all ${activeTab === 'board' ? 'bg-zinc-800 text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-300'}`}
          >
            Sub-Task Board
          </button>
          <button 
            onClick={() => setActiveTab('metrics')}
            className={`px-4 py-1.5 text-xs font-bold rounded-md transition-all ${activeTab === 'metrics' ? 'bg-zinc-800 text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-300'}`}
          >
            Capacity Metrics
          </button>
        </div>

        {activeTab === 'board' && (
          <button 
            onClick={() => setIsDraftingSubtask(true)}
            className="text-zinc-400 hover:text-white text-sm font-medium transition-colors flex items-center gap-1"
          >
            + New Task
          </button>
        )}
      </div>

      {/* ── KANBAN BOARD TAB ── */}
      {activeTab === 'board' && (
        <div className="flex gap-6 items-start h-[calc(100vh-250px)] pb-4">
          
          {/* Active Parent Missions Side Panel */}
          <div className="w-[300px] flex-shrink-0 bg-[#121212] border border-zinc-800 rounded-xl p-4 h-full overflow-y-auto">
            <h2 className="text-xs font-bold text-zinc-400 uppercase tracking-widest mb-4 flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-indigo-500"></div>
              Operations Context
            </h2>
            <div className="space-y-3">
              {/* Independent Operations Card */}
              <div 
                onClick={() => setActiveParentContext('independent')}
                className={`bg-[#1a1a1a] border rounded-lg p-3 cursor-pointer transition-colors hover:border-zinc-500 ${activeParentContext === 'independent' ? 'border-white bg-zinc-800/50' : 'border-zinc-700/50'}`}
              >
                <div className="text-sm font-semibold text-white mb-1 leading-snug">Independent Operations</div>
                <div className="text-xs text-zinc-500">Isolated department tasks</div>
              </div>

              {parentMissions.map((epic: unknown) => (
                <div 
                  key={epic.id} 
                  onClick={() => setActiveParentContext(epic.id)}
                  className={`bg-[#1a1a1a] border rounded-lg p-3 cursor-pointer transition-colors hover:border-zinc-500 ${activeParentContext === epic.id ? 'border-white bg-zinc-800/50' : 'border-zinc-700/50'}`}
                >
                  <div className="text-xs font-bold text-zinc-500 mb-1">{epic.id}</div>
                  <div className="text-sm font-semibold text-white leading-snug">{epic.title}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Kanban Columns */}
          <div className="flex-1 flex gap-4 h-full overflow-x-auto">
            {STATUSES.map(col => {
              const columnTasks = boardTasks.filter((t: Task) => t.status === col.key);
              return (
                <section key={col.key} className="flex-1 min-w-[280px] flex flex-col">
                  <header className="flex items-center justify-between mb-3 px-1">
                    <div className="flex items-center gap-2">
                      <col.icon size={14} className="text-zinc-500" />
                      <h3 className="text-sm font-semibold text-zinc-300">{col.label}</h3>
                      <span className="font-mono text-[11px] text-zinc-500">{columnTasks.length}</span>
                    </div>
                  </header>
                  <div className="grid gap-2.5 overflow-y-auto pb-4">
                    {columnTasks.map((task: unknown) => {
                      const assignee = allUsers.find((u: User) => u.id === task.assigneeId);
                      return (
                        <div 
                          key={task.id} 
                          onClick={() => {
                            if (onTaskClick) onTaskClick(task);
                          }}
                          className="w-full text-left rounded-xl border p-3.5 shadow-sm transition-all hover:shadow-md bg-[#121212] border-zinc-800 text-zinc-100 cursor-pointer hover:border-zinc-600"
                        >
                          <div className="flex items-center justify-between mb-2">
                            <span className="font-mono text-[11px] text-zinc-500">{task.id}</span>
                            <Avatar user={assignee} />
                          </div>
                          <p className="text-sm font-medium leading-snug mb-2">{task.title}</p>
                          <div className="flex items-center justify-between">
                            <StatusBadge status={task.status} />
                            {task.dueDate && <span className="text-[11px] font-medium text-zinc-500">{fmtDate(task.dueDate)}</span>}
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

      {/* ── CAPACITY METRICS TAB ── */}
      {activeTab === 'metrics' && (
        <>
          {/* SECTION 1: VELOCITY METRICS */}
          <div className="mb-12">
            <h2 className="text-xs font-bold text-zinc-500 uppercase tracking-widest mb-4">Current Sub-Task Velocity</h2>
            <div className="bg-[#121212] border border-zinc-800 rounded-xl p-8 flex items-center gap-8">
              <div className="text-6xl font-mono font-bold text-white tracking-tighter">
                {deployedCount.toString().padStart(2, '0')}
              </div>
              <div>
                <div className="text-lg font-bold text-white">Sub-Tasks Deployed</div>
                <div className="text-sm text-zinc-500">Total operational output this sprint based on active delegation.</div>
              </div>
            </div>
          </div>

          {/* SECTION 2: TEAM CAPACITY */}
          <div>
            <h2 className="text-xs font-bold text-zinc-500 uppercase tracking-widest mb-4">Team Capacity Load (Sub-Tasks Only)</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {deptUsers.map((member: User) => {
                const capacity = calculateUserCapacity(member.id); // pass ID to be safer
                
                return (
                  <div key={member.id} className="bg-[#121212] border border-zinc-800 rounded-xl p-6 hover:border-zinc-700 transition-colors">
                    <div className="flex items-center gap-4 mb-6">
                      <div className={`w-12 h-12 rounded-full ${member.color || 'bg-zinc-700'} flex items-center justify-center text-white font-bold text-sm shadow-inner`}>
                        {member.initials}
                      </div>
                      <div>
                        <h3 className="font-bold text-white text-sm">{member.name}</h3>
                        <p className="text-[11px] text-zinc-500 uppercase tracking-wide">{member.role}</p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="text-zinc-400">ACTIVE SUB-TASKS</span>
                        <span className="text-white">{capacity.activeTasks} / {capacity.maxCapacity}</span>
                      </div>
                      <div className="w-full h-2 bg-zinc-900 rounded-full overflow-hidden">
                        <div 
                          className={`h-full rounded-full transition-all duration-700 ease-out ${capacity.colorClass}`}
                          style={{ width: `${capacity.percentage}%` }}
                        ></div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* DRAFT SUB-TASK MODAL */}
      {isDraftingSubtask && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md p-6 rounded-2xl shadow-2xl border bg-[#121212] border-zinc-800">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold text-white">Draft New Task</h2>
              <button onClick={() => setIsDraftingSubtask(false)} className="text-zinc-500 hover:text-white">
                <X size={16} />
              </button>
            </div>
            
            <form onSubmit={handleCreateSubTask} className="grid gap-4">
              
              {/* Only show parent mission context if not independent */}
              {activeParentContext !== 'independent' && (
                <div>
                  <label className="block text-xs font-medium mb-1.5 text-zinc-400">Parent Mission</label>
                  <input 
                    disabled 
                    value={parentMissions.find((m: Task) => m.id === activeParentContext)?.title || activeParentContext || ''} 
                    className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none bg-[#1a1a1a] border-zinc-800 text-zinc-500 cursor-not-allowed" 
                  />
                </div>
              )}
              
              <div>
                <label className="block text-xs font-medium mb-1.5 text-zinc-400">Task Title</label>
                <input 
                  autoFocus 
                  value={draftTitle} 
                  onChange={(e) => setDraftTitle(e.target.value)} 
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none bg-[#1a1a1a] border-zinc-800 text-white focus:border-zinc-500 transition-colors" 
                  placeholder="What needs to be done?" 
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5 text-zinc-400">Assignee ({activeDepartment} Dept)</label>
                <select 
                  value={draftAssigneeId} 
                  onChange={(e) => setDraftAssigneeId(e.target.value)}
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none bg-[#1a1a1a] border-zinc-800 text-white focus:border-zinc-500 transition-colors"
                >
                  <option value="" disabled>Select an assignee</option>
                  {deptUsers.map((u: User) => (
                    <option key={u.id} value={u.id}>{u.name} — {u.role}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5 text-zinc-400">Due Date</label>
                <input 
                  type="date" 
                  value={draftDueDate} 
                  onChange={(e) => setDraftDueDate(e.target.value)} 
                  className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none bg-[#1a1a1a] border-zinc-800 text-white focus:border-zinc-500 transition-colors cursor-pointer" 
                />
              </div>

              <div className="flex gap-3 mt-4">
                <button type="button" onClick={() => setIsDraftingSubtask(false)} className="flex-1 rounded-xl px-4 py-2 text-sm font-semibold transition-colors bg-zinc-800 text-white hover:bg-zinc-700">Cancel</button>
                <button type="submit" disabled={!draftTitle.trim() || !draftAssigneeId} className="flex-1 rounded-xl px-4 py-2 text-sm font-semibold transition-colors bg-white text-black hover:bg-zinc-200 disabled:opacity-50 disabled:cursor-not-allowed">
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
