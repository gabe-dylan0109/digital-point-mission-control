'use client';

import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useTransition, type ElementType } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import type { User, DMThread, DMMessage, DMProfile, Task } from '../lib/types';
import { isExecutive, selectVisibleTasks } from '../lib/data';
import { createBrowserClient } from '@supabase/ssr';
import {
  fetchThreads, sendDM, markThreadRead, fetchMessageableProfiles, createGroupThread,
  openOrCreateThread as openOrCreateThreadAction, fetchOlderMessages,
} from '../app/actions/dm.actions';
import { getSignedStorageUrls } from '../app/actions/armory.actions';
import { Search, Filter, Info, Plus, Smile, ArrowUp, MessageSquarePlus, X, Check, CheckCheck, AlertCircle, Users, Paperclip, Download, FileText, FileSpreadsheet, Archive, File } from 'lucide-react';
import { usePresence } from './providers/PresenceProvider';
import OptimizedAvatar from './OptimizedAvatar';
import {
  ATTACHMENT_ACCEPT, ATTACHMENT_IMAGE_ACCEPT, validateAttachmentFile,
  buildOwnedScopedPath, filenameFromStoragePath, isImageAttachment,
} from '../lib/storage-upload';

// ─── Display helpers ──────────────────────────────────────────────────────────

const DEPT_COLORS: Record<string, string> = {
  'Executive Ops': 'bg-blue-500',
  'Software':      'bg-cyan-400',
  'Design':        'bg-purple-400',
  'Data':          'bg-emerald-400',
  'Comms & PR':    'bg-rose-400',
};

// PRESENCE and STATUS_DOT DELETED (audit finding W-1).
//
// PRESENCE was a static map keyed by mock slug ids ('u-dylan'). Participants
// come from public.profiles, so every lookup was made with a real UUID, missed,
// and fell through `?? 'offline'` — meaning the dot reported EVERY colleague as
// offline permanently, including whoever was actively typing. That is worse
// than no indicator: a wrong signal is read as a true one.
//
// No replacement dot is rendered. Presence needs a real source (Supabase
// Realtime presence on a shared channel); until that exists, the honest UI is
// the absence of a claim. STATUS_DOT went with it — its only purpose was
// colouring these dots, so it was orphaned by the removal.

function isOptimisticId(id: string): boolean {
  return id.startsWith('temp-');
}

const TYPING_DEBOUNCE_MS = 400;
const TYPING_IDLE_MS = 2000;

function TypingBubble() {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border bg-blue-500/10 text-blue-400 border-blue-500/20 px-2.5 py-[5px]"
      aria-label="Typing"
    >
      <span className="dp-typing-dot" />
      <span className="dp-typing-dot" />
      <span className="dp-typing-dot" />
    </span>
  );
}

function threadSnippet(msg: DMMessage | undefined): string {
  if (!msg) return 'New Conversation';
  const body = msg.body.trim();
  const path = msg.attachmentPath;
  if (path) {
    if (isImageAttachment(path)) {
      return '📷 Photo';
    }
    const name = filenameFromStoragePath(path);
    return name ? `📎 ${name}` : '📄 Document';
  }
  return body || 'New Conversation';
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

/** True when at least one other participant's last_read_at is at or after this send. */
function isReadByRecipient(
  createdAt: string,
  participants: { userId: string; lastReadAt: string | null }[],
  viewerId: string,
): boolean {
  return participants.some(
    p => p.userId !== viewerId && p.lastReadAt !== null && p.lastReadAt >= createdAt,
  );
}

/**
 * Renders a photo avatar when avatarUrl is present; falls back to
 * dept-colour initials.
 *
 * Typed against the narrow DM identity shape rather than the full `User`:
 * participants now come from public.profiles, which has no role/tier/color/
 * email columns. Requiring `User` here would have forced fabricating those
 * fields just to satisfy the prop.
 */
function AvatarOrImg({
  user,
  size = 'md',
}: {
  user: { name: string; initials: string; department: string; avatarUrl?: string | null };
  size?: 'sm' | 'md' | 'lg';
}) {
  const dim = size === 'sm' ? 'w-10 h-10 text-sm' : size === 'lg' ? 'w-12 h-12 text-base' : 'w-11 h-11 text-sm';
  const px = size === 'sm' ? 40 : size === 'lg' ? 48 : 44;
  if (user.avatarUrl) {
    return (
      <OptimizedAvatar
        src={user.avatarUrl}
        alt={user.name}
        size={px}
        className={`${dim} rounded-full object-cover`}
        fallback={
          <div
            className={`${dim} rounded-full ${
              DEPT_COLORS[user.department] ?? 'bg-zinc-600'
            } flex items-center justify-center font-semibold text-white`}
          >
            {user.initials}
          </div>
        }
      />
    );
  }
  return (
    <div
      className={`${dim} rounded-full ${
        DEPT_COLORS[user.department] ?? 'bg-zinc-600'
      } flex items-center justify-center font-semibold text-white`}
    >
      {user.initials}
    </div>
  );
}

function fileKindFromName(name: string): {
  ext: string;
  format: string;
  Icon: ElementType;
  badge: string;
} {
  const raw = (name.split('.').pop() ?? '').toLowerCase();
  const ext = raw ? `.${raw}` : 'file';
  switch (raw) {
    case 'pdf':
      return { ext, format: 'PDF document', Icon: FileText, badge: 'bg-rose-500/15 text-rose-400' };
    case 'doc':
    case 'docx':
      return { ext, format: 'Word document', Icon: FileText, badge: 'bg-blue-500/15 text-blue-400' };
    case 'xls':
    case 'xlsx':
    case 'csv':
      return { ext, format: raw === 'csv' ? 'CSV spreadsheet' : 'Excel spreadsheet', Icon: FileSpreadsheet, badge: 'bg-emerald-500/15 text-emerald-400' };
    case 'ppt':
    case 'pptx':
      return { ext, format: 'PowerPoint', Icon: FileText, badge: 'bg-orange-500/15 text-orange-400' };
    case 'zip':
      return { ext, format: 'ZIP archive', Icon: Archive, badge: 'bg-amber-500/15 text-amber-400' };
    case 'txt':
      return { ext, format: 'Plain text', Icon: FileText, badge: 'bg-zinc-500/20 text-zinc-400' };
    default:
      return { ext, format: raw ? `${raw.toUpperCase()} file` : 'File', Icon: File, badge: 'bg-zinc-500/20 text-zinc-400' };
  }
}

function downloadHref(url: string): string {
  return url + (url.includes('?') ? '&' : '?') + 'download=';
}

function AttachmentBlock({
  path,
  url,
  isMe,
  dark = true,
}: {
  path?: string | null;
  url?: string | null;
  isMe: boolean;
  dark?: boolean;
}) {
  if (!path && !url) return null;
  const name = filenameFromStoragePath(path || 'file');
  const href = url || undefined;
  const image = isImageAttachment(path || url || '');

  // ── Inline visual media — unchanged preview path ────────────────────────
  if (image) {
    if (href) {
      return (
        <a href={href} target="_blank" rel="noopener noreferrer" className="relative mb-2 block h-48 max-w-full overflow-hidden rounded-xl -mx-1">
          <Image
            src={href}
            alt={name}
            fill
            sizes="(max-width: 768px) 100vw, 24rem"
            className="object-cover"
          />
        </a>
      );
    }
    return <p className="text-xs opacity-70 mb-1">{name}</p>;
  }

  // ── Documents — Rich File Card (Humanist Depth) ─────────────────────────
  const { ext, format, Icon, badge } = fileKindFromName(name);
  const ready = Boolean(href);

  const card = (
    <div
      className={`flex items-center gap-3 w-[min(100%,17.5rem)] rounded-2xl border px-3 py-2.5 transition-all duration-150 ${
        isMe
          ? 'bg-white border-white/40 text-zinc-900 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.55)]'
          : dark
            ? 'bg-zinc-900/90 border-zinc-700/70 text-zinc-100 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.65)]'
            : 'bg-white border-zinc-200 text-zinc-900 shadow-[0_8px_24px_-12px_rgba(24,24,27,0.28)]'
      } ${ready ? 'hover:-translate-y-px' : 'opacity-70'}`}
    >
      <div
        className={`h-10 w-10 rounded-xl grid place-items-center shrink-0 ${
          isMe ? 'bg-zinc-100 text-zinc-600' : dark ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-100 text-zinc-600'
        }`}
      >
        <Icon size={18} strokeWidth={1.75} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold leading-snug truncate">{name}</p>
        <div className="mt-1 flex items-center gap-1.5 min-w-0">
          <span className={`shrink-0 rounded-md px-1.5 py-px text-[9px] font-bold uppercase tracking-wider ${badge}`}>
            {ext}
          </span>
          <span className={`truncate text-[11px] ${isMe ? 'text-zinc-500' : dark ? 'text-zinc-500' : 'text-zinc-500'}`}>
            {ready ? format : 'Preparing link…'}
          </span>
        </div>
      </div>
      <span
        className={`h-8 w-8 rounded-xl grid place-items-center shrink-0 ${
          isMe
            ? 'bg-zinc-900 text-white'
            : dark
              ? 'bg-zinc-100 text-zinc-900'
              : 'bg-zinc-900 text-white'
        }`}
        aria-hidden="true"
      >
        <Download size={14} strokeWidth={2.25} />
      </span>
    </div>
  );

  if (!href) {
    return <div className="mb-2">{card}</div>;
  }

  return (
    <a
      href={downloadHref(href)}
      target="_blank"
      rel="noopener noreferrer"
      className="block mb-2 no-underline outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 rounded-2xl"
      aria-label={`Download ${name}`}
    >
      {card}
    </a>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

interface MessagesViewProps {
  user: User;
  // dmThreads / setDmThreads removed: threads are fetched from the database
  // by this component and kept live over a WebSocket, so there is no longer
  // any conversation state for the shell to own or hand down.
  dark: boolean;
  tasks: Task[];
}

export default function MessagesView({ user, dark, tasks }: MessagesViewProps) {
  const searchParams = useSearchParams();
  // DB-backed. Threads arrive from fetchThreads() already scoped to this user
  // by RLS and ordered by dm_threads.updated_at, so the previous
  // client-side participant filter and last-message sort are gone — they were
  // reimplementing in the browser what the database now guarantees.
  const [dmThreads, setDmThreads] = useState<DMThread[]>([]);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const myThreads = dmThreads;

  // Live identity roster — see fetchMessageableProfiles for why this cannot
  // come from lib/data.ts any more.
  const [profiles, setProfiles] = useState<DMProfile[]>([]);
  /**
   * DP-FIND-90 — FOUR-STATE DISCIPLINE.
   *
   * `profiles` starts as [], so `profiles.length === 0` was true during the
   * fetch as well as after an empty result. The New Chat panel therefore
   * flashed "No users available to message." on every open before the roster
   * arrived — a false empty state asserting the company has no staff.
   *
   * `null` means "not resolved yet" and is distinguishable from an empty
   * array, which is what makes loading/empty separable at all.
   */
  const [profilesLoading, setProfilesLoading] = useState(true);
  const [profilesError, setProfilesError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // ── Group creation state ─────────────────────────────────────────────
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupSelection, setGroupSelection] = useState<Set<string>>(new Set());
  /** Optional title. Only offered — and only sent — for multi-person threads. */
  const [groupName, setGroupName] = useState('');
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ),
    []
  );

  const loadThreads = useCallback(async () => {
    const result = await fetchThreads();
    startTransition(() => {
      if ('error' in result) {
        setThreadsError(result.error);
        return;
      }
      setThreadsError(null);
      setDmThreads(result);
    });
  }, []);

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    let cancelled = false;
    setProfilesLoading(true);
    fetchMessageableProfiles()
      .then(result => {
        if (cancelled) return;
        startTransition(() => {
          if ('error' in result) { setProfilesError(result.error); setProfiles([]); }
          else { setProfilesError(null); setProfiles(result); }
        });
      })
      .catch(err => {
        if (cancelled) return;
        console.error('[MessagesView] fetchMessageableProfiles threw:', err);
        setProfilesError('Personnel could not be loaded.');
        setProfiles([]);
      })
      // Cleared on BOTH paths — leaving it set on error would pin a spinner
      // that never resolves.
      .finally(() => { if (!cancelled) setProfilesLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const handleCreateGroup = async () => {
    setGroupError(null);
    setIsCreatingGroup(true);
    const result = await createGroupThread(Array.from(groupSelection), groupName);
    setIsCreatingGroup(false);

    if ('error' in result) {
      setGroupError(result.error);
      return;
    }
    // Cleared only on confirmed success, so a rejected group keeps the
    // user's selections for another attempt.
    setShowGroupModal(false);
    setGroupSelection(new Set());
    setGroupName('');
    await loadThreads();
    setActiveThreadId(result.threadId);
  };

  const toggleGroupMember = (id: string) => {
    setGroupSelection(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const [activeThreadId, setActiveThreadId]   = useState<string | null>(null);
  const [inputText, setInputText]             = useState('');
  const [filter, setFilter]                   = useState<'All' | 'Unread' | 'Mentions'>('All');
  const [isComposing, setIsComposing]         = useState(false);
  const [searchQuery, setSearchQuery]         = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const scrollAnchorRef = useRef<{ height: number; top: number } | null>(null);
  const loadingOlderRef = useRef(false);
  const prevScrollThreadIdRef = useRef<string | null>(null);
  const prevScrollLastIdRef = useRef<string | undefined>(undefined);
  const historyEnabledRef = useRef(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const activeThreadIdRef = useRef<string | null>(null);
  activeThreadIdRef.current = activeThreadId;
  const typingBroadcastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingIdleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingSentRef = useRef(false);
  const { onlineUserIds, typingByUser, setTyping } = usePresence();

  const markRead = useCallback(async (threadId: string) => {
    if (!threadId) return;
    const now = new Date().toISOString();
    // Optimistic: badge and self-receipt update on this paint, before the
    // write round-trip. Failure re-syncs from fetchThreads rather than
    // leaving a cleared indicator that the database never accepted.
    setDmThreads(prev => prev.map(t => {
      if (t.threadId !== threadId) return t;
      return {
        ...t,
        unread: 0,
        participants: t.participants.map(p =>
          p.userId === user.id ? { ...p, lastReadAt: now } : p
        ),
      };
    }));
    window.dispatchEvent(new CustomEvent('dp:thread-read', { detail: { threadId } }));
    const result = await markThreadRead(threadId);
    if (result && 'error' in result) {
      console.error('[MessagesView] markThreadRead failed:', result.error);
      await loadThreads();
    }
  }, [user.id, loadThreads]);

  // Sprint 10 state
  const [showIdentityPopover, setShowIdentityPopover] = useState(false);
  const [showThreadDrawer, setShowThreadDrawer]       = useState(false);
  const [isMuted, setIsMuted]                         = useState(false);
  const [showEmojiPicker, setShowEmojiPicker]         = useState(false);
  const [showAttachMenu, setShowAttachMenu]           = useState(false);
  const [pendingFile, setPendingFile]                 = useState<File | null>(null);
  const [attachError, setAttachError]                 = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  // sentToArmory removed with the Shared Assets mock — it tracked which of
  // four hardcoded fake files had been "sent" to a repository it never wrote
  // to. Orphaned by that deletion.

  // Close floating popovers on thread switch
  useEffect(() => {
    setShowIdentityPopover(false);
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    setPendingFile(null);
    setAttachError(null);
  }, [activeThreadId]);

  // Auto-select first thread on mount / after compose closes
  useEffect(() => {
    if (!isComposing && !activeThreadId && myThreads.length > 0) {
      setActiveThreadId(myThreads[0].threadId);
    }
  }, [isComposing, activeThreadId, myThreads]);

  // ── DM NOTIFICATION DEEP LINK ───────────────────────────────────────────
  // Sidebar switches the view and dispatches 'dp:open-thread'; this opens the
  // conversation. Mirrors the 'dp:open-task' contract the board already uses.
  //
  // The listener is registered unconditionally rather than gated on the thread
  // list having loaded: the event fires the moment the view switches, which is
  // typically BEFORE fetchThreads resolves. setActiveThreadId is safe to call
  // with an id not yet present — the auto-select effect above only fires when
  // activeThreadId is null, so setting it here also suppresses the fallback
  // that would otherwise snap the operator to the newest thread instead.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ threadId?: string }>).detail;
      if (detail?.threadId) {
        setIsComposing(false);
        setActiveThreadId(detail.threadId);
        void markRead(detail.threadId);
      }
    };
    window.addEventListener('dp:open-thread', handler);
    // Cleanup is required for the same reason as the Realtime channel: without
    // it every remount stacks another listener and one click opens N threads.
    return () => window.removeEventListener('dp:open-thread', handler);
  }, [markRead]);

  useEffect(() => {
    const chatId = searchParams.get('chatId');
    if (!chatId) return;
    setIsComposing(false);
    setActiveThreadId(chatId);
    void markRead(chatId);
  }, [searchParams, markRead]);

  // Scroll to the latest message. Do NOT key on count — prepending history
  // would snap the viewport down. Thread switches pin instantly (auto) in
  // useLayoutEffect so the first paint is already at the bottom; new sends
  // and realtime arrivals follow with smooth. historyEnabledRef stays false
  // until that pin, so the top sentinel cannot load older pages while the
  // viewport is still at "Beginning of conversation".
  const activeLastMessageId = dmThreads.find(t => t.threadId === activeThreadId)?.messages.at(-1)?.id;
  const threadBatchReady = dmThreads.some(t => t.threadId === activeThreadId);
  const activePeerId = dmThreads
    .find(t => t.threadId === activeThreadId)
    ?.participantIds.find(id => id !== user.id);
  // The chat column only mounts when the peer profile exists (`otherUser`).
  // Wait for that so we pin after the list is in the DOM, not on an empty tree.
  const paneCanMount = Boolean(activePeerId && profiles.some(p => p.id === activePeerId));

  const pinMessagesToEnd = useCallback((behavior: ScrollBehavior) => {
    const container = messagesContainerRef.current;
    const end = messagesEndRef.current;
    if (behavior === 'auto' && container) {
      container.scrollTop = container.scrollHeight;
    }
    end?.scrollIntoView({ behavior, block: 'end', inline: 'nearest' });
  }, []);

  useLayoutEffect(() => {
    if (!activeThreadId) {
      prevScrollThreadIdRef.current = null;
      historyEnabledRef.current = false;
      return;
    }
    if (loadingOlderRef.current) return;
    // Wait until fetchThreads has this thread AND the message list is mounted.
    // Pinning earlier would mark the thread as done while the viewport is still
    // empty, then skip the real pin when the batch renders.
    if (!threadBatchReady || !paneCanMount) return;
    if (!messagesContainerRef.current && !messagesEndRef.current) return;
    if (prevScrollThreadIdRef.current === activeThreadId) return;
    prevScrollThreadIdRef.current = activeThreadId;
    prevScrollLastIdRef.current = activeLastMessageId;
    pinMessagesToEnd('auto');
    historyEnabledRef.current = true;
  }, [activeThreadId, activeLastMessageId, threadBatchReady, paneCanMount, pinMessagesToEnd]);

  useEffect(() => {
    if (!activeThreadId || loadingOlderRef.current) return;
    if (prevScrollThreadIdRef.current !== activeThreadId) return;
    if (prevScrollLastIdRef.current === activeLastMessageId) return;
    prevScrollLastIdRef.current = activeLastMessageId;
    if (!activeLastMessageId) return;
    pinMessagesToEnd('smooth');
  }, [activeThreadId, activeLastMessageId, pinMessagesToEnd]);

  // Advance the read marker whenever a message lands in the OPEN thread —
  // not only on click. Without this, a message arriving over the WebSocket
  // while the recipient is already looking at the conversation would stay
  // "unread" forever, and the sender's receipt would never appear.
  //
  // Keyed on last message id, not count: prepending history must not
  // retrigger a write, and lastReadAt patches must not loop.
  useEffect(() => {
    if (!activeThreadId || !activeLastMessageId) return;
    void markRead(activeThreadId);
  }, [activeThreadId, activeLastMessageId, markRead]);

  // ── Derived state ────────────────────────────────────────────────────────

  /** Live roster from public.profiles. Single source for every
   *  participant-identity lookup in this file. */
  const messageableUsers = profiles;

  /** Fast id -> profile lookup, used by the group header and read receipts. */
  const profileById = useMemo(
    () => new Map(profiles.map(p => [p.id, p])),
    [profiles]
  );


  const filteredThreads = myThreads.filter(t => {
    if (filter === 'Unread')   return t.unread > 0;
    if (filter === 'Mentions') return t.messages.some(m => m.body.includes('@'));
    if (searchQuery) {
      const other = messageableUsers.find(u => t.participantIds.includes(u.id) && u.id !== user.id);
      return other?.name.toLowerCase().includes(searchQuery.toLowerCase());
    }
    return true;
  });

  const activeThread = myThreads.find(t => t.threadId === activeThreadId) ?? null;
  const otherUserId  = activeThread?.participantIds.find(id => id !== user.id) ?? null;
  const otherUser    = messageableUsers.find(u => u.id === otherUserId) ?? null;

  /** Members of the active thread other than the viewer. */
  const activeOthers = useMemo(
    () => (activeThread?.participantIds ?? []).filter(id => id !== user.id),
    [activeThread, user.id]
  );

  /** Comma-separated member names for a group thread header. */
  const groupTitle = useMemo(
    () => activeOthers.map(id => profileById.get(id)?.name ?? 'Unknown').join(', '),
    [activeOthers, profileById]
  );

  const typingLabel = useMemo(() => {
    if (!activeThreadId) return null;
    const ids = Array.from(typingByUser.entries())
      .filter(([, threadId]) => threadId === activeThreadId)
      .map(([id]) => id);
    if (ids.length === 0) return null;
    const names = ids
      .map(id => profileById.get(id)?.name)
      .filter((n): n is string => Boolean(n));
    if (names.length === 0) return 'Someone is typing…';
    if (names.length === 1) return `${names[0]} is typing…`;
    if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
    return 'Several people are typing…';
  }, [typingByUser, activeThreadId, profileById]);

  const otherIsOnline = !!(otherUser && onlineUserIds.has(otherUser.id));

  const loadOlderMessages = useCallback(async () => {
    if (!activeThreadId || loadingOlderRef.current) return;
    const thread = dmThreads.find(t => t.threadId === activeThreadId);
    if (!thread?.hasMoreHistory) return;
    const oldest = thread.messages.find(m => !isOptimisticId(m.id));
    if (!oldest) return;

    const container = messagesContainerRef.current;
    if (container) {
      scrollAnchorRef.current = { height: container.scrollHeight, top: container.scrollTop };
    }

    loadingOlderRef.current = true;
    setLoadingOlder(true);
    const result = await fetchOlderMessages(activeThreadId, oldest.createdAt);
    if ('error' in result) {
      scrollAnchorRef.current = null;
      loadingOlderRef.current = false;
      setLoadingOlder(false);
      return;
    }

    setDmThreads(prev => prev.map(t => {
      if (t.threadId !== activeThreadId) return t;
      const seen = new Set(t.messages.map(m => m.id));
      const older = result.messages.filter(m => !seen.has(m.id));
      if (older.length === 0) {
        return { ...t, hasMoreHistory: result.hasMore };
      }
      return {
        ...t,
        messages: [...older, ...t.messages],
        hasMoreHistory: result.hasMore,
      };
    }));
    setHistoryTick(n => n + 1);
    loadingOlderRef.current = false;
    setLoadingOlder(false);
  }, [activeThreadId, dmThreads]);

  useLayoutEffect(() => {
    const anchor = scrollAnchorRef.current;
    const el = messagesContainerRef.current;
    if (!anchor || !el) return;
    el.scrollTop = anchor.top + (el.scrollHeight - anchor.height);
    scrollAnchorRef.current = null;
  }, [historyTick]);

  useEffect(() => {
    const root = messagesContainerRef.current;
    const sentinel = topSentinelRef.current;
    if (!root || !sentinel || !activeThreadId) return;
    if (!activeThread?.hasMoreHistory) return;

    const observer = new IntersectionObserver(
      entries => {
        if (!historyEnabledRef.current) return;
        if (entries[0]?.isIntersecting) void loadOlderMessages();
      },
      { root, rootMargin: '120px 0px 0px 0px', threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [activeThreadId, activeThread?.hasMoreHistory, loadOlderMessages]);

  // ── Actions ──────────────────────────────────────────────────────────────

  // ── Realtime: live INSERTs on dm_messages (all of this viewer's threads)
  // ────────────────────────────────────────────────────────────────────────
  // No thread_id filter: a message into a background conversation must still
  // update the sidebar snippet, unread badge, and sort. RLS on dm_messages
  // is the security boundary — the client never sees a thread it is not in.
  // Unknown thread_ids (not yet in local state) are ignored rather than
  // fabricating a conversation row.
  useEffect(() => {
    if (!user.id) return;

    const channel = supabase
      .channel(`dm-inbox-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'dm_messages',
        },
        payload => {
          const row = payload.new as {
            id: string; thread_id: string; sender_id: string; content: string; created_at: string;
            attachment_url?: string | null;
          };
          const incoming: DMMessage = {
            id: row.id,
            threadId: row.thread_id,
            authorId: row.sender_id,
            body: row.content,
            createdAt: row.created_at,
            attachmentPath: row.attachment_url ?? null,
          };

          if (incoming.attachmentPath) {
            void getSignedStorageUrls('message_attachments', [incoming.attachmentPath]).then(map => {
              const signed = incoming.attachmentPath ? map[incoming.attachmentPath] : undefined;
              if (!signed) return;
              setDmThreads(prev => prev.map(t => {
                if (t.threadId !== incoming.threadId) return t;
                return {
                  ...t,
                  messages: t.messages.map(m =>
                    m.id === incoming.id || m.attachmentPath === incoming.attachmentPath
                      ? { ...m, attachmentUrl: signed }
                      : m
                  ),
                };
              }));
            });
          }

          setDmThreads(prev => {
            const existing = prev.find(t => t.threadId === incoming.threadId);
            if (!existing) return prev;
            if (existing.messages.some(m => m.id === incoming.id)) return prev;

            const isActive = incoming.threadId === activeThreadIdRef.current;
            const withoutOptimistic = existing.messages.filter(m =>
              !(isOptimisticId(m.id) && m.status !== 'error' && m.authorId === incoming.authorId && m.body === incoming.body)
            );
            const unread = isActive
              ? 0
              : incoming.authorId === user.id
                ? existing.unread
                : existing.unread + 1;
            const updated = {
              ...existing,
              messages: [...withoutOptimistic, incoming],
              unread,
            };
            return [updated, ...prev.filter(t => t.threadId !== incoming.threadId)];
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, user.id]);

  // Typing rides on global-presence via PresenceProvider.setTyping.
  const stopTyping = useCallback(() => {
    if (typingBroadcastTimer.current) {
      clearTimeout(typingBroadcastTimer.current);
      typingBroadcastTimer.current = null;
    }
    if (typingIdleTimer.current) {
      clearTimeout(typingIdleTimer.current);
      typingIdleTimer.current = null;
    }
    typingSentRef.current = false;
    setTyping(null);
  }, [setTyping]);

  const onComposerChange = (value: string) => {
    setInputText(value);
    if (!activeThreadId) return;
    if (!value.trim()) {
      stopTyping();
      return;
    }
    if (typingIdleTimer.current) clearTimeout(typingIdleTimer.current);
    if (!typingSentRef.current) {
      if (typingBroadcastTimer.current) clearTimeout(typingBroadcastTimer.current);
      typingBroadcastTimer.current = setTimeout(() => {
        typingSentRef.current = true;
        setTyping(activeThreadId);
      }, TYPING_DEBOUNCE_MS);
    }
    typingIdleTimer.current = setTimeout(() => {
      typingSentRef.current = false;
      setTyping(null);
    }, TYPING_IDLE_MS);
  };

  useEffect(() => {
    return () => stopTyping();
  }, [activeThreadId, stopTyping]);

  useEffect(() => {
    if (!activeThreadId || !user.id) return;

    const channel = supabase.channel(`dm-thread-${activeThreadId}`);

    channel
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'dm_participants',
          filter: `thread_id=eq.${activeThreadId}`,
        },
        payload => {
          const row = payload.new as {
            thread_id: string;
            user_id: string;
            last_read_at: string | null;
          };
          if (!row.thread_id || !row.user_id) return;
          setDmThreads(prev => prev.map(t => {
            if (t.threadId !== row.thread_id) return t;
            return {
              ...t,
              participants: t.participants.map(p =>
                p.userId === row.user_id ? { ...p, lastReadAt: row.last_read_at } : p
              ),
            };
          }));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, activeThreadId, user.id]);

  const openOrCreateThread = async (target: DMProfile) => {
    setThreadsError(null);
    // Thread identity is resolved by the database now. The old
    // makeThreadId() derived it by sorting two ids into a string key, which
    // cannot work against uuid primary keys.
    const result = await openOrCreateThreadAction(target.id);
    if ('error' in result) {
      setThreadsError(result.error);
      return;
    }
    await loadThreads();
    setActiveThreadId(result.threadId);
    setIsComposing(false);
  };

  const reconcileDelivered = useCallback((threadId: string, tempId: string, confirmed?: DMMessage) => {
    setDmThreads(prev => prev.map(t => {
      if (t.threadId !== threadId) return t;
      if (confirmed && t.messages.some(m => m.id === confirmed.id)) {
        return { ...t, messages: t.messages.filter(m => m.id !== tempId) };
      }
      if (confirmed) {
        return {
          ...t,
          messages: t.messages.map(m => (m.id === tempId ? { ...confirmed, status: 'sent' as const } : m)),
        };
      }
      return {
        ...t,
        messages: t.messages.map(m => (m.id === tempId ? { ...m, status: 'sent' as const } : m)),
      };
    }));
  }, []);

  const markOptimisticError = useCallback((threadId: string, tempId: string) => {
    setDmThreads(prev => prev.map(t => {
      if (t.threadId !== threadId) return t;
      return {
        ...t,
        messages: t.messages.map(m => (m.id === tempId ? { ...m, status: 'error' as const } : m)),
      };
    }));
  }, []);

  const deliverOptimistic = useCallback(async (threadId: string, tempId: string, body: string, attachmentPath?: string | null) => {
    try {
      const result = await sendDM(threadId, body, attachmentPath);
      if ('error' in result) {
        markOptimisticError(threadId, tempId);
        return;
      }
      reconcileDelivered(threadId, tempId, result.message);
    } catch (err) {
      console.error('[MessagesView] sendDM threw:', err);
      markOptimisticError(threadId, tempId);
    }
  }, [markOptimisticError, reconcileDelivered]);

  const retryMessage = useCallback(async (tempId: string) => {
    if (!activeThreadId) return;
    const thread = dmThreads.find(t => t.threadId === activeThreadId);
    const failed = thread?.messages.find(m => m.id === tempId && m.status === 'error');
    if (!failed) return;

    setDmThreads(prev => prev.map(t => {
      if (t.threadId !== activeThreadId) return t;
      return {
        ...t,
        messages: t.messages.map(m => (m.id === tempId ? { ...m, status: 'sending' as const } : m)),
      };
    }));
    await deliverOptimistic(activeThreadId, tempId, failed.body, failed.attachmentPath);
  }, [activeThreadId, dmThreads, deliverOptimistic]);

  const acceptPendingFile = (file: File | undefined) => {
    if (!file) return;
    const check = validateAttachmentFile(file);
    if ('error' in check) {
      setAttachError(check.error);
      setPendingFile(null);
      return;
    }
    setAttachError(null);
    setPendingFile(file);
    setShowAttachMenu(false);
  };

  /** Alt+U / Option+U — composer-scoped only (bubbles from focused descendants). */
  const onComposerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    const isU = e.code === 'KeyU' || e.key === 'u' || e.key === 'U';
    if (!isU) return;
    e.preventDefault();
    setShowAttachMenu(false);
    setShowEmojiPicker(false);
    fileInputRef.current?.click();
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = inputText.trim();
    const file = pendingFile;
    if ((!body && !file) || !activeThreadId || isSending) return;

    const threadId = activeThreadId;
    const tempId = `temp-${crypto.randomUUID()}`;

    setIsSending(true);
    setThreadsError(null);
    setAttachError(null);

    let uploadedPath: string | null = null;
    let previewUrl: string | null = null;

    if (file) {
      const check = validateAttachmentFile(file);
      if ('error' in check) {
        setAttachError(check.error);
        setIsSending(false);
        return;
      }
      const path = buildOwnedScopedPath(user.id, threadId, file.name);
      const { error: uploadError } = await supabase.storage
        .from('message_attachments')
        .upload(path, file, { upsert: false, contentType: check.mime });
      if (uploadError) {
        setAttachError(`Upload failed: ${uploadError.message}`);
        setIsSending(false);
        return;
      }
      uploadedPath = path;
      previewUrl = URL.createObjectURL(file);
    }

    const optimistic: DMMessage = {
      id: tempId,
      threadId,
      authorId: user.id,
      body,
      createdAt: new Date().toISOString(),
      status: 'sending',
      attachmentPath: uploadedPath,
      attachmentUrl: previewUrl,
    };

    setInputText('');
    setPendingFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (mediaInputRef.current) mediaInputRef.current.value = '';
    stopTyping();
    setDmThreads(prev => prev.map(t =>
      t.threadId === threadId
        ? { ...t, messages: [...t.messages, optimistic] }
        : t
    ));

    await deliverOptimistic(threadId, tempId, body, uploadedPath);
    setIsSending(false);
  };

  // ── Theme tokens ─────────────────────────────────────────────────────────

  const t = {
    app:          dark ? 'bg-bgMessages text-zinc-300' : 'bg-white text-zinc-700',
    col1:         dark ? 'bg-bgPanel border-zinc-800/60' : 'bg-bgOffWhite border-zinc-200',
    textH:        dark ? 'text-white' : 'text-zinc-900',
    borderL:      dark ? 'border-zinc-800/50' : 'border-zinc-200',
    bgHover:      dark ? 'hover:bg-bgInput' : 'hover:bg-zinc-100',
    bgInput:      dark ? 'bg-bgInput border-zinc-800/80 focus:border-zinc-600' : 'bg-white border-zinc-200 focus:border-zinc-400',
    borderH:      dark ? 'border-zinc-800/80' : 'border-zinc-200',
    bgTabActive:  dark ? 'bg-bgTabActive text-white shadow-sm' : 'bg-white text-zinc-900 shadow-sm',
    bgChatActive: dark ? 'bg-bgActive ring-1 ring-blue-500/20' : 'bg-zinc-100 ring-1 ring-cyan-400/20',
    hoverChat:    dark ? 'hover:bg-zinc-900/50' : 'hover:bg-zinc-50',
    textStrong:   dark ? 'text-zinc-200' : 'text-zinc-800',
    threadHeader: dark ? 'border-zinc-800/60 bg-bgMessages' : 'border-zinc-200 bg-white',
    bubbleThem:   dark ? 'bg-bgActive text-zinc-200 border border-zinc-800/40' : 'bg-zinc-100 text-zinc-800 border border-zinc-200',
    threadInput:  dark ? 'bg-bgSurface border-zinc-800/80 focus-within:border-zinc-700' : 'bg-white border-zinc-200 focus-within:border-zinc-400',
    hoverTextH:   dark ? 'hover:text-slate-900 dark:hover:text-white' : 'hover:text-zinc-900',
    pickerHeader: dark ? 'text-zinc-400' : 'text-zinc-500',
  };

  // ─────────────────────────────────────────────────────────────────────────

  // h-full REMOVED (P1-2). Combined with overflow-hidden it left the inner
  // thread list no route to scroll its final message clear of the mobile tab
  // bar — the worst case being that the NEWEST message is the one hidden.
  // flex-1 sizes against the padded parent, so the reserve is respected.
  return (
    <div className={`flex flex-1 min-h-0 ${t.app} overflow-hidden font-sans`}>

      {/* ── Sidebar ────────────────────────────────────────────────────────── */}
      <div className={`w-[320px] md:w-[380px] border-r ${t.col1} flex flex-col shrink-0`}>

        {/* Header */}
        <div className="p-6 pb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {isComposing && (
              <button
                onClick={() => setIsComposing(false)}
                className={`text-zinc-400 ${t.hoverTextH} transition-colors`}
                aria-label="Back to messages"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M19 12H5M12 19l-7-7 7-7"/>
                </svg>
              </button>
            )}
            <h1 className={`text-3xl font-bold tracking-tight ${t.textH} tracking-tight`}>
              {isComposing ? 'New Chat' : 'Messages'}
            </h1>
          </div>
          {!isComposing && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => { setGroupError(null); setShowGroupModal(true); }}
                className={`p-2.5 rounded-xl shadow-md hover:shadow-lg ${dark ? 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/80' : 'bg-white text-zinc-600 hover:bg-zinc-50'} transition-all duration-200 ease-in-out`}
                aria-label="Create group conversation"
                title="New group"
              >
                <Users size={17} />
              </button>
              <button
                id="new-chat-btn"
                onClick={() => setIsComposing(true)}
                className={`p-2.5 rounded-xl shadow-md hover:shadow-lg ${dark ? 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/80' : 'bg-white text-zinc-600 hover:bg-zinc-50'} transition-all duration-200 ease-in-out`}
                aria-label="New direct message"
                title="New message"
              >
                <MessageSquarePlus size={17} />
              </button>
            </div>
          )}
        </div>

        {/* ── New Chat Picker (tier-gate enforced) ──────────────────────── */}
        {isComposing ? (
          <div className="flex-1 overflow-y-auto no-scrollbar mt-1">
            <div className={`px-6 pb-3 text-[11px] font-bold uppercase tracking-wider ${t.pickerHeader}`}>
              People you can message
            </div>
            {messageableUsers.map(member => (
              <div
                key={member.id}
                id={`picker-user-${member.id}`}
                onClick={() => openOrCreateThread(member)}
                className={`flex items-center gap-4 px-5 py-3.5 cursor-pointer border-b ${t.borderL} ${t.bgHover} transition-colors`}
              >
                {/* No presence dot — see the W-1 note at the top of this file. */}
                <div className="shrink-0">
                  <AvatarOrImg user={member} size="sm" />
                </div>
                <div>
                  <div className={`font-semibold text-sm ${t.textH}`}>{member.name}</div>
                  <div className="text-[11px] text-zinc-500">{member.department}</div>
                </div>
              </div>
            ))}
            {/* DP-FIND-90 — loading is its own branch, ahead of empty. */}
            {profilesLoading && (
              <div className="px-5 py-6 text-center text-sm text-zinc-500">
                Loading personnel…
              </div>
            )}
            {!profilesLoading && profilesError && (
              <div className="px-5 py-6 text-center text-sm text-rose-400">
                {profilesError}
              </div>
            )}
            {!profilesLoading && !profilesError && messageableUsers.length === 0 && (
              <div className="text-zinc-500 text-sm text-center mt-10 px-6">
                No users available to message.
              </div>
            )}
          </div>

        ) : (
          /* ── Conversation List ──────────────────────────────────────── */
          <>
            {/* Search + Filter row */}
            <div className="px-5 pb-4 flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-zinc-500" />
                <input
                  id="message-search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className={`w-full ${t.bgInput} rounded-lg py-2 pl-9 pr-4 text-sm ${t.textH} border outline-none transition-colors placeholder:text-zinc-500`}
                  placeholder="Search messages..."
                />
              </div>
              <button className={`p-2 border ${t.borderH} rounded-lg ${t.bgHover} transition-colors text-zinc-400`}>
                <Filter size={18} />
              </button>
            </div>

            {/* All / Unread / Mentions tabs */}
            <div className="px-5 pb-2">
              <div className={`flex ${dark ? 'bg-bgInput' : 'bg-zinc-100/50'} p-1 rounded-lg border ${t.borderH} text-xs font-medium`}>
                {(['All', 'Unread', 'Mentions'] as const).map(tab => (
                  <button
                    key={tab}
                    id={`tab-${tab.toLowerCase()}`}
                    onClick={() => setFilter(tab)}
                    className={`flex-1 py-1.5 rounded-md text-center transition-colors ${filter === tab ? t.bgTabActive : `text-zinc-500 ${t.hoverTextH}`}`}
                  >
                    {tab}
                    {tab === 'Unread' && myThreads.filter(t => t.unread > 0).length > 0 && (
                      <span className="ml-1.5 inline-flex items-center justify-center w-4 h-4 rounded-full bg-blue-600 text-white text-[9px] font-bold">
                        {myThreads.filter(t => t.unread > 0).length}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Thread rows */}
            <div className="flex-1 overflow-y-auto no-scrollbar mt-1 pb-2">
              {threadsError && (
                <div className="text-rose-400 text-xs font-medium text-center mt-4 p-4">
                  {threadsError}
                </div>
              )}
              {filteredThreads.length === 0 ? (
                <div className="text-zinc-500 text-sm text-center mt-10 p-4">
                  {filter !== 'All' ? `No ${filter.toLowerCase()} conversations.` : 'Start a new conversation →'}
                </div>
              ) : (
                filteredThreads.map(thread => {
                  const partnerId  = thread.participantIds.find(id => id !== user.id)!;
                  const partner    = messageableUsers.find(u => u.id === partnerId);
                  if (!partner) return null;

                  const isActive  = activeThreadId === thread.threadId;
                  const lastMsg   = thread.messages[thread.messages.length - 1] as DMMessage | undefined;
                  const snippet   = threadSnippet(lastMsg);
                  const lastTime  = lastMsg ? fmtTime(lastMsg.createdAt) : '';
                  const isPeerTyping = Array.from(typingByUser.values()).includes(thread.threadId);

                  return (
                    <div
                      key={thread.threadId}
                      id={`thread-${thread.threadId}`}
                      onClick={() => {
                        setActiveThreadId(thread.threadId);
                        markRead(thread.threadId);
                      }}
                      className={`p-3.5 mx-2 rounded-xl cursor-pointer mb-1 transition-all flex items-start gap-3 ${
                        isActive ? t.bgChatActive : t.hoverChat
                      }`}
                    >
                      {/* Avatar only — no presence dot, see the W-1 note above. */}
                      <div className="shrink-0 mt-0.5">
                        <AvatarOrImg user={partner} size="md" />
                      </div>

                      {/* Name + snippet */}
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-baseline mb-0.5">
                          <p className={`font-semibold text-sm truncate ${thread.unread > 0 ? t.textH : t.textStrong}`}>
                            {/* A named group shows its name; everything else falls
                                back to the counterpart (1:1) or the member list. */}
                            {thread.name
                              || (thread.isGroup
                                    ? thread.participantIds
                                        .filter(id => id !== user.id)
                                        .map(id => profileById.get(id)?.name ?? 'Unknown')
                                        .join(', ')
                                    : partner.name)}
                          </p>
                          <p className={`text-[11px] shrink-0 ml-2 font-mono ${thread.unread > 0 ? `${t.textH} font-medium` : 'text-zinc-500'}`}>
                            {lastTime}
                          </p>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          {isPeerTyping ? (
                            <TypingBubble />
                          ) : (
                            <p className={`text-sm truncate ${thread.unread > 0 ? t.textStrong : 'text-zinc-500'}`}>
                              {snippet}
                            </p>
                          )}
                          {thread.unread > 0 && (
                            <div className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </div>

      {/* ── Active Thread Area ─────────────────────────────────────────────── */}
      {activeThread && otherUser ? (
        <div className="flex-1 flex overflow-hidden relative">
          
          {/* Main chat column */}
          <div className={`flex-1 flex flex-col ${dark ? 'bg-bgMessages' : 'bg-white'} overflow-hidden relative`}>

            {/* Thread header */}
            <div className={`h-[76px] px-6 border-b flex items-center justify-between shrink-0 ${t.threadHeader}`}>
              {/* Profile Click Wrapper */}
              <div className="relative">
                {activeThread.isGroup ? (
                  /* Group header: stacked avatars + comma-separated member
                     names. No identity popover — it describes one person, and
                     a group has no single subject. */
                  <div className="flex items-center gap-4">
                    <div className="flex -space-x-3 shrink-0">
                      {activeOthers.slice(0, 3).map(id => {
                        const p = profileById.get(id);
                        if (!p) return null;
                        return (
                          <div key={id} className={`rounded-full ring-2 ${dark ? 'ring-bgMessages' : 'ring-white'}`}>
                            <AvatarOrImg user={p} size="sm" />
                          </div>
                        );
                      })}
                      {activeOthers.length > 3 && (
                        <div className={`w-10 h-10 rounded-full ring-2 flex items-center justify-center text-xs font-semibold ${dark ? 'ring-bgMessages bg-zinc-700 text-zinc-200' : 'ring-white bg-zinc-200 text-zinc-700'}`}>
                          +{activeOthers.length - 3}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      {/* thread.name first, then the derived comma-separated members, then a
                          generic label. groupTitle is only a FALLBACK now — an operator
                          who named the group must see that name, not a member list that
                          reshuffles as people join or leave. */}
                      <p className={`font-semibold truncate ${t.textH}`}>
                        {activeThread.name || groupTitle || 'Group conversation'}
                      </p>
                      <p className="text-sm text-zinc-500 leading-relaxed">
                        {activeThread.participantIds.length} {activeThread.participantIds.length === 1 ? 'member' : 'members'}
                      </p>
                    </div>
                  </div>
                ) : (
                <button
                  onClick={() => setShowIdentityPopover(p => !p)}
                  className="flex items-center gap-4 text-left hover:opacity-80 focus:outline-none transition-opacity"
                  aria-label="Toggle user card"
                >
                  {/* Presence is live Presence on this thread channel, not a
                      static map — W-1 forbade fabricated dots, not real ones. */}
                  <div className="relative shrink-0">
                    <AvatarOrImg user={otherUser} size="sm" />
                    <span
                      className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ${dark ? 'ring-bgMessages' : 'ring-white'} ${
                        otherIsOnline ? 'bg-emerald-400' : 'bg-zinc-500'
                      }`}
                      aria-label={otherIsOnline ? 'Online' : 'Offline'}
                    />
                  </div>
                  <div>
                    <p className={`font-semibold ${t.textH}`}>{otherUser.name}</p>
                    <p className="text-xs text-zinc-500">{otherIsOnline ? 'Online' : otherUser.department}</p>
                  </div>
                </button>
                )}

                {/* Identity Popover — Premium Minimalist Design */}
                {showIdentityPopover && (
                  <div className={`absolute top-12 left-0 z-30 w-80 rounded-2xl border p-5 shadow-2xl ${
                    dark ? 'bg-zinc-950 border-zinc-800 text-zinc-300' : 'bg-white border-zinc-200 text-zinc-700'
                  }`}>
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className={`text-lg font-bold leading-tight ${t.textH}`}>
                        {otherUser.name}
                      </div>
                      <div className="text-xs text-zinc-500 font-medium">
                        {otherUser.department}
                      </div>
                      
                      {/* Sleek, solid 6px circular dot indicator; strictly no background pills */}
                      <div className="mt-2.5 flex items-center gap-2 text-xs font-semibold text-zinc-400">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                        <span>{otherUser.department} Department</span>
                      </div>

                      {/* "System Email" removed rather than left showing a
                          blank value: email lives on auth.users, not
                          public.profiles, so it is genuinely not available to
                          this component. Rendering an empty field would imply
                          the address is missing rather than simply not
                          exposed here. */}
                    </div>
                  </div>
                )}
              </div>

              {/* Info Icon toggles Thread Drawer */}
              <button
                onClick={() => setShowThreadDrawer(p => !p)}
                className={`p-2 text-zinc-400 hover:text-slate-900 dark:hover:text-white transition-colors ${showThreadDrawer ? 'text-white bg-zinc-800/50 rounded-lg' : ''}`}
                aria-label="Thread info"
              >
                <Info size={20} />
              </button>
            </div>

            {/* Message bubbles */}
            <div ref={messagesContainerRef} className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-6 flex flex-col gap-5">
              <div ref={topSentinelRef} className="h-px w-full shrink-0" aria-hidden="true" />
              {loadingOlder && (
                <p className="text-center text-[11px] font-mono text-zinc-500">Loading earlier messages…</p>
              )}
              {!activeThread.hasMoreHistory && activeThread.messages.length > 0 && (
                <p className="text-center text-[11px] font-mono text-zinc-600">Beginning of conversation</p>
              )}

              {activeThread.messages.length === 0 && (
                <div className="flex-1 flex items-center justify-center text-zinc-500 text-sm">
                  No messages yet. Say hello! 👋
                </div>
              )}

              {activeThread.messages.map((msg, i) => {
                const isMe       = msg.authorId === user.id;
                const isError    = isMe && msg.status === 'error';
                const showLabel  = !isMe && (i === 0 || activeThread.messages[i - 1].authorId !== msg.authorId);
                // Resolved from the SIGNED roster (fetchMessageableProfiles
                // mints the URL server-side), so this is the real photo, not a
                // raw storage path. Per-message rather than per-thread: in a
                // group, consecutive messages come from different people.
                const author = profileById.get(msg.authorId);
                return (
                  <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                    {showLabel && (
                      <span className="text-xs text-zinc-500 mb-1.5 ml-1">{author?.name ?? otherUser.name}</span>
                    )}
                    {/* Avatar gutter on incoming messages only — a sender does
                        not need their own face beside every line they write,
                        and the outgoing column stays flush right. */}
                    <div className={`flex items-end gap-2 max-w-[85%] sm:max-w-[72%] ${isMe ? 'flex-row-reverse' : ''}`}>
                      {!isMe && (
                        <div className="w-8 shrink-0">
                          {/* Rendered only on the first message of a run, so a
                              burst from one person is not a column of repeated
                              faces — the spacer keeps the bubbles aligned. */}
                          {showLabel && author ? (
                            <AvatarOrImg user={author} size="sm" />
                          ) : (
                            <div className="w-8 h-8" aria-hidden="true" />
                          )}
                        </div>
                      )}
                      <div className={`relative px-4 py-3 rounded-2xl text-[14px] leading-relaxed flex flex-col ${
                        isError
                          ? 'bg-blue-600/80 text-white rounded-tr-sm ring-1 ring-red-400/90'
                          : isMe
                            ? 'bg-blue-600 text-white rounded-tr-sm shadow-md shadow-blue-900/20'
                            : `${t.bubbleThem} rounded-tl-sm`
                      }`}>
                        <AttachmentBlock path={msg.attachmentPath} url={msg.attachmentUrl} isMe={isMe} dark={dark} />
                        {msg.body ? <span className="whitespace-pre-wrap mb-1">{msg.body}</span> : null}
                        <div className={`flex items-center gap-1.5 self-end font-mono text-[10px] ${isError ? 'text-red-200' : isMe ? 'text-blue-200' : 'text-zinc-500'}`}>
                          {fmtTime(msg.createdAt)}
                          {isMe && isError && (
                            <button
                              type="button"
                              onClick={() => void retryMessage(msg.id)}
                              className="inline-flex items-center gap-1 text-red-300 hover:text-red-100"
                              title="Retry send"
                              aria-label="Retry send"
                            >
                              <AlertCircle size={12} strokeWidth={2.5} className="shrink-0" />
                              <span>Retry</span>
                            </button>
                          )}
                          {isMe && !isError && (
                            isReadByRecipient(msg.createdAt, activeThread.participants, user.id) ? (
                              <CheckCheck size={12} strokeWidth={2.5} aria-label="Read" className="shrink-0" />
                            ) : (
                              <Check size={12} strokeWidth={2.5} aria-label={msg.status === 'sending' ? 'Sending' : 'Sent'} className="shrink-0 opacity-80" />
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Send form */}
            <div
              className={`p-5 pt-2 ${dark ? 'bg-bgMessages' : 'bg-white'} relative`}
              onKeyDown={onComposerKeyDown}
            >
              {typingLabel && (
                <p className="mb-1.5 px-1 text-[11px] text-zinc-500 italic">{typingLabel}</p>
              )}
              {/* Emoji Picker Popover Stub */}
              {showEmojiPicker && (
                <div className="absolute bottom-20 right-6 z-30 w-72 p-4 rounded-2xl border shadow-2xl bg-zinc-950 border-zinc-800 text-zinc-300 animate-in fade-in slide-in-from-bottom-2 duration-150">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 mb-2.5">
                    Emoji Picker
                  </div>
                  <div className="grid grid-cols-6 gap-2 text-center text-lg">
                    {['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰', '😘', '😗'].map(emoji => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          setInputText(prev => prev + emoji);
                          setShowEmojiPicker(false);
                        }}
                        className="hover:scale-125 transition-transform duration-100 p-1"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(pendingFile || attachError) && (
                <div className="mb-2 px-1 flex items-center gap-2">
                  {pendingFile && (
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${dark ? 'border-zinc-700 text-zinc-300' : 'border-zinc-300 text-zinc-700'}`}>
                      <Paperclip size={11} />
                      <span className="truncate max-w-[180px]">{pendingFile.name}</span>
                      <button
                        type="button"
                        onClick={() => { setPendingFile(null); setAttachError(null); }}
                        className="text-zinc-500 hover:text-zinc-300"
                        aria-label="Remove attachment"
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )}
                  {attachError && <p className="text-xs font-medium text-rose-400">{attachError}</p>}
                </div>
              )}

              <form
                id="message-send-form"
                onSubmit={handleSend}
                className={`flex items-center gap-3 ${t.threadInput} rounded-full p-2 pl-4 border transition-colors shadow-sm`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ATTACHMENT_ACCEPT}
                  className="hidden"
                  onChange={e => { acceptPendingFile(e.target.files?.[0]); e.target.value = ''; }}
                />
                <input
                  ref={mediaInputRef}
                  type="file"
                  accept={ATTACHMENT_IMAGE_ACCEPT}
                  className="hidden"
                  onChange={e => { acceptPendingFile(e.target.files?.[0]); e.target.value = ''; }}
                />
                {/* Attachment Menu Popover */}
                <div className="relative">
                  <button
                    type="button"
                    id="attach-menu-btn"
                    onClick={() => {
                      setShowAttachMenu(p => !p);
                      setShowEmojiPicker(false);
                    }}
                    className={`p-1.5 text-zinc-400 hover:text-slate-900 dark:hover:text-white transition-colors ${
                      showAttachMenu
                        ? (dark ? 'bg-zinc-700/70 text-white border-zinc-600' : 'bg-zinc-200 text-zinc-900 border-zinc-300')
                        : (dark ? 'bg-zinc-800/50 hover:bg-zinc-700/50 border-zinc-700/50' : 'bg-zinc-100 hover:bg-zinc-200 border-zinc-200')
                    } rounded-full border`}
                    title="Upload Attachment (Alt+U)"
                    aria-label="Attach file or media"
                    aria-keyshortcuts="Alt+U"
                    aria-expanded={showAttachMenu}
                  >
                    <Plus size={16} className={`transition-transform duration-150 ${showAttachMenu ? 'rotate-45' : ''}`} />
                  </button>

                  {showAttachMenu && (
                    <div
                      className="absolute bottom-10 left-0 z-30 w-48 rounded-2xl border shadow-2xl bg-zinc-950 border-zinc-800 text-zinc-300 overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-150"
                    >
                      <div className="px-4 pt-3.5 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                        Attach
                      </div>
                      <button
                        id="attach-upload-file"
                        type="button"
                        title="Upload Attachment (Alt+U)"
                        aria-keyshortcuts="Alt+U"
                        onClick={() => { setShowAttachMenu(false); fileInputRef.current?.click(); }}
                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-zinc-900/80 transition-colors text-left"
                      >
                        <span className="text-base leading-none">📎</span>
                        <div>
                          <div className="text-xs font-semibold text-zinc-200">Upload File</div>
                          <div className="text-[10px] text-zinc-500 mt-0.5">PDF, Office, ZIP, images · 25 MB max</div>
                        </div>
                      </button>
                      <button
                        id="attach-share-media"
                        type="button"
                        onClick={() => { setShowAttachMenu(false); mediaInputRef.current?.click(); }}
                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-zinc-900/80 transition-colors text-left last:mb-1"
                      >
                        <span className="text-base leading-none">🖼️</span>
                        <div>
                          <div className="text-xs font-semibold text-zinc-200">Share Media</div>
                          <div className="text-[10px] text-zinc-500 mt-0.5">Photo · 25 MB max</div>
                        </div>
                      </button>
                    </div>
                  )}
                </div>
                <input
                  id="message-input"
                  value={inputText}
                  onChange={e => onComposerChange(e.target.value)}
                  className={`flex-1 bg-transparent px-2 py-2 text-sm ${t.textH} outline-none placeholder:text-zinc-500`}
                  placeholder={`Message ${otherUser.name}…`}
                />
                <div className="flex items-center gap-2 pr-1">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker(p => !p)}
                    className="p-2 text-zinc-500 hover:text-zinc-400 transition-colors"
                    aria-label="Emoji"
                  >
                    <Smile size={20} />
                  </button>
                  <button
                    id="message-send-btn"
                    type="submit"
                    disabled={(!inputText.trim() && !pendingFile) || isSending}
                    className="w-10 h-10 rounded-full bg-blue-600 flex items-center justify-center text-white hover:bg-blue-500 disabled:opacity-40 transition-colors shadow-md shadow-blue-900/30"
                    aria-label="Send message"
                  >
                    <ArrowUp size={18} strokeWidth={2.5} />
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* ── Thread Drawer Panel ─────────────────────────────────────────── */}
          {showThreadDrawer && (
            <div className={`w-80 border-l ${
              dark ? 'bg-zinc-950 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
            } h-full flex flex-col shrink-0 overflow-y-auto animate-in slide-in-from-right duration-200`}>
              
              {/* Drawer Header */}
              <div className={`p-5 border-b ${dark ? 'border-zinc-800' : 'border-zinc-200'} flex items-center justify-between`}>
                <h3 className={`text-sm font-bold tracking-wider uppercase ${t.textH}`}>Thread Details</h3>
                <button
                  onClick={() => setShowThreadDrawer(false)}
                  className="text-zinc-500 hover:text-slate-900 dark:hover:text-white p-1"
                  aria-label="Close details"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Drawer Body */}
              <div className="p-5 space-y-6">

                {/* Notifications Panel */}
                <div className="space-y-3">
                  <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Preferences</h4>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">Mute Notifications</span>
                    <button
                      type="button"
                      onClick={() => setIsMuted(m => !m)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none ${
                        isMuted ? 'bg-blue-600' : 'bg-zinc-700'
                      }`}
                    >
                      <span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        isMuted ? 'translate-x-4' : 'translate-x-0'
                      }`} />
                    </button>
                  </div>
                </div>

                {/* Operational Context: Active Tasks (Strict L3 RBAC Silo Guard) */}
                {(isExecutive(user) || user.department === otherUser.department) && (() => {
                  // Filter out deployed tasks for the partner
                  const visibleDeptTasks = selectVisibleTasks(user, tasks);
                  const activePartnerTasks = visibleDeptTasks.filter(
                    tk => tk.assigneeId === otherUser.id && tk.status !== 'deployed'
                  );
                  
                  return (
                    <div className="space-y-3">
                      <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Active Operations</h4>
                      <div className={`p-4 rounded-xl border ${dark ? 'bg-bgPanel border-zinc-800' : 'bg-white border-zinc-200'}`}>
                        <div className="flex items-baseline gap-2">
                          <span className={`text-2xl font-mono font-bold ${t.textH}`}>
                            {String(activePartnerTasks.length).padStart(2, '0')}
                          </span>
                          <span className="text-xs text-zinc-500 font-semibold">Active tasks assigned</span>
                        </div>
                        {activePartnerTasks.length > 0 && (
                          <div className="mt-3.5 space-y-2">
                            {activePartnerTasks.slice(0, 3).map(tk => (
                              <div key={tk.id} className="text-xs flex items-center justify-between gap-2 border-b border-zinc-800/40 pb-1.5 last:border-0 last:pb-0">
                                <span className={`font-mono text-[10px] text-zinc-500 shrink-0`}>{tk.id}</span>
                                <span className="truncate flex-1">{tk.title}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Shared Assets — files actually sent in this thread. */}
                <div className="space-y-3">
                  <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Shared Assets</h4>
                  {(() => {
                    const shared = activeThread.messages.filter(m => m.attachmentPath);
                    if (shared.length === 0) {
                      return (
                        <div className={`rounded-xl border border-dashed px-4 py-6 text-center ${dark ? 'border-zinc-800' : 'border-zinc-300'}`}>
                          <p className="text-xs text-zinc-500">No files shared in this conversation.</p>
                        </div>
                      );
                    }
                    return (
                      <div className="space-y-1.5">
                        {shared.map(m => (
                          <AttachmentBlock
                            key={m.id}
                            path={m.attachmentPath}
                            url={m.attachmentUrl}
                            isMe={false}
                            dark={dark}
                          />
                        ))}
                      </div>
                    );
                  })()}
                </div>

              </div>
            </div>
          )}

        </div>

      ) : (
        /* Empty state */
        <div className={`flex-1 flex flex-col items-center justify-center gap-3 text-zinc-500 ${dark ? 'bg-bgMessages' : 'bg-white'}`}>
          <div className={`w-16 h-16 rounded-2xl ${dark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'} flex items-center justify-center border`}>
            <MessageSquarePlus size={24} className={dark ? 'text-zinc-600' : 'text-zinc-600'} />
          </div>
          <p className="text-sm">Select a conversation or start a new one</p>
          <button
            onClick={() => setIsComposing(true)}
            className="mt-1 text-sm text-blue-500 hover:text-blue-400 transition-colors font-medium"
          >
            + New Chat
          </button>
        </div>
      )}

      {/* ── Create Group modal ─────────────────────────────────────────────
          Humanist Depth: rounded-2xl panel, soft layered shadow, generous
          padding and relaxed line-height. Multi-select captures an array of
          profile ids, which createGroupThread turns into one thread plus a
          dm_participants row per member. */}
      {showGroupModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGroupModal(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl shadow-2xl overflow-hidden transition-all duration-200 ease-in-out ${dark ? 'bg-zinc-900' : 'bg-white'}`}
          >
            <div className="p-6 pb-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className={`text-lg font-semibold tracking-tight ${t.textH}`}>New group conversation</h2>
                  <p className="text-sm text-zinc-500 leading-relaxed mt-1">
                    Choose at least two people to start a group.
                  </p>
                </div>
                <button
                  onClick={() => setShowGroupModal(false)}
                  aria-label="Close"
                  className={`p-2 rounded-xl transition-colors duration-200 ${dark ? 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-600'}`}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="max-h-[320px] overflow-y-auto px-3 pb-2 space-y-1">
              {/* DP-FIND-90 — the group modal had the same false-empty flash. */}
              {profilesLoading && (
                <p className="text-sm text-zinc-500 leading-relaxed text-center py-8">
                  Loading personnel…
                </p>
              )}
              {!profilesLoading && profilesError && (
                <p className="text-sm text-rose-400 leading-relaxed text-center py-8">
                  {profilesError}
                </p>
              )}
              {!profilesLoading && !profilesError && profiles.length === 0 && (
                <p className="text-sm text-zinc-500 leading-relaxed text-center py-8">
                  No other personnel available yet.
                </p>
              )}
              {profiles.map(p => {
                const selected = groupSelection.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleGroupMember(p.id)}
                    className={`w-full flex items-center gap-4 p-3 rounded-xl text-left transition-all duration-200 ease-in-out ${
                      selected
                        ? (dark ? 'bg-blue-500/15 shadow-sm' : 'bg-cyan-50 shadow-sm')
                        : (dark ? 'hover:bg-zinc-800/70' : 'hover:bg-zinc-50')
                    }`}
                  >
                    <AvatarOrImg user={p} size="sm" />
                    <div className="flex-1 min-w-0">
                      <p className={`font-medium truncate ${t.textH}`}>{p.name}</p>
                      <p className="text-sm text-zinc-500 leading-relaxed truncate">{p.department}</p>
                    </div>
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all duration-200 ${
                        selected ? 'bg-blue-500 text-white shadow-sm' : (dark ? 'bg-zinc-800' : 'bg-zinc-200')
                      }`}
                    >
                      {selected && <Check size={14} />}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className={`p-6 pt-4 ${dark ? 'bg-zinc-900' : 'bg-white'}`}>
              {/* Only offered once the thread is genuinely a GROUP. At one
                  selection it is a 1:1 conversation, the RPC discards any name
                  on a two-person thread, and showing the field would promise
                  something the backend deliberately ignores. */}
              {groupSelection.size > 1 && (
                <div className="mb-4">
                  <label
                    htmlFor="dm-group-name"
                    className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-zinc-500"
                  >
                    Group Name (Optional)
                  </label>
                  <input
                    id="dm-group-name"
                    type="text"
                    value={groupName}
                    onChange={e => setGroupName(e.target.value)}
                    maxLength={80}
                    placeholder="Q3 Launch Taskforce"
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${
                      dark ? 'bg-bgInput border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                    }`}
                  />
                  <p className="mt-1 text-[10px] text-zinc-500">
                    Leave blank to show member names instead.
                  </p>
                </div>
              )}

              {groupError && (
                <p className="text-sm text-rose-400 leading-relaxed mb-3">{groupError}</p>
              )}
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-zinc-500 leading-relaxed">
                  {groupSelection.size} selected
                </span>
                <button
                  type="button"
                  onClick={handleCreateGroup}
                  disabled={isCreatingGroup || groupSelection.size < 2}
                  className="rounded-xl bg-blue-600 text-white px-5 py-3 text-sm font-semibold shadow-md hover:shadow-lg hover:bg-blue-500 transition-all duration-200 ease-in-out disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none"
                >
                  {isCreatingGroup ? 'Creating…' : 'Create group'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
