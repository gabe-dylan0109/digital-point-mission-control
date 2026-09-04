import type { ViewId } from './types';

export const VIEW_IDS: readonly ViewId[] = [
  'board', 'armory', 'timeline', 'messages', 'vault', 'ops', 'finance', 'recorder',
];

/** Canonical App Router href for each module. Board is the dashboard index. */
export const VIEW_HREF: Record<ViewId, string> = {
  board: '/',
  ops: '/ops',
  armory: '/armory',
  timeline: '/timeline',
  messages: '/messages',
  finance: '/finance',
  vault: '/vault',
  recorder: '/recorder',
};

export function parseViewParam(raw: string | null): ViewId {
  if (raw && (VIEW_IDS as readonly string[]).includes(raw)) return raw as ViewId;
  return 'board';
}

export function viewFromPathname(pathname: string): ViewId {
  const path = pathname.replace(/\/+$/, '') || '/';
  const match = (Object.entries(VIEW_HREF) as [ViewId, string][]).find(([, href]) => href === path);
  return match?.[0] ?? 'board';
}

/**
 * Same L2 predicates as the previous currentView mount guard.
 * Do not widen or narrow — this is a structural move, not an RBAC change.
 */
export function isViewPermitted(view: ViewId, isTier1: boolean, isTier2: boolean): boolean {
  if (view === 'vault' && !isTier1) return false;
  if (view === 'recorder' && !isTier1) return false;
  if (view === 'finance' && !isTier1 && !isTier2) return false;
  return true;
}
