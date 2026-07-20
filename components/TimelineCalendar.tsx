'use client';

import { useState, useMemo } from 'react';
import type { Task, User } from '../lib/types';
import { getUserById, selectVisibleTasks } from '../lib/data';
import TaskPanel from './TaskPanel';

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

  // OBS-01 — reschedule by drag. setTasks is this app's only source of
  // truth (no network round-trip to reconcile with), so writing the new
  // dueDate here directly IS the optimistic, zero-lag update — identical in
  // effect to editing the due date field in TaskPanel, just via a drop
  // instead of a date input.
  const handleDropOnDate = (fullDate: string) => {
    if (draggedTaskId) {
      setTasks(prev => prev.map(tk => tk.id === draggedTaskId ? { ...tk, dueDate: fullDate } : tk));
    }
    setDraggedTaskId(null);
    setDragOverDate(null);
  };

  const t = {
    bg: dark ? 'bg-bgApp text-zinc-300' : 'bg-zinc-50 text-zinc-600',
    grid: dark ? 'border-zinc-800' : 'border-zinc-200',
    cell: dark ? 'border-zinc-800/60' : 'border-zinc-200',
    text: dark ? 'text-white' : 'text-zinc-900',
    sub: dark ? 'text-zinc-500' : 'text-zinc-400',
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
    if (currentUser.tier.includes('Tier 3')) {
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
                  {dayTasks.map(tk => {
                    const user = getUserById(tk.assigneeId);
                    const isDragging = draggedTaskId === tk.id;
                    return (
                      <button
                        key={tk.id}
                        draggable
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
    </div>
  );
}
