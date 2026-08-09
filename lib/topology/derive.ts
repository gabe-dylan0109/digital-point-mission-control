/**
 * Pure derivation helpers for the 3D topology.
 *
 * These are the SINGLE source of truth for every visual quantity derived from
 * a TopologyNode. No spatial encoding may recompute any of them inline — an
 * encoding that inlines `subtaskDone / subtaskTotal` will drift from this file
 * the moment one branch changes, and the drift is invisible because both
 * produce a plausible number.
 *
 * Pure by contract: no THREE import, no clock, no randomness, no I/O. Every
 * function is a total function of its input node, so it is testable in
 * isolation and safe to call inside a render or a useMemo.
 *
 * PATH NOTE: specified as `src/lib/topology/derive.ts`; placed at
 * `lib/topology/derive.ts` because this project has no `src/` directory.
 * See types/topology.ts for the full rationale.
 */

import type { TopologyNode } from '../../types/topology';

/**
 * Structural completeness, 0..1 — drives how tightly an orb's point cloud
 * holds its shell (1 = tight sphere, 0 = diffuse cloud).
 *
 * A node with no subtasks has no completion ratio to report, so it is NOT
 * treated as 0% (which would render an unstarted task and a fully-diffuse
 * cloud identically). Deployed-with-no-subtasks is complete (1); anything
 * else with no subtasks sits at a deliberate 0.35 — visibly indeterminate
 * rather than falsely empty.
 */
export function coherence(node: TopologyNode): number {
  return node.subtaskTotal === 0
    ? (node.status === 'deployed' ? 1 : 0.35)
    : node.subtaskDone / node.subtaskTotal;
}

/**
 * World-space orb radius. Grows with subtask count so structurally larger
 * work reads as physically larger, clamped at 16 subtasks so one outlier
 * cannot dominate the scene's bounding sphere and push the auto-fit camera
 * far enough to shrink everything else.
 *
 *   0 subtasks  -> 0.420
 *   16+         -> 1.140
 */
export function radius(node: TopologyNode): number {
  return 0.42 + Math.min(node.subtaskTotal, 16) * 0.045;
}

/**
 * Emissive intensity by priority. Feeds the bloom threshold: only `critical`
 * (1) clears it strongly, so bloom stays a signal rather than a wash.
 */
export function emissive(node: TopologyNode): number {
  switch (node.priority) {
    case 'low': return 0.28;
    case 'medium': return 0.45;
    case 'high': return 0.7;
    case 'critical': return 1;
  }
}

/**
 * Pulse frequency in Hz. Non-zero ONLY for high and critical, so a resting
 * board is visually still — which is also what keeps `frameloop="demand"`
 * honest: a scene of low/medium nodes has nothing to animate and issues no
 * frames.
 *
 * Callers must force this to 0 under prefers-reduced-motion.
 */
export function pulseHz(node: TopologyNode): number {
  if (node.priority === 'critical') return 0.9;
  if (node.priority === 'high') return 0.45;
  return 0;
}
