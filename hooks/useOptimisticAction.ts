'use client';

import { useCallback, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

/**
 * useOptimisticAction — one contract for optimistic mutations.
 *
 * ⚠ NOTE ON PROVENANCE: the directive referred to "the provided reference
 * code", but no implementation was supplied with it. This implements the
 * contract as specified in prose — useState + useTransition + useRouter, with
 * an `execute` wrapper taking `optimisticUpdate` and `rollbackUpdate` — rather
 * than guessing at code that was never given. If a canonical version exists,
 * diff it against this before adopting.
 *
 * WHAT THIS EXISTS TO PREVENT — the "ghost write":
 * the UI moves, the server refuses, and nothing reverts. The card sits in its
 * new column while the database still holds the old value, and the two
 * disagree silently until someone reloads. Every hand-rolled optimistic
 * handler gets the happy path right; the rollback is what gets forgotten, and
 * its absence is invisible in testing because the failure it covers is rare.
 *
 * Centralising it means the rollback is not optional: `execute` will not
 * compile without one.
 */

/** What a Server Action in this codebase returns. */
export type ActionResult = { success: true } | { error: string };

export interface OptimisticRun {
  /**
   * Applies the change locally, BEFORE the network call. Runs synchronously so
   * the UI responds to the gesture rather than to the round trip.
   */
  optimisticUpdate: () => void;
  /** The Server Action. Must resolve to ActionResult, not throw for refusals. */
  action: () => Promise<ActionResult>;
  /**
   * Undoes `optimisticUpdate`. Required, not optional — see the doc comment
   * above. A caller with genuinely nothing to revert passes a no-op, which is
   * an explicit statement rather than an omission.
   */
  rollbackUpdate: () => void;
  /** Runs only on confirmed success, after the refresh is queued. */
  onSuccess?: () => void;
  /**
   * Skips router.refresh() on success. Default false.
   *
   * For a mutation whose Server Action does not revalidate, or where the
   * optimistic state is already authoritative and a refresh would only cost a
   * round trip.
   */
  skipRefresh?: boolean;
}

export interface UseOptimisticAction {
  execute: (run: OptimisticRun) => Promise<boolean>;
  /** True while the action is in flight OR the refresh transition is pending. */
  isPending: boolean;
  /** Last failure message, or null. Cleared at the start of each execute. */
  error: string | null;
  clearError: () => void;
}

export function useOptimisticAction(): UseOptimisticAction {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /**
   * Tracks the await separately from the transition.
   *
   * useTransition's isPending only covers work started inside
   * startTransition, and the Server Action is awaited OUTSIDE it (see below).
   * Reporting only the transition would leave isPending false for the entire
   * network round trip — the exact window a caller disables a control for.
   */
  const [isAwaiting, setIsAwaiting] = useState(false);

  const clearError = useCallback(() => setError(null), []);

  const execute = useCallback(async (run: OptimisticRun): Promise<boolean> => {
    setError(null);
    setIsAwaiting(true);

    // Applied first and synchronously: the point of an optimistic update is
    // that it lands in the same frame as the gesture.
    run.optimisticUpdate();

    try {
      const result = await run.action();

      if ('error' in result) {
        // THE ROLLBACK. Without this the local state and the database diverge
        // silently — the ghost write this hook exists to make impossible.
        run.rollbackUpdate();
        setError(result.error);
        return false;
      }

      if (!run.skipRefresh) {
        // ⚠ router.refresh() INSIDE startTransition, and awaited BEFORE it.
        //
        // Two separate reasons, both load-bearing:
        //
        //   • ORDER — refresh() re-requests the server payload. Fired while
        //     the write is still in flight it fetches the PRE-write state and
        //     stamps the stale value back over the optimistic one, which looks
        //     exactly like the bug it was meant to fix.
        //
        //   • TRANSITION — refresh() suspends the route segment while the new
        //     payload streams in. Outside a transition React treats that as
        //     urgent and may blank the subtree; inside one it keeps the current
        //     UI interactive and swaps when ready. That is what "managing the
        //     refresh boundary safely" means here.
        startTransition(() => {
          router.refresh();
        });
      }

      run.onSuccess?.();
      return true;
    } catch (err: unknown) {
      // A THROW is not a refusal — it is a transport or runtime fault. Server
      // Actions in this codebase return { error } for refusals, so reaching
      // here means the request never completed. Roll back regardless: the
      // local change is unconfirmed either way.
      console.error('[useOptimisticAction] action threw:', err instanceof Error ? err.message : String(err));
      run.rollbackUpdate();
      setError('The change could not be saved. Please try again.');
      return false;
    } finally {
      setIsAwaiting(false);
    }
  }, [router]);

  return {
    execute,
    isPending: isPending || isAwaiting,
    error,
    clearError,
  };
}
