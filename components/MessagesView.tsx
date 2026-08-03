'use client';

import { useState, useEffect, useRef } from 'react';
import type { User, DMThread, DMMessage, Task } from '../lib/types';
import { makeThreadId, sendMessage, selectMessageableUsers, isExecutive, selectVisibleTasks } from '../lib/data';
import { Search, Filter, Info, Plus, Smile, ArrowUp, MessageSquarePlus, X, Send, Check } from 'lucide-react';

// ─── Display helpers ──────────────────────────────────────────────────────────

const DEPT_COLORS: Record<string, string> = {
  'Executive Ops': 'bg-indigo-500',
  'Software':      'bg-cyan-400',
  'Design':        'bg-purple-400',
  'Data':          'bg-emerald-400',
  'Comms & PR':    'bg-rose-400',
};

const STATUS_DOT: Record<string, string> = {
  online:  'bg-green-500',
  away:    'bg-amber-500',
  offline: 'bg-zinc-500',
};

/** Stub presence map — replaced by real presence in Sprint 11. */
const PRESENCE: Record<string, 'online' | 'away' | 'offline'> = {
  'u-dylan':   'online',
  'u-duke':    'away',
  'u-rodney':  'online',
  'u-nadia':   'online',
  'u-kenneth': 'offline',
  'u-kelvin':  'offline',
};

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

/** Renders a photo avatar when avatarUrl is present; falls back to dept-colour initials. */
function AvatarOrImg({
  user,
  size = 'md',
}: {
  user: User;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgError, setImgError] = useState(false);
  const dim = size === 'sm' ? 'w-10 h-10 text-sm' : size === 'lg' ? 'w-12 h-12 text-base' : 'w-11 h-11 text-sm';
  if (user.avatarUrl && !imgError) {
    return (
      <img
        src={user.avatarUrl}
        alt={user.name}
        className={`${dim} rounded-full object-cover`}
        onError={() => setImgError(true)}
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

// ─── Component ────────────────────────────────────────────────────────────────

interface MessagesViewProps {
  user: User;
  dmThreads: DMThread[];
  setDmThreads: React.Dispatch<React.SetStateAction<DMThread[]>>;
  dark: boolean;
  tasks: Task[];
}

export default function MessagesView({ user, dmThreads, setDmThreads, dark, tasks }: MessagesViewProps) {
  // Derive the threads this user participates in, sorted by most-recent message.
  const myThreads = dmThreads
    .filter(t => t.participantIds.includes(user.id))
    .sort((a, b) => {
      const aLast = a.messages[a.messages.length - 1]?.createdAt ?? '';
      const bLast = b.messages[b.messages.length - 1]?.createdAt ?? '';
      return bLast.localeCompare(aLast);
    });

  const [activeThreadId, setActiveThreadId]   = useState<string | null>(null);
  const [inputText, setInputText]             = useState('');
  const [filter, setFilter]                   = useState<'All' | 'Unread' | 'Mentions'>('All');
  const [isComposing, setIsComposing]         = useState(false);
  const [searchQuery, setSearchQuery]         = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  // Sprint 10 state
  const [showIdentityPopover, setShowIdentityPopover] = useState(false);
  const [showThreadDrawer, setShowThreadDrawer]       = useState(false);
  const [isMuted, setIsMuted]                         = useState(false);
  const [showEmojiPicker, setShowEmojiPicker]         = useState(false);
  const [showAttachMenu, setShowAttachMenu]           = useState(false);
  // Task 5 — "Send to Armory". IMPORTANT LIMITATION: ARMORY_ASSETS in
  // lib/data.ts is a plain module-level constant with no setter anywhere in
  // the app (even Armory.tsx's own "+ New Asset" modal doesn't persist to
  // it). Genuinely bridging an asset into that repository would require
  // lifting it into real state shared across app/page.tsx and Armory.tsx —
  // neither of which is in this task's file scope. This tracks which of
  // the (already-hardcoded, fake) Shared Assets stub items have been
  // "sent" for local UI acknowledgment only; it does not write into the
  // real Armory anywhere.
  const [sentToArmory, setSentToArmory] = useState<Set<string>>(new Set());

  // Close floating popovers on thread switch
  useEffect(() => {
    setShowIdentityPopover(false);
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
  }, [activeThreadId]);

  // Auto-select first thread on mount / after compose closes
  useEffect(() => {
    if (!isComposing && !activeThreadId && myThreads.length > 0) {
      setActiveThreadId(myThreads[0].threadId);
    }
  }, [isComposing, activeThreadId, myThreads]);

  // Scroll to bottom when active thread messages change
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThreadId, dmThreads]);

  // ── Derived state ────────────────────────────────────────────────────────

  /** Live-or-empty roster (selectMessageableUsers no longer falls back to
   *  mock USERS — see lib/data.ts). Reused below as the single source for
   *  every participant-identity lookup in this file, rather than each
   *  lookup independently referencing the mock array. */
  const messageableUsers = selectMessageableUsers(user);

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

  // ── Actions ──────────────────────────────────────────────────────────────

  const openOrCreateThread = (target: User) => {
    const tid = makeThreadId(user.id, target.id);
    const exists = dmThreads.find(t => t.threadId === tid);
    if (!exists) {
      const newThread: DMThread = {
        threadId: tid,
        participantIds: [user.id, target.id].sort() as [string, string],
        messages: [],
        unread: 0,
      };
      setDmThreads(prev => [newThread, ...prev]);
    }
    setActiveThreadId(tid);
    setIsComposing(false);
  };

  const markRead = (threadId: string) => {
    setDmThreads(prev =>
      prev.map(t => t.threadId === threadId ? { ...t, unread: 0 } : t)
    );
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !activeThreadId) return;
    setDmThreads(prev => sendMessage(prev, user.id, activeThreadId, inputText.trim()));
    setInputText('');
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
    bgChatActive: dark ? 'bg-bgActive ring-1 ring-indigo-500/20' : 'bg-zinc-100 ring-1 ring-indigo-400/20',
    hoverChat:    dark ? 'hover:bg-zinc-900/50' : 'hover:bg-zinc-50',
    textStrong:   dark ? 'text-zinc-200' : 'text-zinc-800',
    threadHeader: dark ? 'border-zinc-800/60 bg-bgMessages' : 'border-zinc-200 bg-white',
    bubbleThem:   dark ? 'bg-bgActive text-zinc-200 border border-zinc-800/40' : 'bg-zinc-100 text-zinc-800 border border-zinc-200',
    threadInput:  dark ? 'bg-bgSurface border-zinc-800/80 focus-within:border-zinc-700' : 'bg-white border-zinc-200 focus-within:border-zinc-400',
    hoverTextH:   dark ? 'hover:text-white' : 'hover:text-zinc-900',
    pickerHeader: dark ? 'text-zinc-400' : 'text-zinc-500',
  };

  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div className={`flex flex-1 h-full ${t.app} overflow-hidden font-sans`}>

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
            <h1 className={`text-xl font-bold ${t.textH} tracking-tight`}>
              {isComposing ? 'New Chat' : 'Messages'}
            </h1>
          </div>
          {!isComposing && (
            <button
              id="new-chat-btn"
              onClick={() => setIsComposing(true)}
              className={`p-2 border ${t.borderH} rounded-lg ${t.bgHover} transition-colors text-zinc-400 ${t.hoverTextH}`}
              aria-label="New direct message"
            >
              <MessageSquarePlus size={17} />
            </button>
          )}
        </div>

        {/* ── New Chat Picker (tier-gate enforced) ──────────────────────── */}
        {isComposing ? (
          <div className="flex-1 overflow-y-auto mt-1">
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
                <div className="relative shrink-0">
                  <AvatarOrImg user={member} size="sm" />
                  <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 ${dark ? 'border-bgPanel' : 'border-bgOffWhite'} ${STATUS_DOT[PRESENCE[member.id] ?? 'offline']}`} />
                </div>
                <div>
                  <div className={`font-semibold text-sm ${t.textH}`}>{member.name}</div>
                  <div className="text-[11px] text-zinc-500">{member.role} · {member.department}</div>
                </div>
              </div>
            ))}
            {messageableUsers.length === 0 && (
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
            <div className="flex-1 overflow-y-auto mt-1 pb-2">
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
                  const snippet   = lastMsg ? lastMsg.body : 'New Conversation';
                  const lastTime  = lastMsg ? fmtTime(lastMsg.createdAt) : '';
                  const presence  = PRESENCE[partner.id] ?? 'offline';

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
                      {/* Avatar + presence dot */}
                      <div className="relative shrink-0 mt-0.5">
                        <AvatarOrImg user={partner} size="md" />
                        <div className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 ${dark ? 'border-bgPanel' : 'border-bgOffWhite'} ${STATUS_DOT[presence]}`} />
                      </div>

                      {/* Name + snippet */}
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-baseline mb-0.5">
                          <p className={`font-semibold text-sm truncate ${thread.unread > 0 ? t.textH : t.textStrong}`}>
                            {partner.name}
                          </p>
                          <p className={`text-[11px] shrink-0 ml-2 font-mono ${thread.unread > 0 ? `${t.textH} font-medium` : 'text-zinc-500'}`}>
                            {lastTime}
                          </p>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <p className={`text-sm truncate ${thread.unread > 0 ? t.textStrong : 'text-zinc-500'}`}>
                            {snippet}
                          </p>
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
                <button
                  onClick={() => setShowIdentityPopover(p => !p)}
                  className="flex items-center gap-4 text-left hover:opacity-80 focus:outline-none transition-opacity"
                  aria-label="Toggle user card"
                >
                  <div className="relative shrink-0">
                    <AvatarOrImg user={otherUser} size="sm" />
                    <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 ${dark ? 'border-bgMessages' : 'border-white'} ${STATUS_DOT[PRESENCE[otherUser.id] ?? 'offline']}`} />
                  </div>
                  <div>
                    <p className={`font-semibold ${t.textH}`}>{otherUser.name}</p>
                    <p className="text-xs text-zinc-500">{otherUser.role} · {otherUser.department}</p>
                  </div>
                </button>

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
                        {otherUser.role}
                      </div>
                      
                      {/* Sleek, solid 6px circular dot indicator; strictly no background pills */}
                      <div className="mt-2.5 flex items-center gap-2 text-xs font-semibold text-zinc-400">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                        <span>{otherUser.department} Department</span>
                      </div>

                      <hr className={`my-3.5 ${dark ? 'border-zinc-800/80' : 'border-zinc-200'}`} />

                      <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">System Email</div>
                      <div className={`text-xs ${t.textH} truncate mt-1`}>{otherUser.email}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Info Icon toggles Thread Drawer */}
              <button
                onClick={() => setShowThreadDrawer(p => !p)}
                className={`p-2 text-zinc-400 hover:text-white transition-colors ${showThreadDrawer ? 'text-white bg-zinc-800/50 rounded-lg' : ''}`}
                aria-label="Thread info"
              >
                <Info size={20} />
              </button>
            </div>

            {/* Message bubbles */}
            <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-5">
              <div className="flex justify-center mb-2">
                <span className="text-[11px] font-mono text-zinc-500 bg-zinc-900/30 px-3 py-1 rounded-full">Today</span>
              </div>

              {activeThread.messages.length === 0 && (
                <div className="flex-1 flex items-center justify-center text-zinc-500 text-sm">
                  No messages yet. Say hello! 👋
                </div>
              )}

              {activeThread.messages.map((msg, i) => {
                const isMe       = msg.authorId === user.id;
                const showLabel  = !isMe && (i === 0 || activeThread.messages[i - 1].authorId !== msg.authorId);
                return (
                  <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                    {showLabel && (
                      <span className="text-xs text-zinc-500 mb-1.5 ml-1">{otherUser.name}</span>
                    )}
                    <div className={`relative max-w-[70%] sm:max-w-[60%] px-4 py-3 rounded-2xl text-[14px] leading-relaxed flex flex-col ${
                      isMe
                        ? 'bg-blue-600 text-white rounded-tr-sm shadow-md shadow-blue-900/20'
                        : `${t.bubbleThem} rounded-tl-sm`
                    }`}>
                      <span className="whitespace-pre-wrap mb-1">{msg.body}</span>
                      <div className={`flex items-center gap-1.5 self-end font-mono text-[10px] ${isMe ? 'text-blue-200' : 'text-zinc-500'}`}>
                        {fmtTime(msg.createdAt)}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {/* Send form */}
            <div className={`p-5 pt-2 ${dark ? 'bg-bgMessages' : 'bg-white'} relative`}>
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

              <form
                id="message-send-form"
                onSubmit={handleSend}
                className={`flex items-center gap-3 ${t.threadInput} rounded-full p-2 pl-4 border transition-colors shadow-sm`}
              >
                {/* Attachment Menu Popover */}
                <div className="relative">
                  <button
                    type="button"
                    id="attach-menu-btn"
                    onClick={() => {
                      setShowAttachMenu(p => !p);
                      setShowEmojiPicker(false);
                    }}
                    className={`p-1.5 text-zinc-400 hover:text-white transition-colors ${
                      showAttachMenu
                        ? (dark ? 'bg-zinc-700/70 text-white border-zinc-600' : 'bg-zinc-200 text-zinc-900 border-zinc-300')
                        : (dark ? 'bg-zinc-800/50 hover:bg-zinc-700/50 border-zinc-700/50' : 'bg-zinc-100 hover:bg-zinc-200 border-zinc-200')
                    } rounded-full border`}
                    aria-label="Attach file or media"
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
                      {[
                        { id: 'attach-upload-file', icon: '📎', label: 'Upload File', sub: 'Any format · 25 MB max' },
                        { id: 'attach-share-media', icon: '🖼️', label: 'Share Media', sub: 'Photo or video' },
                      ].map(item => (
                        <button
                          key={item.id}
                          id={item.id}
                          type="button"
                          onClick={() => setShowAttachMenu(false)}
                          className="w-full flex items-center gap-3 px-4 py-3 hover:bg-zinc-900/80 transition-colors text-left last:mb-1"
                        >
                          <span className="text-base leading-none">{item.icon}</span>
                          <div>
                            <div className="text-xs font-semibold text-zinc-200">{item.label}</div>
                            <div className="text-[10px] text-zinc-500 mt-0.5">{item.sub}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  id="message-input"
                  value={inputText}
                  onChange={e => setInputText(e.target.value)}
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
                    disabled={!inputText.trim()}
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
                  className="text-zinc-500 hover:text-white p-1"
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
                        isMuted ? 'bg-indigo-600' : 'bg-zinc-700'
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

                {/* Shared Assets UI Stub */}
                <div className="space-y-3">
                  <h4 className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Shared Assets</h4>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      { name: 'architecture.pdf', size: '2.4 MB' },
                      { name: 'schema_v2.json', size: '142 KB' },
                      { name: 'figma_mockup_link', size: 'External' },
                      { name: 'prod_logs.txt', size: '89 KB' },
                    ].map(asset => {
                      const isSent = sentToArmory.has(asset.name);
                      return (
                        <div
                          key={asset.name}
                          className={`p-3 rounded-xl border flex flex-col justify-between h-20 ${
                            dark ? 'bg-bgPanel border-zinc-800 hover:border-zinc-700' : 'bg-white border-zinc-200 hover:border-zinc-300'
                          } cursor-pointer transition-colors`}
                        >
                          <div className="flex items-start justify-between gap-1">
                            <span className="text-xs font-semibold truncate leading-snug">{asset.name}</span>
                            {/* Task 5 — local acknowledgment only, see the
                                sentToArmory comment above: this does not
                                write into the real ARMORY_ASSETS store. */}
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                if (!isSent) setSentToArmory(prev => new Set(prev).add(asset.name));
                              }}
                              disabled={isSent}
                              title={isSent ? 'Sent to Armory' : 'Send to Armory'}
                              className={`shrink-0 p-1 rounded-full transition-colors ${
                                isSent
                                  ? 'text-emerald-500'
                                  : dark ? 'text-zinc-500 hover:text-white' : 'text-zinc-400 hover:text-zinc-900'
                              }`}
                            >
                              {isSent ? <Check size={12} /> : <Send size={12} />}
                            </button>
                          </div>
                          <span className="text-[9px] font-mono text-zinc-500 uppercase tracking-wide">
                            {isSent ? 'Sent to Armory' : asset.size}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

              </div>
            </div>
          )}

        </div>

      ) : (
        /* Empty state */
        <div className={`flex-1 flex flex-col items-center justify-center gap-3 text-zinc-500 ${dark ? 'bg-bgMessages' : 'bg-white'}`}>
          <div className={`w-16 h-16 rounded-2xl ${dark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'} flex items-center justify-center border`}>
            <MessageSquarePlus size={24} className={dark ? 'text-zinc-600' : 'text-zinc-400'} />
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
    </div>
  );
}
