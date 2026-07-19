'use client';

import { useState } from 'react';
import type { Task, TaskStatus, User } from '../lib/types';
import { USERS, DEPARTMENT_LABELS, normalizeTask, selectAssignableUsers, isExecutive } from '../lib/data';
import { CircleDashed, Timer, Eye, CheckCircle2, X, AlertTriangle } from 'lucide-react';

const ALL_STATUSES: { key: TaskStatus; label: string; tier3Label?: string; icon: React.ElementType }[] = [
  { key: 'backlog',     label: 'Backlog',     icon: CircleDashed },
  { key: 'in_progress', label: 'In Progress', icon: Timer },
  { key: 'review',      label: 'Review',      icon: Eye },
  { key: 'deployed',    label: 'Deployed',    tier3Label: 'Completed', icon: CheckCircle2 },
];

// Department UI chips render off the closed taxonomy (lib/types#Department)
// via DEPARTMENT_LABELS — the single source of truth for display labels.
const DEPARTMENTS = Object.values(DEPARTMENT_LABELS).filter(label => label !== DEPARTMENT_LABELS.unassigned);


interface TaskPanelProps {
  task: Task;
  currentUser: User;
  dark: boolean;
  showDelete?: boolean;
  onClose: () => void;
  onUpdate: (task: Task) => void;
  onDelete?: (id: string) => void;
}

export default function TaskPanel({ task, currentUser, dark, showDelete, onClose, onUpdate, onDelete }: TaskPanelProps) {
  const panel = dark ? 'bg-[#121212] border-zinc-800' : 'bg-white border-zinc-200';
  const input = dark ? 'bg-[#1a1a1a] border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900';
  const label = dark ? 'text-zinc-400' : 'text-zinc-500';

  // normalizeTask() guarantees a crash-proof default: any task with a
  // missing/unknown department is coerced to 'Unassigned' + unmapped: true.
  const [draftTask, setDraftTask] = useState<Task>(() => normalizeTask(task));
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);


  const assignee = USERS.find(u => u.id === draftTask.assigneeId);

  const updateDraft = (patch: Partial<Task>) => {
    setDraftTask(prev => ({ ...prev, ...patch }));
  };

  const handleSave = () => {
    // Defense: Guard clause against unauthorized mutation
    if (!isExecutive(currentUser)) {
      const allowed = selectAssignableUsers(currentUser, draftTask.department);
      if (draftTask.assigneeId !== task.assigneeId && !allowed.find(u => u.id === draftTask.assigneeId)) {
        console.error('ACCESS_DENIED: Unauthorized reassignment attempt');
        return;
      }
    }
    onUpdate(draftTask);
    onClose();
  };

  const handleDeleteConfirm = () => {
    if (onDelete) {
      onDelete(task.id);
    }
    setShowDeleteConfirm(false);
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className={`fixed right-0 top-0 bottom-0 z-50 w-full max-w-md border-l overflow-y-auto ${panel}`}>
        <div className="p-6">
          <div className="flex items-center justify-between mb-6">
            <span className={`font-mono text-sm ${label}`}>{task.id}</span>
            <div className="flex items-center gap-3">
              {showDelete && onDelete && (
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className="text-[10px] font-bold tracking-wider text-red-400 hover:text-red-300 uppercase"
                >
                  Delete Task
                </button>
              )}
              <button onClick={onClose} className={`${label} hover:text-white transition-colors`}>
                <X size={18} />
              </button>
            </div>
          </div>

          <input
            value={draftTask.title}
            onChange={e => updateDraft({ title: e.target.value })}
            className={`w-full rounded-xl border px-4 py-3 text-lg font-semibold outline-none focus:border-zinc-500 mb-6 ${input}`}
          />

          <div className="space-y-5">
            <div>
              <label className={`block text-xs font-medium mb-2 ${label}`}>Status</label>
              <div className="flex flex-wrap gap-2">
                {ALL_STATUSES.map(s => {
                  const displayLabel = s.key === 'deployed' && currentUser.tier.includes('Tier 3') ? 'Completed' : s.label;
                  return (
                    <button
                      key={s.key}
                      onClick={() => updateDraft({ status: s.key })}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        draftTask.status === s.key
                          ? 'bg-white text-black'
                          : dark ? 'bg-zinc-800 text-zinc-400 hover:text-zinc-200' : 'bg-zinc-100 text-zinc-500'
                      }`}
                    >
                      <s.icon size={12} />
                      {displayLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1.5 ${label}`}>Assignee</label>
              {isExecutive(currentUser) ? (
                <select
                  value={draftTask.assigneeId}
                  onChange={e => updateDraft({ assigneeId: e.target.value })}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-pointer ${input}`}
                >
                  {selectAssignableUsers(currentUser, draftTask.department).map((u: User) => (
                    <option key={u.id} value={u.id}>{u.name} — {u.role}</option>
                  ))}
                </select>
              ) : (
                <div className={`w-full rounded-xl border px-3.5 py-2.5 text-sm ${input} flex items-center gap-3`}>
                  <span className="font-semibold">{assignee ? assignee.name : 'Unassigned'}</span>
                  {assignee && (
                    <span className="text-xs text-zinc-500">{assignee.role}</span>
                  )}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <label className={`block text-xs font-medium ${label}`}>Department</label>
                {draftTask.unmapped && (
                  <span className="flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                    <AlertTriangle size={10} />
                    Unmapped
                  </span>
                )}
              </div>
              {isExecutive(currentUser) ? (
                <select
                  value={draftTask.department}
                  onChange={e => updateDraft({ department: e.target.value, unmapped: false })}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-pointer ${input}`}
                >
                  {draftTask.unmapped && (
                    <option value={DEPARTMENT_LABELS.unassigned}>{DEPARTMENT_LABELS.unassigned}</option>
                  )}
                  {DEPARTMENTS.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              ) : (
                <div className={`w-full rounded-xl border px-3.5 py-2.5 text-sm ${input}`}>
                  {draftTask.department}
                </div>
              )}
            </div>


            <div>
              <label className={`block text-xs font-medium mb-1.5 ${label}`}>Due Date</label>
              <input
                type="date"
                defaultValue={task.dueDate}
                onChange={e => updateDraft({ dueDate: e.target.value })}
                disabled={!isExecutive(currentUser)}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${isExecutive(currentUser) ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'} ${input}`}
              />
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1.5 ${label}`}>Description</label>
              <textarea
                value={draftTask.description || ''}
                onChange={e => updateDraft({ description: e.target.value })}
                placeholder="Add description..."
                rows={4}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none resize-none ${input}`}
              />
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1.5 ${label}`}>External resource URL</label>
              <input
                value={draftTask.externalUrl || ''}
                onChange={e => updateDraft({ externalUrl: e.target.value })}
                placeholder="https://..."
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
              />
            </div>
          </div>

          <button
            onClick={handleSave}
            className="mt-8 w-full rounded-xl bg-white text-black font-bold py-2.5 text-sm hover:bg-zinc-200 transition-colors uppercase tracking-wide"
          >
            Save Changes
          </button>

          {/* Delete Confirmation Modal */}
          {showDeleteConfirm && (
            <>
              <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" />
              <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none`}>
                <div className={`rounded-2xl border p-6 w-full max-w-sm pointer-events-auto ${panel}`}>
                  <h2 className={`text-lg font-bold mb-2 ${label === 'text-zinc-400' ? 'text-white' : 'text-zinc-900'}`}>
                    Delete Task?
                  </h2>
                  <p className={`text-sm mb-6 ${label}`}>
                    Are you sure you want to delete this task? This action cannot be undone.
                  </p>
                  <div className="flex gap-3 justify-end">
                    <button
                      onClick={() => setShowDeleteConfirm(false)}
                      className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                        dark ? 'bg-zinc-800 text-white hover:bg-zinc-700' : 'bg-zinc-100 text-black hover:bg-zinc-200'
                      }`}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleDeleteConfirm}
                      className="rounded-xl px-4 py-2.5 text-sm font-semibold bg-red-500 text-white hover:bg-red-600 transition-colors"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
