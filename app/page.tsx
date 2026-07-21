'use client';

import { useState, useEffect } from 'react';
import type { User, Task, DMThread, ViewId } from '../lib/types';
import { USERS, AUTH_MAP, INITIAL_TASKS, INITIAL_DM_THREADS, AUDIT_LOG, type AuditLogEntry } from '../lib/data';

import LoginPage from '../components/LoginPage';
import Sidebar from '../components/Sidebar';
import MissionBoard from '../components/MissionBoard';
import Armory from '../components/Armory';
import TimelineCalendar from '../components/TimelineCalendar';
import MessagesView from '../components/MessagesView';
import ExecutiveVault from '../components/ExecutiveVault';
import ProfileModal from '../components/ProfileModal';
import DepartmentOps from '../components/DepartmentOps';
import CommandPalette from '../components/CommandPalette';

export default function App() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [currentUser, setCurrentUser] = useState<User>(USERS[2]); // Rodney default
  const [currentView, setCurrentView] = useState<ViewId>('board');
  const [tasks, setTasks] = useState<Task[]>(INITIAL_TASKS);
  const [dmThreads, setDmThreads] = useState<DMThread[]>(INITIAL_DM_THREADS);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>(AUDIT_LOG);
  const [dark, setDark] = useState(true);
  const [showProfile, setShowProfile] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  // Route-change dismount for the Profile modal. This app has no Next.js
  // routing (single-page, client-state views), so usePathname() would
  // never re-fire on a view switch — currentView is the signal that
  // actually changes on navigation, and showProfile/currentView are
  // already colocated here.
  useEffect(() => {
    setShowProfile(false);
  }, [currentView]);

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

  const handleAddAuditEntry = (entry: AuditLogEntry) => {
    setAuditLog(prev => [...prev, entry]);
  };

  if (!loggedIn) {
    return (
      <LoginPage
        dark={dark}
        onToggleTheme={() => setDark(d => !d)}
        onLogin={handleLogin}
      />
    );
  }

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
      <main className="flex-1 overflow-hidden flex flex-col pb-16 md:pb-0">
        {currentView === 'board' && (
          <MissionBoard
            currentUser={currentUser}
            tasks={tasks}
            setTasks={fn => setTasks(fn)}
            dark={dark}
            auditLog={auditLog}
            onAddAuditEntry={handleAddAuditEntry}
          />
        )}
        {currentView === 'ops' && (
          <DepartmentOps
            currentUser={currentUser}
            tasks={tasks}
            dark={dark}
            onAddTask={newTask => setTasks(prev => [...prev, newTask])}
            onUpdateTask={updatedTask => setTasks(prev => prev.map(t => t.id === updatedTask.id ? updatedTask : t))}
            onDeleteTask={taskId => setTasks(prev => prev.filter(t => t.id !== taskId))}
          />
        )}
        {currentView === 'armory' && <Armory dark={dark} />}
        {currentView === 'timeline' && (
          <TimelineCalendar currentUser={currentUser} tasks={tasks} setTasks={fn => setTasks(fn)} dark={dark} />
        )}
        {currentView === 'messages' && (
          <MessagesView
            user={currentUser}
            dmThreads={dmThreads}
            setDmThreads={setDmThreads}
            dark={dark}
            tasks={tasks}
          />
        )}
        {currentView === 'vault' && (
          <ExecutiveVault
            currentUser={currentUser}
            dark={dark}
            auditLog={auditLog}
            tasks={tasks}
            onAddTask={newTask => setTasks(prev => [...prev, newTask])}
            onUpdateTask={updatedTask => setTasks(prev => prev.map(t => t.id === updatedTask.id ? updatedTask : t))}
            onDeleteTask={taskId => setTasks(prev => prev.filter(t => t.id !== taskId))}
          />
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
