'use client';

import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, X } from 'lucide-react';
import type { ProjectRow } from '../app/actions/project.actions';

/** Statuses the Change Status modal may assign. Matches the product CHECK target plus ARCHIVED. */
export const ASSIGNABLE_PROJECT_STATUSES = ['ACTIVE', 'COMPLETED', 'CANCELLED', 'ARCHIVED'] as const;
export type AssignableProjectStatus = typeof ASSIGNABLE_PROJECT_STATUSES[number];

export function toAssignableStatus(status: string): AssignableProjectStatus {
  if (status === 'COMPLETED' || status === 'COMPLETE') return 'COMPLETED';
  if (status === 'ARCHIVED') return 'ARCHIVED';
  if (status === 'CANCELLED') return 'CANCELLED';
  return 'ACTIVE';
}

interface ProjectStatusTriggerProps {
  project: ProjectRow;
  dark: boolean;
  onChangeStatus: (project: ProjectRow) => void;
}

/**
 * Three-dot overflow on a project lane header. Parent mounts this only
 * for Tier 1 — this trigger does not re-check clearance.
 */
export function ProjectStatusTrigger({ project, dark, onChangeStatus }: ProjectStatusTriggerProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handlePointer(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const menuBg = dark ? 'bg-zinc-950 border-zinc-800' : 'bg-white border-zinc-200';
  const menuItem = dark
    ? 'text-zinc-200 hover:bg-zinc-900'
    : 'text-zinc-800 hover:bg-zinc-100';

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={`Project actions for ${project.title}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(open => !open)}
        className={`rounded-md p-1 transition-colors ${
          dark ? 'text-zinc-500 hover:bg-zinc-900 hover:text-white' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-900'
        }`}
      >
        <MoreHorizontal size={16} />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className={`absolute right-0 top-full z-40 mt-1 min-w-[11rem] rounded-xl border py-1 shadow-lg ${menuBg}`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onChangeStatus(project);
            }}
            className={`block w-full px-3 py-2 text-left text-xs font-medium ${menuItem}`}
          >
            Change Status
          </button>
        </div>
      )}
    </div>
  );
}

interface ProjectStatusModalProps {
  project: ProjectRow;
  dark: boolean;
  isPending: boolean;
  error: string | null;
  onConfirm: (next: AssignableProjectStatus) => void;
  onClose: () => void;
}

export function ProjectStatusModal({
  project,
  dark,
  isPending,
  error,
  onConfirm,
  onClose,
}: ProjectStatusModalProps) {
  const [draftStatus, setDraftStatus] = useState<AssignableProjectStatus>(
    toAssignableStatus(project.status)
  );

  const currentAssignable = toAssignableStatus(project.status);
  const hasChange = draftStatus !== currentAssignable;
  const isCancel = draftStatus === 'CANCELLED';

  const input = dark
    ? 'bg-bgPanel border-zinc-800 text-white'
    : 'bg-white border-zinc-200 text-slate-900';
  const text = dark ? 'text-white' : 'text-zinc-900';
  const sub = dark ? 'text-zinc-500' : 'text-slate-500';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => { if (!isPending) onClose(); }}
    >
      <div
        onClick={e => e.stopPropagation()}
        className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl ${
          dark ? 'bg-bgModal border-zinc-800' : 'bg-white border-zinc-200'
        }`}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className={`text-xl font-semibold ${text}`}>Change project status</h2>
            <p className={`mt-0.5 text-xs ${sub}`}>
              [{project.display_key}] {project.title} · Tier 1 command authority.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={isPending} className={sub}>
            <X size={20} />
          </button>
        </div>

        <label className={`mb-2 block text-xs font-bold ${sub}`}>Status</label>
        <select
          value={draftStatus}
          onChange={e => setDraftStatus(e.target.value as AssignableProjectStatus)}
          disabled={isPending}
          className={`dp-select mb-4 w-full rounded-2xl border px-4 py-3 text-sm outline-none ${input} disabled:opacity-50`}
        >
          {ASSIGNABLE_PROJECT_STATUSES.map(status => (
            <option key={status} value={status}>
              {status.replace('_', ' ')}
            </option>
          ))}
        </select>

        {isCancel && (
          <div className="mb-4 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3">
            <p className="text-sm font-medium text-rose-400">
              Cancelling this project claws back any unspent budget as a reversing ledger entry.
              Tasks stay attached. This is not a hard delete.
            </p>
          </div>
        )}

        {error && <p className="mb-3 text-xs font-medium text-rose-400">{error}</p>}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className={`rounded-2xl px-4 py-2 text-sm font-medium ${sub}`}
          >
            Back
          </button>
          <button
            type="button"
            onClick={() => onConfirm(draftStatus)}
            // Parent routes CANCELLED → cancelProject, else → updateProjectStatus.
            disabled={isPending || !hasChange}
            className={`rounded-2xl px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${
              isCancel ? 'bg-rose-600' : 'bg-gradient-to-r from-cyan-500 to-blue-600'
            }`}
          >
            {isPending ? 'Saving…' : 'Confirm Status Change'}
          </button>
        </div>
      </div>
    </div>
  );
}
