'use client';

import { useState, useEffect } from 'react';
import type { User, ChatThread } from '../lib/types';
import { USERS } from '../lib/data';
import { Search, Filter, Info, Plus, Smile, ArrowUp } from 'lucide-react';

const DEPT_COLORS: Record<string, string> = {
  'Executive Ops': 'bg-indigo-500',
  'Software': 'bg-cyan-400',
  'Design': 'bg-purple-400',
  'Data': 'bg-emerald-400',
  'Comms & PR': 'bg-rose-400',
};

const STATUS_DOT: Record<string, string> = {
  online: 'bg-green-500',
  away: 'bg-amber-500',
  offline: 'bg-zinc-500',
};

interface TeamMember {
  id: string;
  name: string;
  role: string;
  initials: string;
  department: string;
  status: 'online' | 'away' | 'offline';
}

const TEAM: TeamMember[] = USERS.map(u => ({
  id: u.id,
  name: u.name,
  role: u.role,
  initials: u.initials,
  department: u.department,
  status: u.id === 'u-kenneth' || u.id === 'u-kelvin' ? 'offline' as const : u.id === 'u-duke' ? 'away' as const : 'online' as const,
}));

interface MessagesViewProps {
  user: User;
  globalChats: Record<string, ChatThread[]>;
  setGlobalChats: React.Dispatch<React.SetStateAction<Record<string, ChatThread[]>>>;
  dark: boolean;
}

export default function MessagesView({ user, globalChats, setGlobalChats, dark }: MessagesViewProps) {
  const activeUserChats = globalChats[user.id] || [];
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [inputText, setInputText] = useState('');
  const [filter, setFilter] = useState('All');
  const [isComposing, setIsComposing] = useState(false);

  useEffect(() => {
    if (!isComposing && !activeChatId && activeUserChats.length > 0) {
      setActiveChatId(activeUserChats[0].userId);
    }
  }, [activeChatId, activeUserChats, isComposing]);

  const t = {
    app: dark ? 'bg-[#0f0f11] text-zinc-300' : 'bg-white text-zinc-700',
    col1: dark ? 'bg-[#121212] border-zinc-800/60' : 'bg-[#fcfcfc] border-zinc-200',
    textH: dark ? 'text-white' : 'text-zinc-900',
    borderL: dark ? 'border-zinc-800/50' : 'border-zinc-200',
    bgHover: dark ? 'hover:bg-[#1a1a1a]' : 'hover:bg-zinc-100',
    bgInput: dark ? 'bg-[#1a1a1a] border-zinc-800/80 focus:border-zinc-600' : 'bg-white border-zinc-200 focus:border-zinc-400',
    borderH: dark ? 'border-zinc-800/80' : 'border-zinc-200',
    bgTabActive: dark ? 'bg-[#2a2a2a] text-white shadow-sm' : 'bg-white text-zinc-900 shadow-sm',
    bgChatActive: dark ? 'bg-[#1e1e1e]' : 'bg-zinc-100',
    hoverChat: dark ? 'hover:bg-zinc-900/50' : 'hover:bg-zinc-50',
    textStrong: dark ? 'text-zinc-200' : 'text-zinc-800',
    threadHeader: dark ? 'border-zinc-800/60 bg-[#0f0f11]' : 'border-zinc-200 bg-white',
    chatBubbleThem: dark ? 'bg-[#1e1e1e] text-zinc-200 border border-zinc-800/40' : 'bg-zinc-100 text-zinc-800 border border-zinc-200',
    threadInput: dark ? 'bg-[#161616] border-zinc-800/80 focus-within:border-zinc-700' : 'bg-white border-zinc-200 focus-within:border-zinc-400',
    hoverTextH: dark ? 'hover:text-white' : 'hover:text-zinc-900',
  };

  const startNewChat = (member: TeamMember) => {
    const existing = activeUserChats.find(c => c.userId === member.id);
    if (!existing) {
      const newThread: ChatThread = {
        userId: member.id,
        name: member.name,
        initials: member.initials,
        department: member.department,
        unread: 0,
        messages: [],
      };
      setGlobalChats(prev => ({
        ...prev,
        [user.id]: [newThread, ...(prev[user.id] || [])],
      }));
    }
    setActiveChatId(member.id);
    setIsComposing(false);
  };

  const activeChat = activeUserChats.find(c => c.userId === activeChatId);
  const activeUser = TEAM.find(u => u.id === activeChat?.userId);

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !activeChatId) return;

    const msgId = Date.now().toString();
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const newMsg = { id: msgId, senderId: user.id, text: inputText, timestamp, read: true };

    setGlobalChats(prev => {
      const next = { ...prev };
      const me = user.id;
      const them = activeChatId;

      const myChats = [...(next[me] || [])];
      const myIdx = myChats.findIndex(c => c.userId === them);
      if (myIdx >= 0) {
        myChats[myIdx] = { ...myChats[myIdx], messages: [...myChats[myIdx].messages, newMsg] };
      }
      next[me] = myChats;

      const theirChats = [...(next[them] || [])];
      const theirIdx = theirChats.findIndex(c => c.userId === me);
      if (theirIdx >= 0) {
        theirChats[theirIdx] = { ...theirChats[theirIdx], unread: theirChats[theirIdx].unread + 1, messages: [...theirChats[theirIdx].messages, newMsg] };
      } else {
        theirChats.push({ userId: me, name: user.name, unread: 1, messages: [newMsg] });
      }
      next[them] = theirChats;

      return next;
    });
    setInputText('');
  };

  const filteredChats = activeUserChats.filter(chat => {
    if (filter === 'Unread') return chat.unread > 0;
    if (filter === 'Mentions') return chat.messages.some(m => m.text.includes('@'));
    return true;
  });

  return (
    <div className={`flex flex-1 h-full ${t.app} overflow-hidden font-sans`}>
      <div className={`w-[320px] md:w-[380px] border-r ${t.col1} flex flex-col shrink-0`}>
        <div className="p-6 pb-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            {isComposing && (
              <button onClick={() => setIsComposing(false)} className={`text-zinc-400 ${t.hoverTextH} transition-colors`}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
              </button>
            )}
            <h1 className={`text-xl font-bold ${t.textH} tracking-tight`}>
              {isComposing ? 'New Chat' : 'Messages'}
            </h1>
          </div>
          {!isComposing && (
            <button onClick={() => setIsComposing(true)} className={`p-2 border border-zinc-700 rounded-md ${dark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-200'} transition-colors`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
          )}
        </div>

        {isComposing ? (
          <div className="flex-1 overflow-y-auto mt-2">
            <div className="px-6 pb-2 text-xs font-bold text-zinc-500 uppercase tracking-wider">Company Directory</div>
            {TEAM.filter(m => m.id !== user.id).map(member => (
              <div
                key={member.id}
                onClick={() => startNewChat(member)}
                className={`flex items-center gap-4 p-4 cursor-pointer border-b ${t.borderL} ${t.bgHover} transition-colors`}
              >
                <div className={`w-10 h-10 rounded-full ${DEPT_COLORS[member.department] || 'bg-zinc-600'} flex items-center justify-center text-white font-bold text-sm`}>
                  {member.initials}
                </div>
                <div>
                  <div className={`font-semibold text-sm ${t.textH}`}>{member.name}</div>
                  <div className="text-[11px] text-zinc-500">{member.department}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="px-5 pb-4 flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-zinc-500" />
                <input className={`w-full ${t.bgInput} rounded-lg py-2 pl-9 pr-4 text-sm ${t.textH} border outline-none transition-colors placeholder:text-zinc-500`} placeholder="Search messages..." />
              </div>
              <button className={`p-2 border ${t.borderH} rounded-lg ${t.bgHover} transition-colors text-zinc-400`}>
                <Filter size={18} />
              </button>
            </div>

            <div className="px-5 pb-2">
              <div className={`flex ${dark ? 'bg-[#1a1a1a]' : 'bg-zinc-100/50'} p-1 rounded-lg border ${t.borderH} text-xs font-medium`}>
                {['All', 'Unread', 'Mentions'].map(tab => (
                  <button
                    key={tab}
                    onClick={() => setFilter(tab)}
                    className={`flex-1 py-1.5 rounded-md text-center transition-colors ${filter === tab ? t.bgTabActive : 'text-zinc-500 hover:text-zinc-400'}`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto mt-2">
              {filteredChats.length === 0 ? (
                <div className="text-zinc-500 text-sm text-center mt-10 p-4">Start a new conversation</div>
              ) : (
                filteredChats.map(chat => {
                  const u = TEAM.find(tm => tm.id === chat.userId);
                  if (!u) return null;
                  const isActive = activeChatId === chat.userId;
                  const lastMsg = chat.messages[chat.messages.length - 1];
                  const snippet = lastMsg ? lastMsg.text : 'New Conversation';
                  const lastTime = lastMsg ? lastMsg.timestamp : '';

                  return (
                    <div
                      key={chat.userId}
                      onClick={() => {
                        setActiveChatId(chat.userId);
                        setGlobalChats(prev => {
                          const next = { ...prev };
                          const myChats = [...(next[user.id] || [])];
                          const idx = myChats.findIndex(c => c.userId === chat.userId);
                          if (idx >= 0) myChats[idx] = { ...myChats[idx], unread: 0 };
                          next[user.id] = myChats;
                          return next;
                        });
                      }}
                      className={`p-4 mx-2 rounded-xl cursor-pointer mb-1 transition-colors flex items-start gap-3 ${isActive ? t.bgChatActive : t.hoverChat}`}
                    >
                      <div className="relative shrink-0 mt-0.5">
                        <div className={`w-11 h-11 rounded-full ${DEPT_COLORS[u.department] || 'bg-zinc-600'} flex items-center justify-center font-semibold text-white text-sm`}>
                          {u.initials}
                        </div>
                        <div className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-[#121212] ${STATUS_DOT[u.status]}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-baseline mb-1">
                          <p className={`font-medium truncate ${chat.unread > 0 ? t.textH : t.textStrong}`}>{u.name}</p>
                          <p className={`text-[11px] shrink-0 ml-2 ${chat.unread > 0 ? `${t.textH} font-medium` : 'text-zinc-500'}`}>{lastTime}</p>
                        </div>
                        <div className="flex justify-between items-center gap-2">
                          <p className={`text-sm truncate ${chat.unread > 0 ? t.textStrong : 'text-zinc-500'}`}>{snippet}</p>
                          {chat.unread > 0 && <div className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />}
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

      {activeChat && activeUser ? (
        <div className={`flex-1 flex flex-col ${dark ? 'bg-[#0f0f11]' : 'bg-white'}`}>
          <div className={`h-[76px] px-6 border-b flex items-center justify-between shrink-0 ${t.threadHeader}`}>
            <div className="flex items-center gap-4">
              <div className="relative">
                <div className={`w-10 h-10 rounded-full ${DEPT_COLORS[activeUser.department] || 'bg-zinc-600'} flex items-center justify-center font-semibold text-white`}>
                  {activeUser.initials}
                </div>
                <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#0f0f11] ${STATUS_DOT[activeUser.status]}`} />
              </div>
              <div>
                <p className={`font-semibold ${t.textH}`}>{activeUser.name}</p>
                <p className="text-xs text-zinc-500">{activeUser.role}</p>
              </div>
            </div>
            <button className={`p-2 text-zinc-400 ${t.hoverTextH} transition-colors`}>
              <Info size={20} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6">
            <div className="flex justify-center mt-4 mb-2">
              <span className="text-xs font-medium text-zinc-500">Today</span>
            </div>
            {activeChat.messages.map((msg, i) => {
              const isMe = msg.senderId === user.id;
              const showAvatar = !isMe && (i === 0 || activeChat.messages[i - 1].senderId !== msg.senderId);
              return (
                <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                  {showAvatar && <span className="text-xs text-zinc-500 mb-1.5 ml-1">{activeUser.name}</span>}
                  <div className={`relative max-w-[70%] sm:max-w-[60%] px-4 py-3 rounded-2xl text-[14px] leading-relaxed flex flex-col ${
                    isMe ? 'bg-blue-600 text-white rounded-tr-sm' : `${t.chatBubbleThem} rounded-tl-sm`
                  }`}>
                    <span className="whitespace-pre-wrap mb-1">{msg.text}</span>
                    <div className={`flex items-center gap-1.5 self-end text-[10px] ${isMe ? 'text-blue-200' : 'text-zinc-500'}`}>
                      {msg.timestamp}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className={`p-5 pt-2 ${dark ? 'bg-[#0f0f11]' : 'bg-white'}`}>
            <form onSubmit={handleSendMessage} className={`flex items-center gap-3 ${t.threadInput} rounded-full p-2 pl-4 border transition-colors shadow-sm`}>
              <button type="button" className={`p-1.5 text-zinc-400 ${t.hoverTextH} transition-colors ${dark ? 'bg-zinc-800/50 hover:bg-zinc-700/50 border-zinc-700/50' : 'bg-zinc-100 hover:bg-zinc-200 border-zinc-200'} rounded-full border`}>
                <Plus size={16} />
              </button>
              <input
                value={inputText}
                onChange={e => setInputText(e.target.value)}
                className={`flex-1 bg-transparent px-2 py-2 text-sm ${t.textH} outline-none placeholder:text-zinc-500`}
                placeholder="Type a message..."
              />
              <div className="flex items-center gap-2 pr-1">
                <button type="button" className="p-2 text-zinc-500 hover:text-zinc-400 transition-colors">
                  <Smile size={20} />
                </button>
                <button
                  type="submit"
                  disabled={!inputText.trim()}
                  className="w-10 h-10 rounded-full bg-blue-600 flex items-center justify-center text-white hover:bg-blue-500 disabled:opacity-50 transition-colors shadow-md"
                >
                  <ArrowUp size={18} strokeWidth={2.5} />
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : (
        <div className={`flex-1 flex flex-col items-center justify-center text-zinc-500 ${dark ? 'bg-[#0f0f11]' : 'bg-white'}`}>
          <div className={`w-16 h-16 rounded-2xl ${dark ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-50 border-zinc-200'} flex items-center justify-center mb-4 border`}>
            <Search size={24} className={dark ? 'text-zinc-600' : 'text-zinc-400'} />
          </div>
          <p>Select a conversation</p>
        </div>
      )}
    </div>
  );
}
