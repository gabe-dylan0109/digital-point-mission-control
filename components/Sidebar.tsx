'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import {
  fetchNotifications, markNotificationRead, markAllNotificationsRead,
  type NotificationRow,
} from '../app/actions/notification.actions';
import type { User, ViewId, Task } from '../lib/types';
import { isExecutive, selectNotifications, tierAsString, type AuditLogEntry } from '../lib/data';
import {
  LayoutGrid, Package, Calendar, MessageSquare, Lock, Sun, Moon, LogOut, Layers, Bell, DollarSign
} from 'lucide-react';
import Logo from './Logo';
import NotificationsPanel from './NotificationsPanel';

interface SidebarProps {
  currentView: ViewId;
  setCurrentView: (v: ViewId) => void;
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
  { id: 'board', label: 'Mission Board', icon: LayoutGrid },
  { id: 'ops', label: 'Department Ops', icon: Layers },
  { id: 'armory', label: 'The Armory', icon: Package },
  { id: 'timeline', label: 'Timeline / Calendar', icon: Calendar },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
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
  { id: 'finance', label: 'Financial Ledger', icon: DollarSign, deptHeadOk: true },
  { id: 'vault', label: 'Executive Vault', icon: Lock, execOnly: true },
];

export default function Sidebar({
  currentView, setCurrentView, currentUser, dark, onToggleTheme, onLogout, onProfileClick, tasks, auditLog
}: SidebarProps) {
  const exec = isExecutive(currentUser);

  // Notification states
  const [showNotifications, setShowNotifications] = useState(false);
  const [readIds, setReadIds] = useState<string[]>([]);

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
              url: `/?chatId=${row.thread_id}`,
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

  // Global online/offline. Tracked here so presence survives leaving Messages.
  useEffect(() => {
    if (!currentUser.id) return;

    const channel = supabase.channel('global-presence', {
      config: { presence: { key: currentUser.id } },
    });

    channel.subscribe(status => {
      if (status === 'SUBSCRIBED') {
        void channel.track({ user_id: currentUser.id });
      }
    });

    return () => {
      void channel.untrack();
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
      if (isTier3 && (item.id === 'ops' || item.id === 'vault' || item.id === 'finance')) return false;
      // Tier 3 is excluded above. A deptHeadOk item is therefore visible to
      // whoever remains (Tier 1 and Tier 2); execOnly stays Tier 1 only.
      if (item.deptHeadOk) return true;
      return !item.execOnly || exec;
    }),
    [isTier3, exec]
  );

  const t = {
    bg: dark ? 'bg-bgSidebar border-zinc-800' : 'bg-bgOffWhite border-zinc-400',
    text: dark ? 'text-zinc-300' : 'text-zinc-600',
    // Industrial concrete swap: bg-zinc-200 sat almost flush against the old
    // near-white bgOffWhite, but now that bgOffWhite IS a zinc-200-family
    // concrete tone, the active nav item needs a darker fill (zinc-400) to
    // stay visible against its own sidebar background.
    active: dark ? 'bg-zinc-800 text-white' : 'bg-zinc-400 text-zinc-900',
    hover: dark ? 'hover:bg-zinc-800/60' : 'hover:bg-zinc-300',
    sub: dark ? 'text-zinc-500' : 'text-zinc-600',
    profile: dark ? 'border-zinc-800' : 'border-zinc-400',
  };

  return (
    <>
    {/* Desktop: permanent left-side vertical nav, unchanged below md. */}
    <nav className={`hidden md:flex w-[280px] border-r md:flex-col px-4 pb-4 pt-4 shrink-0 ${t.bg}`}>
      {/* ── BRAND BLOCK ────────────────────────────────────────────────────
          Left-aligned and compact, replacing a centred h-24 mark.

          px-3 is not arbitrary: the nav buttons below carry px-3 on their own
          className, so the brand's left edge now sits on the SAME optical axis
          as every nav label. It was previously px-6, which put the logo 12px
          further in than the items beneath it — the misalignment that made the
          header read as floating rather than as part of the rail.

          items-start replaces justify-center. The wrapper is a flex COLUMN, so
          items-* controls the cross (horizontal) axis — this is what actually
          left-aligns the mark; text-left would not, since the child is an
          <Image>, not text.

          SIZING — the asset is SQUARE (8334x8334, measured), not a wide
          wordmark. Height therefore sets width too, and "DIGITAL POINT" is
          text rendered INSIDE that square, so it scales with the tile rather
          than filling it. h-12 put the whole lockup in a 48px box and the
          wordmark became unreadable — it read as a favicon.
          
          h-24 (96px) is the known-legible size this header shipped with before
          the alignment pass; only the centring was ever the problem, not the
          scale. It also still clears the rail's usable width comfortably:
          280px - 32px nav padding - 24px brand padding = 224px available.
          
          Render size only. The asset is untouched — Logo resolves the same two
          PNGs, and no replacement was created. */}
      <div className="mb-5 flex flex-col items-start px-3">
        <Logo dark={dark} size="h-24" />
        <p className={`mt-1.5 text-[10px] font-semibold uppercase tracking-widest ${t.sub}`}>
          Mission Control
        </p>
      </div>

      <div className="space-y-0.5 flex-1">
        {visibleNavItems.map(item => {
          const label = (item.id === 'board' && isTier3) ? 'My Desk' : item.label;
          return (
            <button
              key={item.id}
              onClick={() => setCurrentView(item.id)}
              className={`flex items-center gap-3 w-full px-3 py-2 rounded-lg text-sm transition-colors ${
                currentView === item.id ? t.active : `${t.text} ${t.hover}`
              }`}
            >
              <item.icon size={16} />
              {label}
            </button>
          );
        })}
      </div>

      <div className={`mt-auto pt-3 border-t space-y-2 ${t.profile}`}>
        <div className="relative">
          <button
            onClick={() => setShowNotifications(prev => !prev)}
            className={`flex items-center justify-between w-full px-3 py-2 rounded-lg text-sm ${t.text} ${t.hover} transition-colors`}
          >
            <div className="flex items-center gap-3">
              <Bell size={16} />
              <span>Notifications</span>
            </div>
            {unreadCount > 0 && (
              <span className="font-mono text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded-full font-bold">
                {unreadCount}
              </span>
            )}
          </button>
          
          {showNotifications && (
            <>
              {/* Click-outside governor: an invisible full-viewport
                  backdrop behind the panel. NotificationsPanel itself is
                  z-50 (see its own className), above this z-40 layer, so
                  clicks on the panel are caught by the panel and never
                  reach this backdrop — only clicks on the rest of the
                  app do. Same pattern this app already uses for its other
                  overlays (TaskPanel, ProfileModal, etc). */}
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

        {/* Theme switch. Previously a static <Sun /> + the literal text
            "Light mode" in BOTH states, so it named neither the current theme
            nor the one it would switch to. Icon and label now derive from
            `dark`, and the track animates so the control reads as a switch
            rather than a link.
            role="switch" + aria-checked so assistive tech reports state; the
            visual track alone conveys nothing to a screen reader. */}
        <button
          type="button"
          onClick={onToggleTheme}
          role="switch"
          aria-checked={!dark}
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          className={`flex items-center justify-between gap-3 w-full px-3 py-2 rounded-lg text-sm ${t.text} ${t.hover} transition-colors`}
        >
          <span className="flex items-center gap-3">
            {dark ? <Moon size={16} /> : <Sun size={16} />}
            {dark ? 'Dark mode' : 'Light mode'}
          </span>

          {/* Track + knob. `dark` is the app's default, so the switch reads as
              OFF in dark and ON in light — matching aria-checked={!dark}. */}
          <span
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
              dark ? 'bg-zinc-700' : 'bg-amber-400'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                dark ? 'translate-x-1' : 'translate-x-[1.125rem]'
              }`}
            />
          </span>
        </button>

        <div
          onClick={onProfileClick}
          className={`flex items-center gap-3 p-2 rounded-lg cursor-pointer ${t.hover} transition-colors`}
        >
          <img
            src={currentUser.avatarUrl ?? `/headshots/${currentUser.name}.png`}
            alt={currentUser.name}
            className="w-9 h-9 rounded-full object-cover shrink-0"
            onError={(e) => {
              // Stop the loop — replace broken src with a transparent pixel.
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
            {/* Department only. `currentUser.role` is built in app/page.tsx as
                'Tier N · Department', and rendering the rank beside every
                operator's name turns the nav rail into a standing hierarchy
                notice. The department is the operationally useful half.

                currentUser.role is left INTACT rather than reshaped at source:
                DashboardShell's audit entry for a blocked view mount records it
                verbatim, and tier is exactly what a security log should carry.
                This is a presentation change in one widget, not a data change. */}
            <div className={`text-[10px] truncate ${t.sub}`}>{currentUser.department || 'Unassigned'}</div>
          </div>
          <button
            onClick={(e) => { e.stopPropagation(); onLogout(); }}
            className={`p-1 ${t.sub} hover:text-red-400 transition-colors`}
            aria-label="Logout"
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </nav>

    {/* Mobile: fixed bottom tab bar, core routes only. Account controls
        (notifications/theme/profile/logout) stay desktop-only — this
        task's scope is core navigation, not a full mobile account menu. */}
    <nav className={`flex md:hidden fixed bottom-0 left-0 right-0 z-40 border-t ${t.bg}`}>
      {visibleNavItems.map(item => {
        const label = (item.id === 'board' && isTier3) ? 'My Desk' : item.label;
        return (
          <button
            key={item.id}
            onClick={() => setCurrentView(item.id)}
            className={`flex-1 flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium transition-colors ${
              currentView === item.id ? t.active : `${t.text} ${t.hover}`
            }`}
          >
            <item.icon size={18} />
            <span className="truncate max-w-full px-1">{label}</span>
          </button>
        );
      })}
    </nav>
    </>
  );
}
