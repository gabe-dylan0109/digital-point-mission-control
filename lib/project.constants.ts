/**
 * Project status vocabulary — deliberately OUTSIDE app/actions/project.actions.ts.
 *
 * A 'use server' module turns every value export into a Server Action
 * reference. Client components (Mission Board, Vault, Ledger) need these
 * predicates at render time without a network hop.
 *
 * Staged CHECK (20260902233610_add_project_status): adds CANCELLED and
 * COMPLETED. Live rows may still hold ON_HOLD / COMPLETE / ARCHIVED from
 * 20260814120000 — those literals stay in this union so reads typecheck.
 *
 * Product / clawback vocabulary (lib/types.ts ProjectStatus):
 *   'ACTIVE' | 'COMPLETED' | 'CANCELLED'
 */

export const PROJECT_STATUS = {
  ACTIVE: 'ACTIVE',
  ON_HOLD: 'ON_HOLD',
  COMPLETE: 'COMPLETE',
  COMPLETED: 'COMPLETED',
  ARCHIVED: 'ARCHIVED',
  CANCELLED: 'CANCELLED',
} as const;

export type ProjectStatus = typeof PROJECT_STATUS[keyof typeof PROJECT_STATUS];

/** Statuses that remain on Mission Board / My Desk / task pickers. */
export const DAILY_OPERATOR_PROJECT_STATUSES: readonly ProjectStatus[] = [
  PROJECT_STATUS.ACTIVE,
  PROJECT_STATUS.ON_HOLD,
];

/**
 * Hidden from daily operator views. COMPLETE is the live-schema spelling;
 * COMPLETED is the requested alias once the CHECK is widened.
 */
export const CLOSED_PROJECT_STATUSES: readonly ProjectStatus[] = [
  PROJECT_STATUS.CANCELLED,
  PROJECT_STATUS.COMPLETED,
  PROJECT_STATUS.COMPLETE,
  PROJECT_STATUS.ARCHIVED,
];

export const PROJECT_CLAWBACK_CATEGORY = 'Project Cancelled: Unspent Funds Clawback';

export function isDailyOperatorProjectStatus(status: string): boolean {
  return (DAILY_OPERATOR_PROJECT_STATUSES as readonly string[]).includes(status);
}

export function isCancellableProjectStatus(status: string): boolean {
  return status === PROJECT_STATUS.ACTIVE || status === PROJECT_STATUS.ON_HOLD;
}
