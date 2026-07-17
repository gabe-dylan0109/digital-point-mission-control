'use client';

import { useState, useEffect } from 'react';
import type { User, Task, ChatThread, ViewId } from '../lib/types';
import { USERS, AUTH_MAP, INITIAL_TASKS } from '../lib/data';

const INITIAL_GLOBAL_CHATS: Record<string, ChatThread[]> = {
  'u-rodney': [
    {
      userId: 'u-duke',
      name: 'Duke',
      initials: 'DK',
      department: 'Executive Ops',
      unread: 0,
      messages: [
        { id: 'rodney-duke-1', senderId: 'u-duke', text: 'Auth silos are locked.', timestamp: '10:00 AM', read: true },
        { id: 'rodney-duke-2', senderId: 'u-rodney', text: 'good', timestamp: '05:45', read: true },
        { id: 'rodney-duke-3', senderId: 'u-rodney', text: 'boss', timestamp: '05:53', read: true },
      ],
    },
    {
      userId: 'u-nadia',
      name: 'Nadia',
      initials: 'NA',
      department: 'Comms & PR',
      unread: 1,
      messages: [
        { id: 'rodney-nadia-1', senderId: 'u-nadia', text: 'hello', timestamp: '05:54', read: false },
      ],
    },
  ],
  'u-dylan': [
    {
      userId: 'u-duke',
      name: 'Duke',
      initials: 'DK',
      department: 'Executive Ops',
      unread: 0,
      messages: [
        { id: 'dylan-duke-1', senderId: 'u-duke', text: 'Can you finalize the launch brief by 4pm?', timestamp: '09:18', read: true },
        { id: 'dylan-duke-2', senderId: 'u-dylan', text: 'I’ll review it after the board sync.', timestamp: '09:21', read: true },
      ],
    },
    {
      userId: 'u-rodney',
      name: 'Rodney',
      initials: 'RD',
      department: 'Software',
      unread: 0,
      messages: [
        { id: 'dylan-rodney-1', senderId: 'u-rodney', text: 'The auth flow is ready for testing.', timestamp: '08:12', read: true },
        { id: 'dylan-rodney-2', senderId: 'u-dylan', text: 'Great, send the link.', timestamp: '08:15', read: true },
      ],
    },
  ],
  'u-duke': [
    {
      userId: 'u-dylan',
      name: 'Dylan',
      initials: 'DY',
      department: 'Executive Ops',
      unread: 0,
      messages: [
        { id: 'duke-dylan-1', senderId: 'u-dylan', text: 'Let’s sync on the tender timeline.', timestamp: '11:02', read: true },
        { id: 'duke-dylan-2', senderId: 'u-duke', text: 'I’ve got the draft ready.', timestamp: '11:05', read: true },
      ],
    },
  ],
  'u-nadia': [
    {
      userId: 'u-rodney',
      name: 'Rodney',
      initials: 'RD',
      department: 'Software',
      unread: 0,
      messages: [
        { id: 'nadia-rodney-1', senderId: 'u-rodney', text: 'boss', timestamp: '05:53', read: true },
        { id: 'nadia-rodney-2', senderId: 'u-nadia', text: 'good news on the campaign.', timestamp: '05:55', read: true },
      ],
    },
  ],
  'u-kenneth': [
    {
      userId: 'u-kelvin',
      name: 'Kelvin',
      initials: 'KV',
      department: 'Data',
      unread: 0,
      messages: [
        { id: 'kenneth-kelvin-1', senderId: 'u-kelvin', text: 'Analytics dashboard is live.', timestamp: '14:07', read: true },
        { id: 'kenneth-kelvin-2', senderId: 'u-kenneth', text: 'Excellent, I’ll review the metrics.', timestamp: '14:09', read: true },
      ],
    },
  ],
  'u-kelvin': [
    {
      userId: 'u-kenneth',
      name: 'Kenneth',
      initials: 'KN',
      department: 'Design',
      unread: 0,
      messages: [
        { id: 'kelvin-kenneth-1', senderId: 'u-kenneth', text: 'Need the data schema diagrams.', timestamp: '15:30', read: true },
        { id: 'kelvin-kenneth-2', senderId: 'u-kelvin', text: 'I’ll export them now.', timestamp: '15:32', read: true },
      ],
    },
  ],
};
import LoginPage from '../components/LoginPage';
import Sidebar from '../components/Sidebar';
import MissionBoard from '../components/MissionBoard';
import Armory from '../components/Armory';
import TimelineCalendar from '../components/TimelineCalendar';
import MessagesView from '../components/MessagesView';
import ExecutiveVault from '../components/ExecutiveVault';
import ProfileModal from '../components/ProfileModal';

export default function App() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [currentUser, setCurrentUser] = useState<User>(USERS[2]); // Rodney default
  const [currentView, setCurrentView] = useState<ViewId>('board');
  const [tasks, setTasks] = useState<Task[]>(INITIAL_TASKS);
  const [globalChats, setGlobalChats] = useState<Record<string, ChatThread[]>>(INITIAL_GLOBAL_CHATS);
  const [dark, setDark] = useState(true);
  const [showProfile, setShowProfile] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  const handleLogin = (email: string) => {
    const userId = AUTH_MAP[email];
    const user = USERS.find(u => u.id === userId);
    if (user) {
      setCurrentUser(user);
      setLoggedIn(true);
      setCurrentView('board');
    }
  };

  const handleLogout = () => {
    setLoggedIn(false);
    setCurrentView('board');
    setShowProfile(false);
  };

  const activeTasks = tasks.filter(t => t.assigneeId === currentUser.id && t.status !== 'deployed').length;
  const deployedTasks = tasks.filter(t => t.assigneeId === currentUser.id && t.status === 'deployed').length;

  if (!loggedIn) {
    return (
      <LoginPage
        dark={dark}
        onToggleTheme={() => setDark(d => !d)}
        onLogin={handleLogin}
      />
    );
  }

  const shell = dark ? 'bg-[#0a0a0a] text-zinc-300' : 'bg-zinc-50 text-zinc-700';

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
      />

      <main className="flex-1 overflow-hidden flex flex-col">
        {currentView === 'board' && (
          <MissionBoard currentUser={currentUser} tasks={tasks} setTasks={fn => setTasks(fn)} dark={dark} />
        )}
        {currentView === 'armory' && <Armory dark={dark} />}
        {currentView === 'timeline' && (
          <TimelineCalendar tasks={tasks} setTasks={fn => setTasks(fn)} dark={dark} />
        )}
        {currentView === 'messages' && (
          <MessagesView
            user={currentUser}
            globalChats={globalChats}
            setGlobalChats={setGlobalChats}
            dark={dark}
          />
        )}
        {currentView === 'vault' && <ExecutiveVault dark={dark} />}
      </main>

      {showProfile && (
        <ProfileModal
          user={currentUser}
          activeTasks={activeTasks}
          deployedTasks={deployedTasks}
          dark={dark}
          onClose={() => setShowProfile(false)}
          onUpdate={setCurrentUser}
        />
      )}
    </div>
  );
}
