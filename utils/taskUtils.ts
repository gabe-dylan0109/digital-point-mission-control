import type { Task } from '../lib/types';

// Departments that mint into their own top-level ID namespace. Every other
// department shares the general 'DP' sequence — matches the existing mock
// data (DP-001..DP-010 span Software/Design/Data/Comms & PR/Executive Ops
// alike, while EX-001/EX-002 are a separate Executive Ops track).
const TOP_LEVEL_PREFIXES: Record<string, string> = {
  'Executive Ops': 'EX',
};
const DEFAULT_PREFIX = 'DP';

/**
 * Mints a strictly monotonic ID for a new top-level (parent) task —
 * DP-BUG-02. Numbering is derived from the highest existing numeric suffix
 * among top-level tasks sharing the same prefix, never randomized.
 */
export function mintTaskId(existingTasks: Task[], department: string): string {
  const prefix = TOP_LEVEL_PREFIXES[department] ?? DEFAULT_PREFIX;
  const highest = existingTasks
    .filter(t => !t.parentTaskId && t.id.startsWith(`${prefix}-`))
    .reduce((max, t) => {
      const n = parseInt(t.id.slice(prefix.length + 1), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
  return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
}

/**
 * Mints a delegated sub-task ID — DP-BUG-03. Strictly inherits the parent's
 * own ID as a namespace (DP-004 -> DP-004.1, DP-004.2, ...) rather than
 * deriving a fresh department-based prefix; a sub-task is not a new
 * top-level sequence.
 */
export function mintSubTaskId(existingTasks: Task[], parentId: string): string {
  const siblingCount = existingTasks.filter(t => t.parentTaskId === parentId).length;
  return `${parentId}.${siblingCount + 1}`;
}
