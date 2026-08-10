'use client';

import { useMemo, useState } from 'react';
import type { Task, User } from '../../lib/types';
import type { TopologyNode, TaskPriority as TopoPriority } from '../../types/topology';
import { toDepartmentSlug, DEPARTMENT_LABELS } from '../../lib/data';
import TopologyCanvas from './TopologyCanvas';
import {
  TimeDepthPrism,
  useTimeDepthLayout,
  prismColorFor,
  DEFAULT_DATE_WINDOW,
  type DateWindow,
} from './encodings/TimeDepthPrism';

/**
 * TimeDepthView — host wrapper for Encoding 01.
 *
 * Owns three things the encoding and the shell deliberately do not:
 *   1. Task[] -> TopologyNode[] mapping (including the priority case fix)
 *   2. The RBAC pre-filter (L1 DOM exclusion)
 *   3. The date-window scrubber
 *
 * This file is what MissionBoard dynamically imports, so ALL of the above
 * plus the entire three.js payload stay out of the Kanban route's bundle.
 */

/**
 * DB priority is UPPERCASE ('HIGH'); the topology contract is lowercase.
 *
 * An explicit lookup, not `.toLowerCase() as TopoPriority`. A blind cast
 * silences the compiler while letting any unexpected value through — it would
 * then match none of derive.ts's branches and fall to a default, giving a node
 * a priority the database never assigned. This maps only known values and
 * routes everything else to an explicit fallback.
 */
const PRIORITY_MAP: Record<string, TopoPriority> = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
  // Lowercase accepted too, so the mapping survives a future column migration
  // in either direction.
  low: 'low',
  medium: 'medium',
  high: 'high',
  critical: 'critical',
};

function toTopoPriority(raw: string | null | undefined): TopoPriority {
  if (!raw) return 'medium';
  return PRIORITY_MAP[raw] ?? PRIORITY_MAP[raw.toUpperCase()] ?? 'medium';
}

/** Day-aligned overdue test. Null due date is NEVER overdue — it is undated. */
function computeIsOverdue(dueDate: string | null, status: string): boolean {
  if (!dueDate) return false;
  // A deployed task is finished; it cannot be late.
  if (status === 'deployed') return false;
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime();
}

export interface TimeDepthViewProps {
  tasks: Task[];
  currentUser: User;
  allProfiles: { id: string; full_name: string }[];
  onSelectTask: (task: Task) => void;
  /** Surfaced when the upstream task fetch failed. */
  error?: string | null;
  isLoading?: boolean;
}

export default function TimeDepthView({
  tasks,
  currentUser,
  allProfiles,
  onSelectTask,
  error = null,
  isLoading = false,
}: TimeDepthViewProps) {
  const [window, setWindow] = useState<DateWindow>(DEFAULT_DATE_WINDOW);

  const nameById = useMemo(
    () => new Map(allProfiles.map(p => [p.id, p.full_name])),
    [allProfiles]
  );

  const isTier1 = useMemo(() => {
    const t = currentUser.tier;
    return typeof t === 'number' ? t === 1 : String(t).includes('Tier 1');
  }, [currentUser.tier]);

  const nodes: TopologyNode[] = useMemo(() => {
    // Subtask roll-up, computed once rather than per-node inside the map.
    const subByParent = new Map<string, { total: number; done: number }>();
    for (const t of tasks) {
      if (!t.parentTaskId) continue;
      const agg = subByParent.get(t.parentTaskId) ?? { total: 0, done: 0 };
      agg.total += 1;
      if (t.status === 'deployed') agg.done += 1;
      subByParent.set(t.parentTaskId, agg);
    }

    return tasks
      .map<TopologyNode>(task => {
        const slug = toDepartmentSlug(task.department);
        // DP-FIND-81 (READ): subByParent is keyed by parentTaskId, which is a
        // uuid. Looking it up by task.id (the display key) never matched, so
        // every topology node reported subtaskTotal 0 — which in turn drove
        // coherence() to its no-subtasks branch and mis-rendered the orb.
        const sub = (task.rowId ? subByParent.get(task.rowId) : undefined) ?? { total: 0, done: 0 };
        const dueDate = task.dueDate ?? null;

        return {
          // NOTE: Task.id is the display_id ('DP-041'), not the row uuid —
          // mapTaskRowToTask sets `id: row.display_id || row.id` and the uuid
          // is not carried onto Task. Both fields therefore hold the display
          // id, which is also what onSelectTask matches on. Documented rather
          // than silently papered over.
          id: task.id,
          ref: task.id,
          title: task.title,
          status: task.status,
          priority: toTopoPriority(task.priority),
          departmentId: slug,
          departmentName: DEPARTMENT_LABELS[slug] ?? task.department,
          assigneeId: task.assigneeId,
          assigneeName: task.assigneeId ? (nameById.get(task.assigneeId) ?? null) : null,
          // GUARDRAIL: undefined -> null. Never substituted with today or
          // created_at; a null routes to the UNDATED band.
          dueDate,
          createdAt: new Date().toISOString(),
          subtaskTotal: sub.total,
          subtaskDone: sub.done,
          isOverdue: computeIsOverdue(dueDate, task.status),
          // Read DIRECTLY from public.tasks.classification, plumbed through
          // TaskRow -> mapTaskRowToTask -> Task. The previous derivation from
          // the department slug is gone: it was only ever a stand-in, and it
          // would silently disagree with the column the moment a task is
          // classified executive WITHOUT sitting in Executive Ops — which the
          // schema explicitly permits, since classification and department are
          // independent columns.
          classification: task.classification,
        };
      })
      // RLS-PARITY: mirrored by policy tasks_classification_tier1_only
      // L1 DOM exclusion. This is a RENDERING optimisation, not the security
      // control — the RESTRICTIVE policy above is what actually withholds the
      // rows. If this filter were removed, a non-Tier-1 viewer would still
      // receive nothing, because the database never sends executive rows.
      .filter(n => n.classification !== 'executive' || isTier1);
  }, [tasks, nameById, isTier1]);

  const layout = useTimeDepthLayout(nodes, window);

  const handleSelectNode = (nodeId: string) => {
    const task = tasks.find(t => t.id === nodeId);
    if (task) onSelectTask(task);
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-3">
      <TopologyCanvas
        nodes={nodes}
        positions={layout.positions}
        onSelectNode={handleSelectNode}
        colorFor={prismColorFor}
        error={error}
        isLoading={isLoading}
      >
        <TimeDepthPrism nodes={nodes} layout={layout} />
      </TopologyCanvas>

      {/* ── DATE WINDOW SCRUBBER ────────────────────────────────────────
          Rescales the X domain. Nodes spring to their new coordinates rather
          than teleporting — see NodeGroup in TopologyCanvas. */}
      <div
        className="flex flex-wrap items-center gap-4 rounded-2xl border border-white/10 px-4 py-3 backdrop-blur-md"
        style={{ background: 'rgba(5,7,13,0.55)' }}
      >
        <div className="flex items-center gap-2">
          <label htmlFor="topo-past" className="text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--topo-rose)' }}>
            Past
          </label>
          <input
            id="topo-past"
            type="range"
            min={7}
            max={180}
            step={1}
            value={window.pastDays}
            onChange={e => setWindow(w => ({ ...w, pastDays: Number(e.target.value) }))}
            className="w-28 accent-rose-500"
          />
          <span className="w-12 font-mono text-[11px]" style={{ color: 'var(--topo-muted)' }}>
            {window.pastDays}d
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="topo-future" className="text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--topo-cyan)' }}>
            Future
          </label>
          <input
            id="topo-future"
            type="range"
            min={7}
            max={365}
            step={1}
            value={window.futureDays}
            onChange={e => setWindow(w => ({ ...w, futureDays: Number(e.target.value) }))}
            className="w-28 accent-cyan-500"
          />
          <span className="w-12 font-mono text-[11px]" style={{ color: 'var(--topo-muted)' }}>
            {window.futureDays}d
          </span>
        </div>

        <button
          type="button"
          onClick={() => setWindow(DEFAULT_DATE_WINDOW)}
          className="rounded-full border border-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-white/70 transition-colors hover:text-white"
        >
          Reset
        </button>

        <span className="ml-auto font-mono text-[11px]" style={{ color: 'var(--topo-muted)' }}>
          {layout.datedCount} dated
          {layout.undatedCount > 0 && ` · ${layout.undatedCount} undated`}
        </span>
      </div>
    </div>
  );
}
