/**
 * 3D Topology data contract — Phase 4 foundation.
 *
 * PATH NOTE: the directive specified `src/types/topology.ts`. This project has
 * NO `src/` directory — `app/`, `components/`, `lib/` and `types/` all sit at
 * the root, and tsconfig maps `@/*` to `./*` (the root), not to `src/`. A
 * `src/` tree here would be structurally orphaned: Next.js only treats `src/`
 * specially when `src/app` exists, so it would compile but fragment the
 * codebase and make `@/` imports read `@/src/types/...`. The file CONTENTS
 * below are exactly as specified; only the directory follows the established
 * convention.
 *
 * ── CONTRACT vs LIVE SCHEMA — read before mapping ──────────────────────────
 * Verified against supabase/migrations (not inferred from the UI):
 *
 *   public.tasks.priority is UPPERCASE, CHECK-constrained to
 *   ('LOW','MEDIUM','HIGH','CRITICAL'). TaskPriority below is LOWERCASE, as
 *   specified. These are NOT the same vocabulary — any mapper reading a task
 *   row MUST lowercase before it satisfies this contract, and MUST uppercase
 *   before writing back. A direct assignment type-checks only because both
 *   are `string` at the DB boundary; it would produce a node whose priority
 *   matches none of the derive.ts branches and silently falls to the default.
 *
 *   public.tasks.status IS already lowercase and matches TaskStatus exactly.
 *
 *   There is NO departments table and no tasks.department_id column —
 *   tasks.department is a plain text label. `departmentId` is therefore the
 *   canonical Department SLUG and `departmentName` its display label. Nothing
 *   here implies a foreign key that does not exist.
 *
 *   TopologyEdge.kind includes 'blocks', but NO blocking/dependency column or
 *   table exists in the live schema. Only 'subtask_of' is derivable today
 *   (from tasks.parent_task_id). 'blocks' is reserved by the contract and is
 *   currently unpopulatable — see the report accompanying this change.
 */

export type Tier = 1 | 2 | 3;
export type TaskStatus = 'backlog' | 'in_progress' | 'review' | 'deployed';
export type TaskPriority = 'low' | 'medium' | 'high' | 'critical';

export interface TopologyNode {
  id: string; // uuid
  ref: string; // 'DP-041'
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  departmentId: string;
  departmentName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null; // ISO-8601
  createdAt: string; // ISO-8601
  subtaskTotal: number;
  subtaskDone: number;
  isOverdue: boolean; // computed server-side
  classification: 'standard' | 'executive';
}

export interface TopologyEdge {
  sourceId: string;
  targetId: string;
  kind: 'blocks' | 'subtask_of';
}

export interface TopologyGraph {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  generatedAt: string;
}
