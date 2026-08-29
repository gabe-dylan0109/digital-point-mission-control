'use client';

import { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import type { User, Task, ViewId } from '../lib/types';
import { isExecutive, tierAsString, type AuditLogEntry } from '../lib/data';
import { fetchAuditLogs, logSystemAction } from '../app/actions/audit.actions';
import { deleteTask } from '../app/actions/task.actions';

import Sidebar from './Sidebar';
import MissionBoard from './MissionBoard';
import Armory from './Armory';
import TimelineCalendar from './TimelineCalendar';
import MessagesView from './MessagesView';
import ExecutiveVault from './ExecutiveVault';
import ProfileModal from './ProfileModal';
import DepartmentOps from './DepartmentOps';
import CommandPalette from './CommandPalette';
import FinancialLedger from './FinancialLedger';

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
   * app/page.tsx from the real Supabase session + profiles row — never mock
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
}

/**
 * Everything that used to live directly in app/page.tsx before the auth
 * refactor, minus the mock `loggedIn`/`handleLogin`/<LoginPage /> gate —
 * that's gone entirely. app/page.tsx (now a Server Component) has already
 * enforced a real Supabase session, resolved `currentUser` from the
 * `profiles` table, and fetched live `tasks` before this ever mounts; this
 * component owns only the interactive UI/local client state (theme,
 * current view, DMs, audit log — none of that has a backend yet, so DMs
 * and the audit log start empty rather than seeded from lib/data.ts's mock
 * constants, per the UI Integrity Doctrine: an honest empty state, not
 * fake conversations/notifications standing in for a real backend that
 * doesn't exist yet).
 */
export default function DashboardShell({ currentUser: initialUser, tasks: initialTasks }: DashboardShellProps) {
  const [currentUser, setCurrentUser] = useState<User>(initialUser);
  const [currentView, setCurrentView] = useState<ViewId>('board');
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  // dmThreads state removed entirely — MessagesView owns its own DB-backed,
  // Realtime-subscribed conversation state. Holding a copy here would have
  // meant two sources of truth racing the same WebSocket.
  // DB-backed mirror of public.audit_logs — populated only by
  // loadAuditLog(); entries are appended via the logSystemAction Server
  // Action, never pushed locally. This replaces a useState array that made
  // telemetry look recorded while it lived in one browser tab.
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  const [dark, setDark] = useState(true);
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

  // Browser-side Supabase client, used only for signOut() — the one auth
  // operation this client shell still needs. Everything else auth-related
  // (session validation, profile fetch) already happened server-side in
  // app/page.tsx before this component ever rendered.
  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ),
    []
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  // useState(initialTasks) only reads its initializer on first mount — a
  // parent re-render with a new `tasks` prop (exactly what happens after
  // createTask()'s revalidatePath('/') causes app/page.tsx to re-fetch and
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

  // Route-change dismount for the Profile modal. This app has no Next.js
  // routing for its views (single-page, client-state views under the one
  // real /  route) — currentView is the signal that actually changes on
  // navigation, and showProfile/currentView are already colocated here.
  useEffect(() => {
    setShowProfile(false);
  }, [currentView]);

  const handleLogout = async () => {
    // Real sign-out: clears the Supabase session cookie the middleware and
    // app/page.tsx both check. A full navigation (not just client state)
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
  const handleAddAuditEntry = async (entry: AuditLogEntry) => {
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
  };

  // DP-DIR-003 / DP-FIND-02 — L2 mount-time guard for the Executive Vault.
  // Sidebar.tsx's nav button is L1 (UI exclusion only, verified present:
  // 'vault' is execOnly, hidden from Tier 2/3) — insufficient on its own,
  // since currentView is plain useState a Tier 2/3 user could still force
  // to 'vault' via client-side state manipulation (e.g. devtools), bypassing
  // the hidden nav button entirely without touching any server boundary.
  // isExecutive()/tierAsString() is used here rather than a raw
  // `currentUser.tier === 1` check — User.tier is number | string
  // (lib/types.ts's own transitional-type doctrine: real DB profiles carry
  // an integer, legacy mock users carry a descriptive string), and every
  // other tier check in this codebase already goes through this same
  // helper. Produces an identical result for the real currentUser (always
  // sourced from a genuine profiles.tier integer), while staying consistent
  // with the rest of the app instead of introducing a one-off comparison
  // that only happens to work for the current data shape.
  const isTier1 = isExecutive(currentUser);
  /**
   * DP-FIND-91 — Tier 2 (Department Head). Uses tierAsString(), the canonical
   * check, because User.tier is `number | string`: a literal `=== 2` silently
   * rejects the legacy descriptive form.
   */
  const isTier2 = tierAsString(currentUser.tier).includes('Tier 2');

  useEffect(() => {
    // Both Tier 1 modules are gated here. 'finance' was previously absent
    // from this guard even though its data is Tier 1-only at the database —
    // so a forced currentView='finance' mounted the module and simply
    // rendered empty tables, which reads as "no data" rather than "no
    // access". Now it fails closed and logs, exactly like the Vault.
    // DP-FIND-91 — 'finance' is no longer Tier 1 only. It moved to its own
    // predicate below because the RLS policy behind it changed: Tier 2/3 now
    // receive their own department's rows via financials_select_scoped.
    // The Vault is unchanged and remains Tier 1 exclusively.
    const TIER1_ONLY_VIEWS: ViewId[] = ['vault'];
    const blocked =
      (TIER1_ONLY_VIEWS.includes(currentView) && !isTier1) ||
      // Tier 3 still has no ledger access at all — RLS would return their
      // department's rows, but the product decision is that they see none.
      (currentView === 'finance' && !isTier1 && !isTier2);
    if (blocked) {
      setCurrentView('board');
      handleAddAuditEntry({
        id: `log-rbac-${Date.now()}`,
        type: 'ACCESS_DENIED',
        message: `Blocked ${currentView === 'vault' ? 'Executive Vault' : 'Financial Ledger'} mount attempt by ${currentUser.name} (${currentUser.role})`,
        timestamp: new Date().toISOString(),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handleAddAuditEntry is a stable setState wrapper redefined each render, not a value this effect should re-fire on; currentUser is read for the log message but isTier1 (derived from it) is already a listed dependency, so an identity change is still caught.
  }, [currentView, isTier1, isTier2]);

  const shell = dark ? 'bg-bgApp text-zinc-300' : 'bg-zinc-50 text-zinc-700';

  return (
    <div className={`flex h-screen ${shell}`}>
      <Sidebar
        currentView={currentView}
        setCurrentView={setCurrentView}
        currentUser={currentUser}
        dark={dark}
        onToggleTheme={() => setDark(d => !d)}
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
      <main className="flex-1 overflow-y-auto flex flex-col pb-24 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0">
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
        {currentView === 'board' && (
          /* Suspense is REQUIRED, not defensive. MissionBoard calls
             useSearchParams() for the project filter, and Next 14 refuses to
             build a route containing an unsuspended useSearchParams unless the
             whole route opts out of static rendering — the error is
             "useSearchParams() should be wrapped in a suspense boundary",
             raised at build time, not runtime.
     
             This route is already dynamic (app/page.tsx reads cookies), so the
             build passes either way today. The boundary is here so that stays
             true if the page is ever made static: without it, that change
             would fail the build in a file that has nothing to do with search
             params.
     
             The fallback is deliberately null — the board resolves in the same
             tick client-side, and a spinner would flash on every mount. */
          <Suspense fallback={null}>
          <MissionBoard
            currentUser={currentUser}
            tasks={tasks}
            setTasks={fn => setTasks(fn)}
            dark={dark}
            auditLog={auditLog}
            onAddAuditEntry={handleAddAuditEntry}
            onDeleteTask={handleDeleteTask}
          />
          </Suspense>
        )}
        {currentView === 'ops' && (
          <DepartmentOps
            currentUser={currentUser}
            tasks={tasks}
            dark={dark}
            onUpdateTask={updatedTask => setTasks(prev => prev.map(t => t.id === updatedTask.id ? updatedTask : t))}
            onDeleteTask={handleDeleteTask}
          />
        )}
        {currentView === 'armory' && <Armory dark={dark} currentUser={currentUser} />}
        {currentView === 'timeline' && (
          <TimelineCalendar currentUser={currentUser} tasks={tasks} setTasks={fn => setTasks(fn)} dark={dark} />
        )}
        {currentView === 'messages' && (
          <MessagesView
            user={currentUser}
            dark={dark}
            tasks={tasks}
          />
        )}
        {currentView === 'vault' && isTier1 && (
          <ExecutiveVault
            currentUser={currentUser}
            dark={dark}
            auditLog={auditLog}
            tasks={tasks}
            onUpdateTask={updatedTask => setTasks(prev => prev.map(t => t.id === updatedTask.id ? updatedTask : t))}
            onDeleteTask={handleDeleteTask}
          />
        )}
        {/* AUDIT FIX (gating asymmetry): this mounted on currentView alone,
            while 'vault' next to it required isTier1. Now that the Financial
            Ledger is Tier 1 only in Sidebar.tsx and behind tier-1 RLS, a
            Tier 2/3 user could still force currentView='finance' via client
            state and mount the module — the same L2 ghost door already
            closed for the Vault. The useEffect above redirects them out. */}
        {/* DP-FIND-91 — mount gate widened to match the Sidebar and the RLS
            policy. Tier 3 still cannot reach it (isTier3 is filtered out of
            the nav and redirected by the effect above); Tier 2 now sees their
            own department's ledger, which is exactly what
            financials_select_scoped returns them. */}
        {currentView === 'finance' && (isTier1 || isTier2) && (
          <FinancialLedger currentUser={currentUser} dark={dark} />
        )}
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
      <CommandPalette currentUser={currentUser} dark={dark} onNavigate={setCurrentView} />
    </div>
  );
}
