'use client';

import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Task, User } from '../lib/types';
import { selectVisibleTasks, tierAsString, canEditTaskFields, toCalendarDay, localCalendarDay } from '../lib/data';
import { fetchAssignableProfiles, updateTaskDetails, type AssignableProfileRow } from '../app/actions/task.actions';
import { useOptimisticAction } from '../hooks/useOptimisticAction';
import TaskPanel from './TaskPanel';
import { CalendarDays, Loader2 } from 'lucide-react';

/**
 * Pills shown per day cell before the remainder collapses into "+N more".
 *
 * Module scope, not inside the render loop: the cell slices with it and the
 * overflow popover slices past it. Two local copies would silently disagree
 * the moment one changed — the popover would list a task the cell was already
 * showing, or skip one entirely.
 */
const OVERFLOW_AFTER = 3;

/**
 * SSR placeholder month. Never displayed — the mount effect replaces it before
 * paint — but it must be a fixed value, because anything derived from the
 * current time would differ between server and client and reintroduce the very
 * mismatch it is here to prevent.
 */
const EPOCH_MONTH = new Date(2000, 0, 1);

/** Mirrors app/page.tsx — public.profiles stores full_name only. */
function deriveInitials(name: string | null | undefined): string {
  const initials = (name ?? '').trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');
  return initials || '??';
}

/** RLS / failed fetches return null — never iterate that. */
function asList<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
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
  /**
   * Current month — HYDRATION-SAFE, and the two-step is the reason.
   *
   * `useState(new Date())` looks correct and is a hydration bug: the server
   * renders with ITS clock and timezone, the client re-renders with the user's,
   * and React throws a mismatch whenever the two disagree about the date. They
   * disagree routinely — the server runs UTC, and any user west of it is on the
   * previous day for part of every day. Near a month boundary that is a
   * different month entirely, so the whole grid differs.
   *
   * EPOCH_MONTH is a deterministic constant both sides agree on for the first
   * paint; the effect below replaces it with the real current month on the
   * client only. The swap happens before paint (useEffect flushes ahead of the
   * browser drawing), so no stale month is ever visible.
   */
  const [month, setMonth] = useState(EPOCH_MONTH);

  useEffect(() => {
    const now = new Date();
    // Day 1 so month arithmetic elsewhere never rolls over from a 31st.
    setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    // Empty deps: the calendar must open on the current month, then follow the
    // operator's navigation. Re-running would yank them back every render.
  }, []);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);

  /**
   * Overflow popover. Two pieces of state, not one:
   *   expandedDay — WHICH day's remainder is open (the cell's fullDate)
   *   anchorRect  — WHERE to draw it, measured from the trigger button
   *
   * The rect is captured at click time rather than read during render because
   * the popover is portalled out of the grid (see below) and therefore has no
   * positioned ancestor to lay out against.
   */
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);

  /**
   * When the popover opened. Guards the scroll listener below.
   *
   * ⚠ THIS IS THE OTHER HALF OF THE "CLOSES INSTANTLY" BUG, and the half
   * stopPropagation does not reach.
   *
   * Clicking a button focuses it, and the browser scrolls a partially-visible
   * focused element into view. That emits a scroll event on the calendar's
   * scroll container — which the dismissal listener registers with
   * capture:true precisely so it hears inner-container scrolls. So opening the
   * popover on any cell near the viewport edge scrolled the page, which closed
   * the popover, in the same gesture that opened it. The trigger looked inert.
   */
  const openedAt = useRef(0);

  const closeOverflow = useCallback(() => {
    setExpandedDay(null);
    setAnchorRect(null);
  }, []);

  /**
   * Dismissal. Escape and scroll, plus the backdrop rendered with the popover.
   *
   * Scroll closes rather than repositions: the popover is `fixed` at
   * coordinates captured on click, so it would otherwise detach and float over
   * an unrelated part of the calendar as the page moves. Closing is honest;
   * tracking would mean a resize/scroll listener recomputing every frame for a
   * transient menu.
   */
  useEffect(() => {
    if (!expandedDay) return;

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeOverflow(); };

    // Ignores the focus-scroll the opening click itself causes (see openedAt).
    // 250ms is comfortably longer than a smooth scroll-into-view and far
    // shorter than any deliberate scroll a reader would perform next.
    const onScroll = () => {
      if (Date.now() - openedAt.current < 250) return;
      closeOverflow();
    };

    window.addEventListener('keydown', onKey);
    // capture:true — the scroll happens on an inner container, and scroll
    // events do not bubble, so a listener on window would never fire.
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', closeOverflow);

    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', closeOverflow);
    };
  }, [expandedDay, closeOverflow]);
  const [restrictionWarning, setRestrictionWarning] = useState<string | null>(null);
  /** Optimistic/rollback/refresh cycle for drag-to-reschedule. */
  const dueDateAction = useOptimisticAction();

  // Live roster, replacing the mock getUserById() lookup. assigneeId holds a
  // public.profiles UUID, which the old static array could never match — so
  // every calendar pill silently rendered without initials. Scoped by the
  // Server Action's own tier rules, so a Tier 3 caller only ever resolves
  // names they are already permitted to see.
  const [profiles, setProfiles] = useState<AssignableProfileRow[]>([]);
  /**
   * Genuinely pending, not decorative. `tasks` arrive as props (already
   * resolved server-side), so this roster fetch is the ONLY asynchronous load
   * the calendar performs — and it is what supplies assignee initials on every
   * pill. Gating the grid on it means the operator never sees a half-rendered
   * month whose avatars pop in a beat later.
   */
  const [isLoadingProfiles, setIsLoadingProfiles] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setIsLoadingProfiles(true);
    fetchAssignableProfiles(currentUser?.department ?? '')
      .then(result => {
        if (cancelled) return;
        // Supabase `data` is `T[] | null`. `'error' in null` throws and a
        // null roster would crash profiles.map on the next render.
        if (!result || !Array.isArray(result)) {
          setProfiles([]);
          return;
        }
        setProfiles(result);
      })
      .catch(() => {
        if (!cancelled) setProfiles([]);
      })
      .finally(() => { if (!cancelled) setIsLoadingProfiles(false); });
    return () => { cancelled = true; };
  }, [currentUser?.department]);

  const roster = asList(profiles);

  /**
   * TOP-DOWN LOCKOUT — same rule as the Task drawer, from the same shared
   * helper, so the two surfaces cannot disagree about who may move a deadline.
   * AssignableProfileRow already carries `tier`, so no extra fetch.
   */
  const tierById = useMemo(
    () => new Map(roster.map(p => [p.id, p.tier])),
    [roster]
  );

  const initialsById = useMemo(() => {
    const map = new Map<string, { initials: string; name: string }>();
    for (const p of roster) {
      map.set(p.id, { initials: deriveInitials(p.full_name), name: p.full_name ?? '' });
    }
    return map;
  }, [roster]);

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
    const task = asList(tasks).find(tk => tk.id === draggedTaskId);
    setDraggedTaskId(null);
    setDragOverDate(null);
    if (!task) return;

    // ── UNIFIED RBAC ────────────────────────────────────────────────────
    //
    // canEditTaskFields is the SAME call the drag affordance uses at the pill
    // (`canDrag`), which is the entire point. This gate was previously a
    // hand-rolled `isTier1 || (isTier2 && task.assigneeId !== currentUser.id)`
    // — a second, independent answer to "may this person move this deadline",
    // and it disagreed with the affordance. A Tier 2 operator dragging their
    // own task got a draggable pill and then a refusal on release: the UI said
    // yes, the handler said no.
    //
    // Dragging a pill IS editing the due date, so it must be gated by exactly
    // the rule that gates the due-date input. One rule, one answer.
    if (!canEditTaskFields(currentUser, task, tierById)) {
      setRestrictionWarning('Clearance restricted: You cannot modify this deadline.');
      window.setTimeout(() => setRestrictionWarning(null), 3200);
      return;
    }

    // No-op drop onto the day it already sits on. Returning early avoids a
    // pointless write and a spurious router.refresh().
    const previousDueDate = task.dueDate;
    if (previousDueDate === fullDate) return;

    // ── P1 GHOST WRITE FIX ──────────────────────────────────────────────
    //
    // This handler previously called setTasks() and NOTHING else. No Server
    // Action, no network call — the pill moved, local state updated, and the
    // database never heard about it, so the deadline reverted on refresh.
    //
    // Routed through useOptimisticAction so it gets the same guarantees the
    // board and Vault drags now have: optimistic move, real write, automatic
    // rollback on refusal, and a router.refresh() inside a transition.
    void dueDateAction.execute({
      optimisticUpdate: () =>
        setTasks(prev => asList(prev).map(tk => (tk.id === task.id ? { ...tk, dueDate: fullDate } : tk))),
      // Reverts THIS task's dueDate rather than restoring a snapshot of the
      // whole array. A snapshot taken before the write would also undo any
      // unrelated task that changed while the request was in flight —
      // rolling back one field is the narrower and more honest undo.
      rollbackUpdate: () =>
        setTasks(prev => asList(prev).map(tk => (tk.id === task.id ? { ...tk, dueDate: previousDueDate } : tk))),
      // task.id is the DISPLAY key ('DP-041'), which is exactly what
      // updateTaskDetails expects — it resolves the uuid server-side. Passing
      // task.rowId here would silently match no row (DP-FIND-81).
      action: () => updateTaskDetails(task.id, { dueDate: fullDate }),
    });
  };

  const t = {
    bg: dark ? 'bg-bgApp text-zinc-300' : 'bg-zinc-50 text-zinc-600',
    grid: dark ? 'border-zinc-800' : 'border-zinc-200',
    cell: dark ? 'border-zinc-800/60' : 'border-zinc-200',
    text: dark ? 'text-white' : 'text-zinc-900',
    sub: dark ? 'text-zinc-500' : 'text-zinc-600',
    pill: dark ? 'bg-bgInput border-zinc-700' : 'bg-zinc-100 border-zinc-200',
    btn: dark ? 'border-zinc-700 text-zinc-400 hover:text-slate-900 dark:hover:text-white' : 'border-zinc-300 text-zinc-500 hover:text-zinc-900',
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
      cells.push({ date: d, current: false, fullDate: localCalendarDay(fd) });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const fd = new Date(year, m, d);
      cells.push({ date: d, current: true, fullDate: localCalendarDay(fd) });
    }
    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const fd = new Date(year, m + 1, d);
      cells.push({ date: d, current: false, fullDate: localCalendarDay(fd) });
    }
    return cells;
  }, [month]);

  const tasksByDate = useMemo(() => {
    const map: Record<string, Task[]> = {};
    const taskList = asList(tasks);
    if (!currentUser) return map;
    // L3 silo: Tier 2 users only see their department's tasks.
    // Tier 1 Executives see everything. selectVisibleTasks() is the
    // single enforcing selector — we never map over the raw prop directly.
    let list = asList(selectVisibleTasks(currentUser, taskList));
    if (tierAsString(currentUser.tier).includes('Tier 3')) {
      // Assignment overrides silo — same UAT-013 rule as My Desk.
      // parentTaskId !== null used to keep only Tier 2 delegations and
      // dropped top-level tasks a Tier 1 assigned directly to this operator.
      const assignedToMe = taskList.filter(tk => tk.assigneeId === currentUser.id);
      const scoped = list.filter(tk => tk.assigneeId === currentUser.id);
      const seen = new Set(scoped.map(tk => tk.rowId ?? tk.id));
      list = [...scoped, ...assignedToMe.filter(tk => !seen.has(tk.rowId ?? tk.id))];
    }
    list.forEach(tk => {
      const day = toCalendarDay(tk?.dueDate);
      if (!day) return;
      if (!map[day]) map[day] = [];
      map[day].push(tk);
    });
    return map;
  }, [tasks, currentUser]);

  /**
   * Tasks falling inside the rendered month. Drives the empty state.
   *
   * Counted from `days` (the rendered cells) rather than from `tasks`, so it
   * answers the question the operator is actually asking — "is there anything
   * THIS month" — not "does the corpus contain anything at all". A month with
   * no work must read as empty even when other months are full.
   */
  const visibleMonthTaskCount = useMemo(
    () => days.reduce((n, cell) => n + (tasksByDate[cell.fullDate]?.length ?? 0), 0),
    [days, tasksByDate]
  );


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
        {/* iPad-optimised states (Phase 2). The calendar previously rendered a
            bare grid in every condition: a month with no tasks was visually
            identical to a failed fetch, and there was no loading affordance at
            all. Both are now explicit and generously padded for tablet. */}
        {isLoadingProfiles ? (
          <div className="flex flex-col items-center justify-center gap-4 p-12 py-20">
            <Loader2 size={28} className="animate-spin text-cyan-500" aria-hidden="true" />
            <p className={`text-sm font-medium ${t.sub}`} role="status">Loading schedule…</p>
          </div>
        ) : visibleMonthTaskCount === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-12 py-20 text-center">
            <CalendarDays size={30} className={t.sub} aria-hidden="true" />
            <p className={`text-base font-semibold ${t.text}`}>Nothing scheduled this month</p>
            <p className={`max-w-sm text-sm ${t.sub}`}>
              Tasks with a due date in {month.toLocaleString(undefined, { month: 'long', year: 'numeric' })} will appear here.
            </p>
          </div>
        ) : (
        <div className="grid grid-cols-7">
          {days.map((cell, i) => {
            const dayTasks = asList(tasksByDate[cell.fullDate]);
            /**
             * DP-FIND-92 — cap the pills per cell.
             *
             * A busy day rendered every task, so the cell grew and dragged the
             * whole grid row with it — one 9-task day made every other cell in
             * that week tall and empty. Capping at 3 keeps every row a uniform
             * height; the remainder is surfaced as a count rather than hidden,
             * so the day never under-reports its load.
             */
            const visibleTasks = dayTasks.slice(0, OVERFLOW_AFTER);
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
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[tk.status] ?? 'bg-zinc-500'}`} />
                        <span className={`truncate ${t.text}`}>{tk.id}</span>
                        <span className={`truncate ${t.sub}`}>{(tk.title ?? '').slice(0, 4)}...</span>
                        {user && <span className={`ml-auto shrink-0 ${t.sub}`}>{user.initials}</span>}
                      </button>
                    );
                  })}

                  {/* DP-FIND-92 — the hidden remainder is COUNTED, never
                      silently dropped.
                      
                      This used to call setSelectedTask(dayTasks[MAX_VISIBLE]),
                      which opened the FIRST hidden task and nothing else. On a
                      9-task day that made five tasks unreachable while the
                      button implied otherwise — the count said "+6 more" and
                      the click delivered exactly one, chosen by array order. It
                      now opens a list and lets the operator pick. */}
                  {overflowCount > 0 && (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={expandedDay === cell.fullDate}
                      onClick={e => {
                        // Stops the click reaching any ancestor or document
                        // handler that would treat it as an outside-click and
                        // dismiss the popover in the same tick it opened.
                        e.stopPropagation();
                        if (expandedDay === cell.fullDate) { closeOverflow(); return; }
                        // Measured here, from the element actually clicked —
                        // a ref would need one per cell.
                        setAnchorRect(e.currentTarget.getBoundingClientRect());
                        setExpandedDay(cell.fullDate);
                        openedAt.current = Date.now();
                      }}
                      className={`w-full rounded-full border border-dashed px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        dark
                          ? 'border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-slate-900 dark:hover:text-white'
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
        )}
      </div>

      {/* ── OVERFLOW POPOVER ─────────────────────────────────────────────
          ⚠ PORTALLED TO document.body, NOT rendered inside the cell.

          The grid wrapper carries `overflow-hidden` (it clips the square cell
          borders so the container's rounded-xl corners read cleanly). An
          absolutely-positioned child of a cell is therefore CLIPPED at the
          grid edge — the popover would be sliced in half on the last column
          and invisible below the last row. Removing that overflow-hidden would
          fix the popover and break the corners.

          A portal escapes the stacking and clipping context entirely, which is
          the case guardrail 1 anticipates. Position is `fixed` from the
          measured anchor rect, since the portal has no positioned ancestor. */}
      {expandedDay && anchorRect && typeof document !== 'undefined' && createPortal(
        (() => {
          // Record, not a Map — index access. MAX_VISIBLE is declared inside
          // the cell loop and is out of scope here, so the 3 is repeated
          // rather than reached for; the constant below keeps them tied.
          const hidden: Task[] = asList(tasksByDate[expandedDay]).slice(OVERFLOW_AFTER);
          const WIDTH = 264;
          // Clamped into the viewport so a cell in the last column opens
          // leftward instead of off-screen, and never sits under the edge.
          const left = Math.min(Math.max(anchorRect.left, 12), window.innerWidth - WIDTH - 12);
          // Flips above the trigger when there is no room below — the bottom
          // row of a calendar is exactly where the remainder is most likely.
          const spaceBelow = window.innerHeight - anchorRect.bottom;
          const flipUp = spaceBelow < 260;

          return (
            <>
              {/* Backdrop. Transparent but present: it captures the next click
                  anywhere on the page, which is what makes "click outside to
                  dismiss" work without a document-level listener that would
                  also swallow the trigger's own click. */}
              <div className="fixed inset-0 z-40" onClick={closeOverflow} />

              <div
                role="dialog"
                aria-label={`Tasks on ${expandedDay}`}
                style={{
                  position: 'fixed',
                  left,
                  width: WIDTH,
                  ...(flipUp
                    ? { bottom: window.innerHeight - anchorRect.top + 6 }
                    : { top: anchorRect.bottom + 6 }),
                }}
                className={`z-50 max-h-64 overflow-y-auto rounded-2xl border p-2 shadow-2xl backdrop-blur-xl ${
                  dark
                    ? 'border-white/10 bg-zinc-900/95 shadow-black/60'
                    : 'border-zinc-300 bg-white/95 shadow-zinc-400/40'
                }`}
              >
                <p className={`px-2 pb-1.5 pt-0.5 text-[10px] font-semibold uppercase tracking-wider ${t.sub}`}>
                  {hidden.length} more on {expandedDay}
                </p>

                <div className="space-y-1">
                  {hidden.map(tk => {
                    const user = tk.assigneeId ? initialsById.get(tk.assigneeId) : undefined;
                    return (
                      <button
                        key={tk.id}
                        type="button"
                        onClick={() => {
                          // Close FIRST: leaving the popover mounted behind the
                          // task drawer would keep a z-50 layer over the modal.
                          closeOverflow();
                          setSelectedTask(tk);
                        }}
                        className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors ${
                          dark ? 'hover:bg-white/5' : 'hover:bg-zinc-100'
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[tk.status] ?? 'bg-zinc-500'}`} />
                        <span className={`shrink-0 font-mono text-[10px] ${t.sub}`}>{tk.id}</span>
                        {/* Full title, unlike the 4-char cell pill — space is
                            the entire reason this popover exists. */}
                        <span className={`truncate text-xs ${t.text}`}>{tk.title}</span>
                        {user && <span className={`ml-auto shrink-0 text-[10px] ${t.sub}`}>{user.initials}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          );
        })(),
        document.body
      )}

      {selectedTask && (
        <TaskPanel
          task={selectedTask}
          tasks={asList(tasks)}
          currentUser={currentUser}
          dark={dark}
          onClose={() => setSelectedTask(null)}
          onUpdate={(updated) => {
            setTasks(prev => asList(prev).map(tk => tk.id === updated.id ? updated : tk));
            setSelectedTask(updated);
          }}
        />
      )}

      {/* Write-failure banner. Distinct from the clearance warning below: that
          one is a client-side refusal (you may not do this), this one is a
          server refusal AFTER an optimistic move already rolled back (the
          system could not do it). Dismissed by hand rather than on a timer —
          a silently reverted deadline is worth an explicit acknowledgement. */}
      {dueDateAction.error && (
        <div className="fixed bottom-6 right-6 z-50">
          <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl ${dark ? 'bg-bgPanel border-rose-900 text-rose-400' : 'bg-white border-rose-300 text-rose-600'}`}>
            <span>{dueDateAction.error}</span>
            <button
              type="button"
              onClick={dueDateAction.clearError}
              className="shrink-0 text-xs font-semibold uppercase tracking-wide hover:opacity-70"
            >
              Dismiss
            </button>
          </div>
        </div>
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
