'use client';

import { createContext, useContext, type Dispatch, type SetStateAction } from 'react';
import type { User, Task } from '../lib/types';
import type { AuditLogEntry } from '../lib/data';

export interface DashboardContextValue {
  currentUser: User;
  tasks: Task[];
  setTasks: Dispatch<SetStateAction<Task[]>>;
  dark: boolean;
  auditLog: AuditLogEntry[];
  onAddAuditEntry: (entry: AuditLogEntry) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onUpdateTask: (t: Task) => void;
}

export const DashboardContext = createContext<DashboardContextValue | null>(null);

export function useDashboard(): DashboardContextValue {
  const ctx = useContext(DashboardContext);
  if (!ctx) {
    throw new Error('useDashboard must be used within DashboardShell');
  }
  return ctx;
}
