'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { createBrowserClient } from '@supabase/ssr';
import {
  fetchNotifications, markNotificationRead, markAllNotificationsRead,
  type NotificationRow,
} from '../app/actions/notification.actions';
import type { User, ViewId, Task } from '../lib/types';
import { isExecutive, selectNotifications, tierAsString, type AuditLogEntry } from '../lib/data';
import { VIEW_HREF } from '../lib/view-routes';
import {
  Sun, Moon, LogOut, Bell, ChevronsLeft, ChevronsRight,
} from 'lucide-react';
import Logo from './Logo';
import {
  NavArmoryIcon, NavBoardIcon, NavFinanceIcon, NavMessagesIcon,
  NavOpsIcon, NavRecorderIcon, NavTimelineIcon, NavVaultIcon,
} from './NavIcons';
import NotificationsPanel from './NotificationsPanel';
import { usePresence } from './providers/PresenceProvider';

interface SidebarProps {
  currentView: ViewId;
  setCurrentView: (v: ViewId) => void;
  /** Full current URL (path + query) so an active Link does not drop params. */
  activeHref: string;
  currentUser: User;
  dark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  onProfileClick: () => void;
  tasks: Task[];
  auditLog: AuditLogEntry[];
}

const NAV_ITEMS: {
  id: ViewId; label: string; icon: React.ElementType;
  execOnly?: boolean;
  /** DP-FIND-91 — visible to Tier 1 AND Tier 2, hidden from Tier 3. */
  deptHeadOk?: boolean;
}[] = [
  { id: 'board', label: 'Mission Board', icon: NavBoardIcon },
  { id: 'ops', label: 'Department Ops', icon: NavOpsIcon },
  { id: 'armory', label: 'The Armory', icon: NavArmoryIcon },
  { id: 'timeline', label: 'Timeline / Calendar', icon: NavTimelineIcon },
  { id: 'messages', label: 'Messages', icon: NavMessagesIcon },
  // execOnly — Tier 1 ONLY. This closes the "ghost door": the RLS policies
  // on public.financials and public.project_budgets both gate on
  // get_user_tier() = 1, so a Tier 2 user who could still see this nav item
  // would open the ledger and be served empty arrays by the database —
  // indistinguishable from "no data recorded yet", since RLS filters rows
  // rather than returning an error. Hiding the entry makes the UI agree
  // with what the database will actually authorise.
  //
  // Gated via execOnly (which resolves through isExecutive()/tierAsString())
  // rather than a literal `currentUser.tier === 1`: User.tier is typed
  // `number | string` in lib/types.ts — real profiles rows carry the integer
  // 1, but legacy seed users carry the descriptive string
  // 'Tier 1 — Executive', which a strict === 1 would silently reject.
  // isExecutive() is this codebase's canonical check and handles both.
  // DP-FIND-91 — opened to Tier 2. This is now coherent with the database:
  // migration 20260808150000 replaced the Tier-1-only SELECT policy with
  // financials_select_scoped, which grants Tier 2/3 their OWN department's
  // rows. Before that migration this nav entry would have led to an empty
  // ledger; it no longer does. WRITES remain Tier 1 only, enforced by
  // financials_write_tier1 and re-checked in finance.actions.ts.
  { id: 'finance', label: 'Financial Ledger', icon: NavFinanceIcon, deptHeadOk: true },
  { id: 'vault', label: 'Executive Vault', icon: NavVaultIcon, execOnly: true },
  // Flight Recorder / Operations Log. READ is cryptographically restricted
  // to Tier 1 via system_logs_select_tier1 (`get_user_tier() = 1`). The
  // execOnly predicate is the UI half of that rule: Tier 2/3 must not
  // even see the door, or they would open an honest empty state and
  // mistake RLS filtering for "no operations recorded yet".
  { id: 'recorder', label: 'Flight Recorder', icon: NavRecorderIcon, execOnly: true },
];

/** Mirrors MissionBoard's project-filter key: client preference only. */
const SIDEBAR_COLLAPSED_KEY = 'dp_sidebar_collapsed';

/**
 * Sighted keyboard tooltip. Native `title` does not appear on focus, so
 * collapsed icon-only items would be unnamed to Tab users. Shown on both
 * group-hover and group-focus-visible. Screen readers use aria-label on
 * the control itself, not this span.
 */
function RailTip({ children, dark }: { children: string; dark: boolean }) {
  return (
    <span
      role="tooltip"
      className={`pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md border px-2 py-1 text-xs font-medium opacity-0 shadow-lg transition-opacity duration-150 motion-reduce:transition-none group-hover:opacity-100 group-focus-visible:opacity-100 ${
        dark ? 'border-zinc-700 bg-zinc-900 text-white' : 'border-zinc-300 bg-white text-zinc-900'
      }`}
    >
      {children}
    </span>
  );
}

export default function Sidebar({
  currentView, setCurrentView, currentUser, dark, onToggleTheme, onLogout, onProfileClick, tasks, auditLog, activeHref
}: SidebarProps) {
  const exec = isExecutive(currentUser);
  usePresence();

  // Notification states
  const [showNotifications, setShowNotifications] = useState(false);
  const [readIds, setReadIds] = useState<string[]>([]);
  // Default expanded so SSR/first paint matches the labeled rail. Hydrated
  // from localStorage in an effect — a render-time read would mismatch.
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');
    } catch {
      // Persistence is a convenience; an in-memory toggle still works.
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed(prev => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // Same Safari-private / quota posture as MissionBoard's filter key.
      }
      return next;
    });
  }, []);

  const notifications = useMemo(
    () => selectNotifications(currentUser, auditLog, tasks),
    [currentUser, auditLog, tasks]
  );

  // ── LIVE NOTIFICATIONS (public.notifications, Supabase Realtime) ────────
  // Distinct from `notifications` above, which is derived client-side from the
  // audit log. These are per-recipient rows written by the notify() RPC, so
  // they are the ones that can actually be subscribed to.
  const [live, setLive] = useState<NotificationRow[]>([]);

  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ),
    []
  );

  const loadLive = useCallback(async () => {
    const result = await fetchNotifications();
    // Non-fatal: a failed notification fetch must never break the nav rail.
    if ('error' in result) {
      console.error('[Sidebar] fetchNotifications failed:', result.error);
      return;
    }
    setLive(result);
  }, []);

  useEffect(() => { loadLive(); }, [loadLive]);

  // Viewing a DM thread clears matching tray rows on this paint (the
  // conversation owner dispatches dp:thread-read after optimistic unread:0).
  // Realtime UPDATE on the notifications channel confirms other tabs.
  useEffect(() => {
    const handler = (event: Event) => {
      const threadId = (event as CustomEvent<{ threadId?: string }>).detail?.threadId;
      if (!threadId) return;
      const stamp = new Date().toISOString();
      setLive(prev => prev.map(n => {
        if (n.read_at || n.kind !== 'dm_message' || !n.url) return n;
        const chatId = new URLSearchParams(n.url.split('?')[1] ?? '').get('chatId');
        if (chatId !== threadId) return n;
        return { ...n, read_at: stamp };
      }));
    };
    window.addEventListener('dp:thread-read', handler);
    return () => window.removeEventListener('dp:thread-read', handler);
  }, []);

  // ── REALTIME SUBSCRIPTION ───────────────────────────────────────────────
  useEffect(() => {
    // No user id, no subscription. Subscribing with an undefined filter would
    // request an unfiltered stream of the whole table.
    if (!currentUser.id) return;

    // Channel name is per-user so two sessions never collide on one topic.
    const channel = supabase
      .channel(`notifications:${currentUser.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          // Bandwidth optimisation, NOT the security control. This string is
          // client-supplied and editable in devtools; Realtime evaluates
          // notifications_select_own against the subscriber's JWT before
          // broadcasting, and that policy is what actually prevents an
          // operator receiving a peer's notifications.
          filter: `user_id=eq.${currentUser.id}`,
        },
        payload => {
          const row = payload.new as NotificationRow;
          setLive(prev => {
            // Guard against duplicates: a reconnect can replay an event that
            // the initial fetch already returned, and React StrictMode mounts
            // effects twice in development.
            if (prev.some(n => n.id === row.id)) return prev;
            const chatId = row.url
              ? new URLSearchParams(row.url.split('?')[1] ?? '').get('chatId')
              : null;
            const withoutPending = chatId
              ? prev.filter(n => n.id !== `pending-dm:${chatId}`)
              : prev;
            return [row, ...withoutPending];
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${currentUser.id}`,
        },
        payload => {
          const row = payload.new as NotificationRow;
          setLive(prev => prev.map(n => (n.id === row.id ? row : n)));
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'dm_messages',
        },
        payload => {
          // MessagesView unmounts off the Messages module, so the inbox
          // channel is gone. This listener keeps the bell live on every
          // other view. RLS still scopes rows to threads the caller is in.
          const row = payload.new as {
            id: string; thread_id: string; sender_id: string; content: string; created_at: string;
          };
          if (!row.thread_id || row.sender_id === currentUser.id) return;
          setLive(prev => {
            if (prev.some(n =>
              n.id === `pending-dm:${row.thread_id}`
              || (n.kind === 'dm_message' && !n.read_at && (n.url ?? '').includes(row.thread_id))
            )) return prev;
            const pending: NotificationRow = {
              id: `pending-dm:${row.thread_id}`,
              user_id: currentUser.id,
              actor_id: row.sender_id,
              kind: 'dm_message',
              title: 'New message',
              body: row.content,
              url: `/messages?chatId=${row.thread_id}`,
              read_at: null,
              created_at: row.created_at,
            };
            return [pending, ...prev];
          });
        }
      )
      .subscribe();

    // MEMORY SAFETY — required cleanup. Without removeChannel the socket
    // subscription outlives the component: every remount adds another
    // listener, so one INSERT fires N handlers and the tray fills with
    // duplicates while the old channels leak.
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, currentUser.id]);

  const liveUnread = useMemo(() => live.filter(n => !n.read_at).length, [live]);

  const handleMarkLiveRead = useCallback(async (id: string) => {
    // Optimistic: the tray responds immediately, and the server call is
    // idempotent (it only writes rows where read_at IS NULL).
    setLive(prev => prev.map(n => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)));
    const result = await markNotificationRead(id);
    if ('error' in result) {
      console.error('[Sidebar] markNotificationRead failed:', result.error);
      await loadLive(); // Re-sync rather than leaving the optimistic lie on screen.
    }
  }, [loadLive]);

  const handleMarkAllLiveRead = useCallback(async () => {
    const stamp = new Date().toISOString();
    setLive(prev => prev.map(n => (n.read_at ? n : { ...n, read_at: stamp })));
    const result = await markAllNotificationsRead();
    if ('error' in result) {
      console.error('[Sidebar] markAllNotificationsRead failed:', result.error);
      await loadLive();
    }
  }, [loadLive]);

  const unreadCount = useMemo(
    () => notifications.filter(n => !readIds.includes(n.id)).length + liveUnread,
    [notifications, readIds, liveUnread]
  );

  const handleMarkAsRead = (id: string) => {
    setReadIds(prev => prev.includes(id) ? prev : [...prev, id]);
  };

  const handleMarkAllAsRead = () => {
    setReadIds(notifications.map(n => n.id));
    handleMarkAllLiveRead();
  };

  // Route-change dismount: this app has no Next.js routing (single-page,
  // client-state views — `currentView` never touches the URL), so
  // `usePathname()` would return the same value for the whole session and
  // never re-fire this effect. `currentView` is the thing that actually
  // changes on navigation, and Sidebar already has it as a prop.
  useEffect(() => {
    setShowNotifications(false);
  }, [currentView]);

  // Task 4 — notification deep-linking. This app has no Next.js routes
  // (single-page, client-state views), so "navigate to the Mission Board
  // and open the task" means: switch currentView (a prop Sidebar already
  // has for its own nav buttons) and dispatch a window CustomEvent that
  // MissionBoard listens for once it's mounted/visible — MissionBoard is a
  // sibling of Sidebar under app/page.tsx, with no direct prop path between
  // them for this.
  const handleOpenTaskNotification = (taskId: string, initialTab?: 'details' | 'files' | 'comments') => {
    setCurrentView('board');
    window.dispatchEvent(new CustomEvent('dp:open-task', { detail: { taskId, initialTab } }));
  };

  /**
   * DM deep link. Mirrors the task handler exactly: switch the client-side
   * view, then dispatch a window event the target component listens for.
   *
   * A CustomEvent rather than a prop chain because MessagesView owns
   * `activeThreadId` internally and is not a child of Sidebar — lifting that
   * state up purely to service a notification click would put conversation
   * selection in DashboardShell, which deliberately does not hold DM state.
   */
  const handleOpenChatNotification = (threadId: string) => {
    setCurrentView('messages');
    window.dispatchEvent(new CustomEvent('dp:open-thread', { detail: { threadId } }));
  };

  const isTier3 = tierAsString(currentUser.tier).includes('Tier 3');
  // Shared between the desktop nav and the mobile bottom tab bar so the
  // route-visibility rule (Tier 3 vs Tier 2 vs Tier 1) is defined once.
  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter(item => {
      if (isTier3 && (item.id === 'ops' || item.id === 'vault' || item.id === 'finance' || item.id === 'recorder')) return false;
      // Tier 3 is excluded above. A deptHeadOk item is therefore visible to
      // whoever remains (Tier 1 and Tier 2); execOnly stays Tier 1 only.
      if (item.deptHeadOk) return true;
      return !item.execOnly || exec;
    }),
    [isTier3, exec]
  );

  const t = {
    bg: dark ? 'bg-bgSidebar border-zinc-800' : 'bg-white border-slate-200',
    text: dark ? 'text-zinc-300' : 'text-slate-600',
    // Debossed/engraved active well. Inset shadow is the depth; the 1px
    // rim keeps the recess readable on both canvases.
    active: dark
      ? 'bg-black/40 text-white shadow-[inset_0_2px_4px_rgba(0,0,0,0.6)] border border-white/5'
      : 'bg-slate-200/80 text-slate-900 shadow-[inset_0_2px_4px_rgba(0,0,0,0.08)] border border-slate-300/60',
    hover: dark ? 'hover:bg-zinc-800/60' : 'hover:bg-black/[0.04]',
    sub: dark ? 'text-zinc-500' : 'text-slate-500',
    profile: dark ? 'border-zinc-800' : 'border-slate-200',
  };

  const toggleLabel = collapsed ? 'Open sidebar' : 'Close sidebar';
  // Wrapper only: sub-path motion lives on NavIcons. Active rest-scale keeps
  // visual weight; motion-reduce drops it. Row fill (t.active / t.hover)
  // and the focus ring remain.
  const navIconMotion = (isActive: boolean) =>
    `inline-flex shrink-0 overflow-visible origin-center${
      isActive ? ' scale-105 motion-reduce:transform-none' : ''
    }`;

  return (
    <>
    {/* Desktop: in-flow left rail. Expanded width steps on existing Tailwind
        breakpoints (md 768 / lg 1024 / xl 1280). Collapsed is a 64px icon
        rail so the main pane never overlaps it (UX-09). */}
    <nav
      aria-label="Primary"
      className={`hidden md:flex md:flex-col relative z-20 h-full min-h-0 shrink-0 border-r pb-4 pt-4 transition-[width] duration-200 ease-out motion-reduce:transition-none ${
        collapsed
          ? 'w-16 overflow-visible px-2'
          : 'w-52 lg:w-60 xl:w-[280px] overflow-visible px-3 lg:px-4'
      } ${t.bg}`}
    >
      {/* min-h matches expanded logo + subtitle so the nav stack does not
          jump up when the rail collapses. Toggle stays in the header:
          beside the lockup when expanded, stacked under the mark when collapsed. */}
      <div className="mb-4 xl:mb-5 flex min-h-[5.25rem] shrink-0 flex-col lg:min-h-[6.25rem] xl:min-h-[7.25rem]">
        <div className={`flex ${collapsed ? 'flex-col items-center gap-1' : 'items-start justify-between gap-2 px-2 lg:px-3'}`}>
          <Logo dark={dark} size="h-16 lg:h-20 xl:h-24" markOnly={collapsed} />
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={toggleLabel}
            className={`group relative shrink-0 rounded-lg p-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/80 ${t.text} ${t.hover}`}
          >
            {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
            <RailTip dark={dark}>{toggleLabel}</RailTip>
          </button>
        </div>
        <p
          className={`px-2 lg:px-3 text-[10px] font-semibold uppercase tracking-widest transition-[max-height,opacity,margin] duration-200 ease-out motion-reduce:transition-none ${
            collapsed ? 'mt-0 max-h-0 overflow-hidden opacity-0' : 'mt-1.5 max-h-6 opacity-100'
          } ${t.sub}`}
        >
          Mission Control
        </p>
      </div>

      <div className={`space-y-0.5 flex-1 min-h-0 ${collapsed ? 'overflow-visible' : 'overflow-y-auto'}`}>
        {visibleNavItems.map(item => {
          const label = (item.id === 'board' && isTier3) ? 'My Desk' : item.label;
          const isActive = currentView === item.id;
          // Stay on the current URL when already active so a board click does
          // not strip ?projectId= (Link href="/" would). Prefetch is explicit
          // so dynamic dashboard segments warm in the background on hover.
          const href = isActive ? activeHref : VIEW_HREF[item.id];
          return (
            <Link
              key={item.id}
              href={href}
              prefetch
              scroll={false}
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
              className={`group relative flex items-center w-full min-w-0 rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/80 ${
                collapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2'
              } ${isActive ? t.active : `${t.text} ${t.hover} border border-transparent`}`}
            >
              <span className={navIconMotion(isActive)}><item.icon size={16} /></span>
              {collapsed ? (
                <RailTip dark={dark}>{label}</RailTip>
              ) : (
                <span className="truncate" title={label}>{label}</span>
              )}
            </Link>
          );
        })}
      </div>

      <div className={`mt-auto shrink-0 pt-3 border-t space-y-2 ${t.profile}`}>
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowNotifications(prev => !prev)}
            aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
            className={`group relative flex items-center w-full rounded-lg text-sm ${t.text} ${t.hover} transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/80 ${
              collapsed ? 'justify-center px-2 py-2.5' : 'justify-between px-3 py-2'
            }`}
          >
            <div className={`flex items-center ${collapsed ? '' : 'gap-3'}`}>
              <span className="relative shrink-0">
                <Bell size={16} />
                {collapsed && unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-blue-600" />
                )}
              </span>
              {!collapsed && <span>Notifications</span>}
            </div>
            {!collapsed && unreadCount > 0 && (
              <span className="font-mono text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded-full font-bold">
                {unreadCount}
              </span>
            )}
            {collapsed && <RailTip dark={dark}>{unreadCount > 0 ? `Notifications (${unreadCount})` : 'Notifications'}</RailTip>}
          </button>
          
          {showNotifications && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowNotifications(false)} />
              <NotificationsPanel
                notifications={notifications}
                readIds={readIds}
                onMarkAsRead={handleMarkAsRead}
                onMarkAllAsRead={handleMarkAllAsRead}
                onOpenTask={handleOpenTaskNotification}
                onOpenChat={handleOpenChatNotification}
                live={live}
                onMarkLiveRead={handleMarkLiveRead}
                dark={dark}
                onClose={() => setShowNotifications(false)}
              />
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          role="switch"
          aria-checked={!dark}
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          className={`group relative flex items-center w-full rounded-lg text-sm ${t.text} ${t.hover} transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/80 ${
            collapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-3 px-3 py-2'
          }`}
        >
          <span className={`flex items-center ${collapsed ? '' : 'gap-3'}`}>
            {dark ? <Moon size={16} /> : <Sun size={16} />}
            {!collapsed && (dark ? 'Dark mode' : 'Light mode')}
          </span>
          {!collapsed && (
            <span
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
                dark ? 'bg-zinc-700' : 'bg-blue-600'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                  dark ? 'translate-x-1' : 'translate-x-[1.125rem]'
                }`}
              />
            </span>
          )}
          {collapsed && <RailTip dark={dark}>{dark ? 'Dark mode' : 'Light mode'}</RailTip>}
        </button>

        {collapsed ? (
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={onProfileClick}
              aria-label={`Profile, ${currentUser.name}`}
              className={`group relative flex items-center justify-center rounded-lg p-1 ${t.hover} transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/80`}
            >
              <img
                src={currentUser.avatarUrl ?? `/headshots/${currentUser.name}.png`}
                alt=""
                className="w-9 h-9 rounded-full object-cover shrink-0"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
                }}
              />
              <RailTip dark={dark}>{currentUser.name}</RailTip>
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Logout"
              className={`group relative rounded-lg p-1.5 ${t.sub} hover:text-red-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/80`}
            >
              <LogOut size={14} />
              <RailTip dark={dark}>Logout</RailTip>
            </button>
          </div>
        ) : (
        <div
          onClick={onProfileClick}
          className={`flex items-center gap-3 p-2 rounded-lg cursor-pointer ${t.hover} transition-colors`}
        >
          <img
            src={currentUser.avatarUrl ?? `/headshots/${currentUser.name}.png`}
            alt={currentUser.name}
            className="w-9 h-9 rounded-full object-cover shrink-0"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
            }}
          />
          <div className="flex-1 min-w-0">
            <div className={`text-sm font-semibold truncate ${dark ? 'text-white' : 'text-zinc-900'}`}>
              {currentUser.name}
              {currentUser.isDeptHead && (
                <span className="text-cyan-400 text-[10px] ml-1">— DEPT HEAD</span>
              )}
            </div>
            <div className={`text-[10px] truncate ${t.sub}`}>{currentUser.department || 'Unassigned'}</div>
          </div>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onLogout(); }}
            className={`p-1 ${t.sub} hover:text-red-400 transition-colors`}
            aria-label="Logout"
          >
            <LogOut size={14} />
          </button>
        </div>
        )}
      </div>
    </nav>

    {/* Mobile: fixed bottom tab bar, core routes only. Account controls
        (notifications/theme/profile/logout) stay desktop-only — this
        task's scope is core navigation, not a full mobile account menu. */}
    <nav className={`flex md:hidden fixed bottom-0 left-0 right-0 z-40 border-t overflow-x-auto ${t.bg}`}>
      {visibleNavItems.map(item => {
        const label = (item.id === 'board' && isTier3) ? 'My Desk' : item.label;
        const isActive = currentView === item.id;
        const href = isActive ? activeHref : VIEW_HREF[item.id];
        return (
          <Link
            key={item.id}
            href={href}
            prefetch
            scroll={false}
            title={label}
            aria-current={isActive ? 'page' : undefined}
            className={`group flex-1 min-w-[4.5rem] flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium transition-colors ${
              isActive ? t.active : `${t.text} ${t.hover} border border-transparent`
            }`}
          >
            <span className={navIconMotion(isActive)}><item.icon size={18} /></span>
            <span className="truncate max-w-full px-1">{label}</span>
          </Link>
        );
      })}
    </nav>
    </>
  );
}
