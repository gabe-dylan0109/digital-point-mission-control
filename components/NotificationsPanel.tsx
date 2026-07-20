'use client';

import React from 'react';
import type { AuditLogEntry } from '../lib/data';
import { X, Check } from 'lucide-react';

interface NotificationsPanelProps {
  notifications: AuditLogEntry[];
  readIds: string[];
  onMarkAsRead: (id: string) => void;
  onMarkAllAsRead: () => void;
  /** Task 4 — deep-link a task-related notification to the Mission Board + Task Drawer. */
  onOpenTask: (taskId: string) => void;
  dark: boolean;
  onClose: () => void;
}

export default function NotificationsPanel({
  notifications,
  readIds,
  onMarkAsRead,
  onMarkAllAsRead,
  onOpenTask,
  dark,
  onClose,
}: NotificationsPanelProps) {
  const panelBg = dark ? 'bg-zinc-950 border-zinc-800 text-zinc-300' : 'bg-white border-zinc-200 text-zinc-800';
  const itemHover = dark ? 'hover:bg-zinc-900/50' : 'hover:bg-zinc-50';
  const unreadBg = dark ? 'bg-indigo-500/10 border-indigo-500/20' : 'bg-indigo-50/50 border-indigo-100';

  // Sort: newest first
  const sorted = [...notifications].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  return (
    <div className={`absolute left-72 bottom-12 z-50 w-80 rounded-2xl border p-4 shadow-2xl ${panelBg} flex flex-col max-h-[400px] overflow-hidden`}>
      <div className="flex items-center justify-between pb-3 border-b border-zinc-800/20 mb-2 shrink-0">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider">Notifications</h3>
          <p className="text-[10px] text-zinc-500 mt-0.5">
            {notifications.filter(n => !readIds.includes(n.id)).length} unread
          </p>
        </div>
        <div className="flex items-center gap-2">
          {notifications.some(n => !readIds.includes(n.id)) && (
            <button
              onClick={onMarkAllAsRead}
              className="text-[10px] font-bold text-indigo-400 hover:text-indigo-300 transition-colors uppercase"
              title="Mark all as read"
            >
              Clear All
            </button>
          )}
          <button onClick={onClose} className="p-1 hover:text-white transition-colors" aria-label="Close panel">
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto space-y-2 pr-1">
        {sorted.length === 0 ? (
          <p className="text-xs text-zinc-500 text-center py-6">No notifications found.</p>
        ) : (
          sorted.map(item => {
            const isRead = readIds.includes(item.id);
            return (
              <div
                key={item.id}
                onClick={() => {
                  if (!isRead) onMarkAsRead(item.id);
                  // Task 4 — deep-link only entries that actually reference a
                  // task (security/ACCESS_DENIED entries never carry a
                  // taskId, so they naturally keep the old mark-as-read-only
                  // behavior below).
                  if (item.taskId) {
                    onOpenTask(item.taskId);
                    onClose();
                  }
                }}
                className={`p-3 rounded-xl border transition-all text-left cursor-pointer flex gap-2 items-start ${
                  isRead ? 'border-transparent opacity-60' : `${unreadBg} border`
                } ${itemHover}`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[9px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 font-semibold shrink-0">
                      {item.type.replace('_', ' ')}
                    </span>
                    <span className="text-[9px] text-zinc-500 font-mono shrink-0">
                      {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-xs leading-normal break-words">{item.message}</p>
                </div>
                {!isRead && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onMarkAsRead(item.id);
                    }}
                    className="p-1 rounded-full hover:bg-indigo-500/20 text-indigo-400 shrink-0"
                    title="Mark read"
                  >
                    <Check size={12} />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
