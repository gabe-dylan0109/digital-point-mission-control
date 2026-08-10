'use client';

import { useState, useMemo, useEffect } from 'react';
import type { Task, User } from '../lib/types';
import { selectVisibleTasks, tierAsString, canEditTaskFields } from '../lib/data';
import { fetchAssignableProfiles, type AssignableProfileRow } from '../app/actions/task.actions';
import TaskPanel from './TaskPanel';

/** Mirrors app/page.tsx — public.profiles stores full_name only. */
function deriveInitials(name: string): string {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');
  return initials || '??';
}

interface TimelineCalendarProps {
  currentUser: User;
  tasks: Task[];
  setTasks: (fn: (prev: Task[]) => Task[]) => void;
  dark: boolean;
}

const STATUS_DOT: Record<string, string> = {
  backlog: 'bg-zinc-500',
  in_progress: 'bg-blue-500',
  review: 'bg-amber-400',
  deployed: 'bg-emerald-500',
};

export default function TimelineCalendar({ currentUser, tasks, setTasks, dark }: TimelineCalendarProps) {
  const [month, setMonth] = useState(new Date(2026, 6, 1)); // July 2026
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [restrictionWarning, setRestrictionWarning] = useState<string | null>(null);

  // Live roster, replacing the mock getUserById() lookup. assigneeId holds a
  // public.profiles UUID, which the old static array could never match — so
  // every calendar pill silently rendered without initials. Scoped by the
  // Server Action's own tier rules, so a Tier 3 caller only ever resolves
  // names they are already permitted to see.
  const [profiles, setProfiles] = useState<AssignableProfileRow[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetchAssignableProfiles(currentUser.department)
      .then(result => {
        if (cancelled || 'error' in result) return;
        setProfiles(result);
      })
      .catch(() => { /* pills simply render without initials */ });
    return () => { cancelled = true; };
  }, [currentUser.department]);

  /**
   * TOP-DOWN LOCKOUT — same rule as the Task drawer, from the same shared
   * helper, so the two surfaces cannot disagree about who may move a deadline.
   * AssignableProfileRow already carries `tier`, so no extra fetch.
   */
  const tierById = useMemo(
    () => new Map(profiles.map(p => [p.id, p.tier])),
    [profiles]
  );

  const initialsById = useMemo(() => {
    const map = new Map<string, { initials: string; name: string }>();
    for (const p of profiles) map.set(p.id, { initials: deriveInitials(p.full_name), name: p.full_name });
    return map;
  }, [profiles]);

  // Accountability Doctrine gate, checked at drop-time before any state
  // mutation: Tier 1 may reschedule any task. Tier 2 may reschedule their
  // team's tasks but never their own deadline (task.assigneeId === their
  // own id). Tier 3 may never reschedule. currentUser.tier is a string
  // like 'Tier 1 — Executive', not a numeric 1/2/3 — checked via substring,
  // the same convention isExecutive() and every other tier check in this
  // codebase already uses, never a literal `=== 1/2/3` comparison.
  //
  // OBS-01 — reschedule by drag. setTasks is this app's only source of
  // truth (no network round-trip to reconcile with), so writing the new
  // dueDate here directly IS the optimistic, zero-lag update — identical in
  // effect to editing the due date field in TaskPanel, just via a drop
  // instead of a date input. When unauthorized, simply never calling
  // setTasks IS the snapback: the dragged pill was never moved in state, so
  // it stays rendered under its original date — no separate animation
  // needed. This app has no global toast/notification context to route a
  // warning through (no toast library, no ToastProvider anywhere in the
  // codebase), so the warning is a small local, self-dismissing banner
  // scoped to this component, matching how every other in-app confirmation/
  // warning UI here is self-contained rather than routed through shared
  // infrastructure that doesn't exist.
  const handleDropOnDate = (fullDate: string) => {
    const task = tasks.find(tk => tk.id === draggedTaskId);
    if (task) {
      const isTier1 = tierAsString(currentUser.tier).includes('Tier 1');
      const isTier2 = tierAsString(currentUser.tier).includes('Tier 2');
      const authorized = isTier1 || (isTier2 && task.assigneeId !== currentUser.id);

      if (authorized) {
        setTasks(prev => prev.map(tk => tk.id === task.id ? { ...tk, dueDate: fullDate } : tk));
      } else {
        setRestrictionWarning('Clearance restricted: You cannot modify this deadline.');
        window.setTimeout(() => setRestrictionWarning(null), 3200);
      }
    }
    setDraggedTaskId(null);
    setDragOverDate(null);
  };

  const t = {
    bg: dark ? 'bg-bgApp text-zinc-300' : 'bg-zinc-50 text-zinc-600',
    grid: dark ? 'border-zinc-800' : 'border-zinc-200',
    cell: dark ? 'border-zinc-800/60' : 'border-zinc-200',
    text: dark ? 'text-white' : 'text-zinc-900',
    sub: dark ? 'text-zinc-500' : 'text-zinc-600',
    pill: dark ? 'bg-bgInput border-zinc-700' : 'bg-zinc-100 border-zinc-200',
    btn: dark ? 'border-zinc-700 text-zinc-400 hover:text-white' : 'border-zinc-300 text-zinc-500 hover:text-zinc-900',
  };

  const days = useMemo(() => {
    const year = month.getFullYear();
    const m = month.getMonth();
    const firstDay = new Date(year, m, 1).getDay();
    const daysInMonth = new Date(year, m + 1, 0).getDate();
    const prevDays = new Date(year, m, 0).getDate();
    const cells: { date: number; current: boolean; fullDate: string }[] = [];

    for (let i = firstDay - 1; i >= 0; i--) {
      const d = prevDays - i;
      const fd = new Date(year, m - 1, d);
      cells.push({ date: d, current: false, fullDate: fd.toISOString().split('T')[0] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const fd = new Date(year, m, d);
      cells.push({ date: d, current: true, fullDate: fd.toISOString().split('T')[0] });
    }
    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const fd = new Date(year, m + 1, d);
      cells.push({ date: d, current: false, fullDate: fd.toISOString().split('T')[0] });
    }
    return cells;
  }, [month]);

  const tasksByDate = useMemo(() => {
    const map: Record<string, Task[]> = {};
    // L3 silo: Tier 2 users only see their department's tasks.
    // Tier 1 Executives see everything. selectVisibleTasks() is the
    // single enforcing selector — we never map over the raw prop directly.
    let list = selectVisibleTasks(currentUser, tasks);
    if (tierAsString(currentUser.tier).includes('Tier 3')) {
      list = list.filter(tk => tk.assigneeId === currentUser.id && tk.parentTaskId !== null);
    }
    list.forEach(tk => {
      if (!tk.dueDate) return;
      if (!map[tk.dueDate]) map[tk.dueDate] = [];
      map[tk.dueDate].push(tk);
    });
    return map;
  }, [tasks, currentUser]);

  const monthLabel = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const prev = () => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1));
  const next = () => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1));

  return (
    <div className={`flex-1 overflow-y-auto p-8 ${t.bg}`}>
      <p className={`text-xs mb-1 ${t.sub}`}>Timeline / Calendar</p>
      <div className="flex items-center justify-between mb-6">
        <h1 className={`text-3xl font-bold tracking-tight ${t.text}`}>{monthLabel}</h1>
        <div className="flex gap-2">
          <button onClick={prev} className={`px-4 py-1.5 text-[10px] font-bold tracking-widest border rounded-lg transition-colors ${t.btn}`}>PREV</button>
          <button onClick={next} className={`px-4 py-1.5 text-[10px] font-bold tracking-widest border rounded-lg transition-colors ${t.btn}`}>NEXT</button>
        </div>
      </div>

      <div className={`border rounded-xl overflow-hidden ${t.grid}`}>
        <div className={`grid grid-cols-7 border-b ${t.grid}`}>
          {['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map(d => (
            <div key={d} className={`text-center text-[10px] font-bold tracking-widest py-3 ${t.sub}`}>{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((cell, i) => {
            const dayTasks = tasksByDate[cell.fullDate] || [];
            /**
             * DP-FIND-92 — cap the pills per cell.
             *
             * A busy day rendered every task, so the cell grew and dragged the
             * whole grid row with it — one 9-task day made every other cell in
             * that week tall and empty. Capping at 3 keeps every row a uniform
             * height; the remainder is surfaced as a count rather than hidden,
             * so the day never under-reports its load.
             */
            const MAX_VISIBLE = 3;
            const visibleTasks = dayTasks.slice(0, MAX_VISIBLE);
            const overflowCount = dayTasks.length - visibleTasks.length;
            return (
              <div
                key={i}
                onDragOver={e => { e.preventDefault(); setDragOverDate(cell.fullDate); }}
                onDragLeave={() => setDragOverDate(prev => (prev === cell.fullDate ? null : prev))}
                onDrop={e => { e.preventDefault(); handleDropOnDate(cell.fullDate); }}
                className={`min-h-[100px] p-2 border transition-colors ${t.cell} ${!cell.current ? 'opacity-40' : ''} ${
                  dragOverDate === cell.fullDate ? (dark ? 'bg-zinc-900/40' : 'bg-zinc-100/70') : ''
                }`}
              >
                <span className={`text-xs font-medium ${t.sub}`}>{cell.date}</span>
                <div className="mt-1 space-y-1">
                  {visibleTasks.map(tk => {
                    // Nullable assigneeId: an unassigned task simply has no
                    // avatar to resolve, rather than resolving to a wrong one.
                    const user = tk.assigneeId ? initialsById.get(tk.assigneeId) : undefined;
                    // Dragging a pill IS editing the due date, so it is gated
                    // by exactly the same rule as the due-date input.
                    const canDrag = canEditTaskFields(currentUser, tk, tierById);
                    const isDragging = draggedTaskId === tk.id;
                    return (
                      <button
                        key={tk.id}
                        // draggable={false} prevents the drag from STARTING —
                        // dragstart never fires, so there is no half-lifted
                        // pill to snap back and no chance of the drop handler
                        // running at all. onClick is a separate event and is
                        // untouched, so the pill still opens the task.
                        draggable={canDrag}
                        onDragStart={e => {
                          e.dataTransfer.effectAllowed = 'move';
                          setDraggedTaskId(tk.id);
                        }}
                        onDragEnd={() => {
                          setDraggedTaskId(null);
                          setDragOverDate(null);
                        }}
                        onClick={() => setSelectedTask(tk)}
                        className={`w-full flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] truncate transition-colors hover:border-zinc-500 ${t.pill} ${
                          isDragging ? 'opacity-50 border-dashed border-zinc-900' : ''
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[tk.status]}`} />
                        <span className={`truncate ${t.text}`}>{tk.id}</span>
                        <span className={`truncate ${t.sub}`}>{tk.title.slice(0, 4)}...</span>
                        {user && <span className={`ml-auto shrink-0 ${t.sub}`}>{user.initials}</span>}
                      </button>
                    );
                  })}

                  {/* DP-FIND-92 — the hidden remainder is COUNTED, never
                      silently dropped. Clicking opens the first hidden task
                      so the overflow is reachable, not merely acknowledged. */}
                  {overflowCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTask(dayTasks[MAX_VISIBLE])}
                      className={`w-full rounded-full border border-dashed px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        dark
                          ? 'border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-white'
                          : 'border-zinc-300 text-zinc-500 hover:border-zinc-500 hover:text-zinc-900'
                      }`}
                    >
                      +{overflowCount} more
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {selectedTask && (
        <TaskPanel
          task={selectedTask}
          currentUser={currentUser}
          dark={dark}
          onClose={() => setSelectedTask(null)}
          onUpdate={(updated) => {
            setTasks(prev => prev.map(tk => tk.id === updated.id ? updated : tk));
            setSelectedTask(updated);
          }}
        />
      )}

      {/* Clearance-restriction warning — self-dismissing local banner, no
          global toast context exists anywhere in this app to route through. */}
      {restrictionWarning && (
        <div className="fixed bottom-6 right-6 z-50 pointer-events-none">
          <div className={`rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl ${dark ? 'bg-bgPanel border-red-900 text-red-400' : 'bg-white border-red-300 text-red-600'}`}>
            {restrictionWarning}
          </div>
        </div>
      )}
    </div>
  );
}
