'use client';

import { useState, useEffect, useLayoutEffect, useMemo, useCallback, useTransition, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';
import type { User, Task, ViewId } from '../lib/types';
import { isExecutive, tierAsString, type AuditLogEntry } from '../lib/data';
import { fetchAuditLogs, logSystemAction } from '../app/actions/audit.actions';
import { deleteTask } from '../app/actions/task.actions';
import { isViewPermitted, parseViewParam, VIEW_HREF, viewFromPathname } from '../lib/view-routes';
import { DashboardContext } from './dashboard-context';
import { applyThemeClass, readStoredTheme, writeStoredTheme } from '../lib/theme';

import Sidebar from './Sidebar';
import ProfileModal from './ProfileModal';
import CommandPalette from './CommandPalette';

/**
 * ZOMBIE TASK FIX. All three delete call sites (Mission Board, Department
 * Ops, Executive Vault) previously ran either
 *   onDeleteTask={taskId => setTasks(prev => prev.filter(...))}
 * or, in MissionBoard's case (UAT-011), a local handleDelete that called its
 * own setTasks prop directly — a local-state filter with NO database call
 * either way. The row survived untouched in public.tasks and returned on the
 * next refresh.
 *
 * Now the server is the source of truth: the row is deleted FIRST, and local
 * state is trimmed only after the action confirms it. On failure the task
 * stays visible and the reason is surfaced — the opposite of the optimistic
 * removal that hid this bug.
 */
interface DashboardShellProps {
  /**
   * The authenticated, RBAC-bearing user resolved server-side in
   * app/(dashboard)/layout.tsx from the real Supabase session + profiles row — never mock
   * data. Typed as the same `User` every other view in this app already
   * expects (Sidebar, MissionBoard, etc.), rather than a separately
   * declared, structurally-duplicate shape that would need to be kept in
   * sync with lib/types.ts by hand.
   */
  currentUser: User;
  /**
   * Live rows from public.tasks, already mapped to this app's Task shape
   * (see lib/data.ts's mapTaskRowToTask — several fields on the mapped
   * Task are best-effort approximations, not real data yet: assigneeId,
   * parentTaskId, dueDate, projectId). Only task CREATION goes through the
   * real backend so far (createTask + revalidatePath, wired in
   * MissionBoard.tsx); status changes, edits, and sub-task delegation
   * still only mutate the local copy below, since no updateTask/deleteTask
   * Server Action exists yet — those changes will not survive a refresh.
   */
  tasks: Task[];
  children: ReactNode;
  /** Cookie/SSR-resolved theme so the first paint matches localStorage. */
  initialDark?: boolean;
}

/**
 * Persistent dashboard chrome. Module bodies live in App Router page
 * segments so <Link> prefetch + loading.tsx can swap the main pane without
 * remounting this shell (or re-blocking on the layout's session fetch).
 */
export default function DashboardShell({ currentUser: initialUser, tasks: initialTasks, children, initialDark = true }: DashboardShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startNavTransition] = useTransition();

  const [currentUser, setCurrentUser] = useState<User>(initialUser);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  // dmThreads state removed entirely — MessagesView owns its own DB-backed,
  // Realtime-subscribed conversation state. Holding a copy here would have
  // meant two sources of truth racing the same WebSocket.
  // DB-backed mirror of public.audit_logs — populated only by
  // loadAuditLog(); entries are appended via the logSystemAction Server
  // Action, never pushed locally. This replaces a useState array that made
  // telemetry look recorded while it lived in one browser tab.
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  // Cookie/SSR-resolved so the first paint matches the stored preference
  // (Light Mode hard-refresh must not flash the dark shell).
  const [dark, setDark] = useState(initialDark);
  const [themeHydrated, setThemeHydrated] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [taskDeleteError, setTaskDeleteError] = useState<string | null>(null);

  /**
   * Server-first delete. The row is removed in the database BEFORE local state
   * is touched, so a rejected delete (RLS scope, already-gone row) leaves the
   * task on screen with a stated reason rather than vanishing optimistically
   * and returning on refresh.
   *
   * `taskId` here is Task.id, which mapTaskRowToTask() sets to display_id —
   * deleteTask resolves the correct column from the value's shape.
   */
  const handleDeleteTask = useCallback(async (taskId: string) => {
    setTaskDeleteError(null);
    try {
      const result = await deleteTask(taskId);
      if ('error' in result) {
        setTaskDeleteError(result.error);
        return;
      }
      setTasks(prev => prev.filter(t => t.id !== taskId));
    } catch (err) {
      // deleteTask throws on an absent session. Surfaced, never swallowed.
      // DP-FIND-63 — opaque to the UI, full detail to the console.
      console.error('[DashboardShell] deleteTask threw:', err);
      setTaskDeleteError('The task could not be deleted. Please try again.');
    }
  }, []);

  const handleUpdateTask = useCallback((updatedTask: Task) => {
    setTasks(prev => prev.map(t => t.id === updatedTask.id ? updatedTask : t));
  }, []);

  // Browser-side Supabase client, used only for signOut() — the one auth
  // operation this client shell still needs. Everything else auth-related
  // (session validation, profile fetch) already happened server-side in
  // the dashboard layout before this component ever rendered.
  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ),
    []
  );

  useLayoutEffect(() => {
    const stored = readStoredTheme();
    const isDark = stored !== 'light';
    setDark(isDark);
    applyThemeClass(isDark);
    setThemeHydrated(true);
  }, []);

  useEffect(() => {
    if (!themeHydrated) return;
    applyThemeClass(dark);
    writeStoredTheme(dark ? 'dark' : 'light');
  }, [dark, themeHydrated]);

  const handleToggleTheme = useCallback(() => {
    setDark(prev => {
      const next = !prev;
      writeStoredTheme(next ? 'dark' : 'light');
      applyThemeClass(next);
      return next;
    });
  }, []);

  // useState(initialTasks) only reads its initializer on first mount — a
  // parent re-render with a new `tasks` prop (exactly what happens after
  // createTask()'s revalidatePath('/') causes the layout to re-fetch and
  // hand down a fresh array) would otherwise be silently ignored, and a
  // just-created task would never actually appear without a hard refresh.
  // This re-syncs local state whenever the server-fetched prop changes.
  // Tradeoff: any not-yet-persisted local-only change (drag-and-drop
  // status, edits, sub-tasks — none of which have a Server Action yet)
  // gets overwritten the next time this fires, e.g. if someone else's
  // createTask() triggers a revalidation while such a change is pending.
  useEffect(() => {
    setTasks(initialTasks);
  }, [initialTasks]);

  const handleLogout = async () => {
    // Real sign-out: clears the Supabase session cookie the middleware and
    // the dashboard layout both check. A full navigation (not just client state)
    // is required afterward so the edge middleware re-evaluates with no
    // session and redirects to /login — a client-state flip alone (the old
    // mock `setLoggedIn(false)`) would no longer be enough now that a real
    // cookie-backed session exists.
    await supabase.auth.signOut();
    window.location.href = '/login';
  };

  const loadAuditLog = useCallback(async () => {
    const result = await fetchAuditLogs();
    // RLS restricts reads to Tier 1, so a Tier 2/3 caller legitimately gets
    // an empty ledger rather than an error. Failures are swallowed here
    // because telemetry must never break the dashboard it decorates.
    if (!('error' in result)) setAuditLog(result);
  }, []);

  useEffect(() => {
    loadAuditLog();
  }, [loadAuditLog]);

  /**
   * Appends to the live ledger. Callers (TaskPanel mentions, the RBAC guard
   * below) still hand over a full AuditLogEntry — that signature is kept so
   * six components didn't need rewriting — but `id`, `timestamp` and
   * `actorId` are now discarded here rather than trusted: the database mints
   * the id and timestamp, and the Server Action resolves the actor from the
   * session. A client-supplied actor on an audit trail is exactly the value
   * that must never be believed.
   */
  const handleAddAuditEntry = useCallback(async (entry: AuditLogEntry) => {
    const result = await logSystemAction({
      type: entry.type,
      message: entry.message,
      taskId: entry.taskId,
      mentionedUserId: entry.mentionedUserId,
    });
    if ('error' in result) {
      console.error('Failed to record audit entry:', result.error);
      return;
    }
    await loadAuditLog();
  }, [loadAuditLog]);

  const isTier1 = isExecutive(currentUser);
  /**
   * DP-FIND-91 — Tier 2 (Department Head). Uses tierAsString(), the canonical
   * check, because User.tier is `number | string`: a literal `=== 2` silently
   * rejects the legacy descriptive form.
   */
  const isTier2 = tierAsString(currentUser.tier).includes('Tier 2');

  const requestedView = viewFromPathname(pathname);
  const currentView: ViewId = isViewPermitted(requestedView, isTier1, isTier2)
    ? requestedView
    : 'board';

  const navigateToView = useCallback((view: ViewId) => {
    const next = isViewPermitted(view, isTier1, isTier2) ? view : 'board';
    if (viewFromPathname(pathname) === next) return;
    startNavTransition(() => {
      router.push(VIEW_HREF[next], { scroll: false });
    });
  }, [isTier1, isTier2, pathname, router]);

  // Silent sanitization: forbidden/unknown module paths never stay in the bar.
  // Legacy `?view=` bookmarks are rewritten onto the real segment.
  useEffect(() => {
    const rawView = searchParams.get('view');
    if (rawView) {
      const next = isViewPermitted(parseViewParam(rawView), isTier1, isTier2)
        ? parseViewParam(rawView)
        : 'board';
      const params = new URLSearchParams(searchParams.toString());
      params.delete('view');
      const qs = params.toString();
      router.replace(qs ? `${VIEW_HREF[next]}?${qs}` : VIEW_HREF[next], { scroll: false });
      return;
    }
    if (currentView === requestedView) return;
    router.replace(VIEW_HREF[currentView], { scroll: false });
  }, [currentView, requestedView, searchParams, isTier1, isTier2, router]);

  useEffect(() => {
    setShowProfile(false);
  }, [currentView]);

  const dashboardValue = useMemo(() => ({
    currentUser,
    tasks,
    setTasks,
    dark,
    auditLog,
    onAddAuditEntry: handleAddAuditEntry,
    onDeleteTask: handleDeleteTask,
    onUpdateTask: handleUpdateTask,
  }), [currentUser, tasks, dark, auditLog, handleAddAuditEntry, handleDeleteTask, handleUpdateTask]);

  const shell = dark ? 'bg-bgApp text-zinc-300' : 'bg-slate-50 text-slate-700';

  return (
    <DashboardContext.Provider value={dashboardValue}>
    <div className={`flex h-screen min-w-0 overflow-hidden ${shell}`}>
      <Sidebar
        currentView={currentView}
        setCurrentView={navigateToView}
        activeHref={`${pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ''}`}
        currentUser={currentUser}
        dark={dark}
        onToggleTheme={handleToggleTheme}
        onLogout={handleLogout}
        onProfileClick={() => setShowProfile(true)}
        tasks={tasks}
        auditLog={auditLog}
      />

      {/* pb-16 reserves space for Sidebar's fixed mobile bottom tab bar
          (which occupies no normal-flow space of its own); md:pb-0 since
          the desktop sidebar sits in-flow and there's no bottom bar to
          clear at that breakpoint. */}
      {/* overflow-y-auto, not overflow-hidden: the Mission Board no longer owns
          an internal scroll, so the page container has to. Sibling views
          (FinancialLedger, Armory, ExecutiveVault, TimelineCalendar,
          DepartmentOps) each still carry their OWN overflow-y-auto and are
          unaffected — they keep scrolling internally exactly as before, and
          this only changes who handles the overflow the board now produces. */}
      {/* MOBILE BOTTOM RESERVE (P1-3). pb-16 (64px) under-measured the fixed
          tab bar: py-2.5 + a 16px icon + gap-1 + a text-[10px] label + border-t
          is ~75px before any home-indicator inset, so the last ~11px of every
          list sat under the bar on Android and ~34px on a notched iPhone.

          Two padding utilities on purpose, not a mistake. pb-24 (6rem) is the
          floor for browsers with no env() support; the arbitrary value adds the
          device's own safe-area inset on top and, being an arbitrary utility,
          is emitted later in Tailwind's output so it wins where supported.
          Progressive enhancement, with the plain class as the fallback.

          md:pb-0 retained — the desktop rail is in normal flow and there is no
          bottom bar to clear. */}
      <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden flex flex-col pb-24 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0">
        {/* Delete failures are stated, not swallowed. Without this the action's
            error would be caught and discarded, and the task silently staying
            on screen would look like the click simply missed. */}
        {taskDeleteError && (
          <div className="mx-4 mt-4 flex items-start justify-between gap-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3">
            <p className="text-sm font-medium text-rose-400">{taskDeleteError}</p>
            <button
              type="button"
              onClick={() => setTaskDeleteError(null)}
              className="shrink-0 text-xs font-semibold uppercase tracking-wide text-rose-400 hover:text-rose-300"
            >
              Dismiss
            </button>
          </div>
        )}
        {isViewPermitted(requestedView, isTier1, isTier2) ? children : null}
      </main>

      {showProfile && (
        <ProfileModal
          user={currentUser}
          dark={dark}
          onClose={() => setShowProfile(false)}
          onUpdate={setCurrentUser}
        />
      )}

      {/* Global Command Palette (Cmd/Ctrl+K) — mounted once at the page
          root so it's reachable from any view. */}
      <CommandPalette currentUser={currentUser} dark={dark} onNavigate={navigateToView} />
    </div>
    </DashboardContext.Provider>
  );
}
