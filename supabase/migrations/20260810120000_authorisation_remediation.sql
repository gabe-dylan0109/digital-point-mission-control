-- ============================================================================
-- DP-SPRINT-001 WAVE 1 — AUTHORISATION LAYER REMEDIATION
-- DP-FIND-80 (dm_threads RLS trap) · DP-FIND-78 (vault access display lie)
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. DP-FIND-78 — VAULT ACCESS
-- ════════════════════════════════════════════════════════════════════════════
--
-- ⚠ DEVIATION FROM THE DIRECTIVE, STATED EXPLICITLY.
--
-- The directive says "Add `vault_access boolean DEFAULT false`". That column
-- ALREADY EXISTS and is NOT a boolean — verified against the live schema:
--
--   "vault_access" text,
--   CONSTRAINT profiles_vault_access_check
--     CHECK (vault_access = ANY (ARRAY['GRANTED','DENIED']))
--
-- added by 20260806225829_add_profile_access_controls.sql. `ADD COLUMN IF NOT
-- EXISTS vault_access boolean` would silently no-op against the existing text
-- column, leaving the migration looking applied while changing nothing.
-- Forcing a type change would instead break three live consumers
-- (access.actions.ts's AccessRecordRow, updateUserAccess, and the Executive
-- Vault's VAULT_ACCESS_OPTIONS select) plus the admin_update_user_access RPC —
-- a breaking refactor of a working access path, days before a trial.
--
-- The ACTUAL defect is not the column's type. It is that the column is
-- NULLABLE and was never populated, so the UI fell back to deriving the
-- display from `tier` — showing "GRANTED" for an access grant that exists
-- nowhere in the database. That derivation is the lie, and it is fixed by
-- giving the column real values (below) and deleting the fallback (in
-- components/ExecutiveVault.tsx).
--
-- If a boolean is genuinely wanted, that is a separate, breaking migration.

-- ── 1a. Backfill: make the persisted state real ────────────────────────────
-- Tier 1 gets GRANTED, everyone else DENIED. Only NULL rows are touched, so a
-- deliberate manual override (a Tier 2 granted access by an executive) is
-- never silently reverted by a re-run.
UPDATE public.profiles
   SET vault_access = 'GRANTED'
 WHERE vault_access IS NULL
   AND tier = 1;

UPDATE public.profiles
   SET vault_access = 'DENIED'
 WHERE vault_access IS NULL
   AND tier <> 1;

-- ── 1b. Close the NULL hole ────────────────────────────────────────────────
-- With every row populated, default new rows to DENIED and forbid NULL. This
-- is what makes the client-side fallback removable: a NULL can no longer
-- occur, so there is no indeterminate state left for the UI to guess at.
-- Fail-closed: an operator created without an explicit grant has none.
ALTER TABLE public.profiles
  ALTER COLUMN vault_access SET DEFAULT 'DENIED';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE vault_access IS NULL) THEN
    RAISE NOTICE 'profiles.vault_access still has NULLs — NOT NULL not applied. Investigate before re-running.';
  ELSE
    ALTER TABLE public.profiles ALTER COLUMN vault_access SET NOT NULL;
    RAISE NOTICE 'profiles.vault_access is now NOT NULL DEFAULT ''DENIED''.';
  END IF;
END $$;


-- ════════════════════════════════════════════════════════════════════════════
-- 2. DP-FIND-80 — ATOMIC DM THREAD CREATION
-- ════════════════════════════════════════════════════════════════════════════
--
-- THE TRAP: dm_threads/dm_participants RLS is gated on
-- is_thread_participant(thread_id). A brand-new thread has no participants,
-- so the caller is not yet a participant of the thread they just created —
-- the policy that should protect the row also blocks the insert that would
-- make it legitimate. The application worked around this with THREE separate
-- round trips (insert thread -> insert self -> insert others), which is:
--   * non-atomic — a failure at step 2 or 3 leaves an orphaned thread row
--     that nobody can see, read, or delete, because RLS hides it from
--     everyone including its creator; and
--   * order-dependent on a specific policy admitting `user_id = auth.uid()`
--     as a bootstrap, which is fragile to any future policy tightening.
--
-- This function collapses all three into ONE transaction. A function body is
-- implicitly atomic: any exception rolls back the thread AND its participants
-- together, so the orphan state becomes unreachable.
--
-- SECURITY DEFINER is required to step past the bootstrap trap, and is
-- therefore accompanied by an explicit in-body authorisation check — the
-- definer privilege is scoped to exactly this operation and nothing else.
CREATE OR REPLACE FUNCTION public.create_dm_thread(participant_ids uuid[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_thread_id uuid;
  caller uuid := auth.uid();
  members uuid[];
BEGIN
  -- ── Authorisation. SECURITY DEFINER runs as the owner, so RLS does NOT
  --    protect this body. Every guard below is therefore load-bearing.

  -- Fail closed on an absent session. Without this, an unauthenticated
  -- caller would create a thread owned by NULL.
  IF caller IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORISED: no authenticated user';
  END IF;

  IF participant_ids IS NULL OR array_length(participant_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'INVALID: participant_ids is empty';
  END IF;

  -- THE CRITICAL CHECK: the caller must be creating a thread they are IN.
  -- Without it, SECURITY DEFINER would let any authenticated user fabricate
  -- a conversation between two OTHER people and then — because they are not
  -- a participant — be unable to see it, while those two receive a thread
  -- neither of them opened.
  IF NOT (caller = ANY (participant_ids)) THEN
    RAISE EXCEPTION 'UNAUTHORISED: caller must be a participant';
  END IF;

  -- De-duplicate, drop NULLs. dm_participants has a composite PK on
  -- (thread_id, user_id), so a repeated id would abort the whole insert.
  SELECT array_agg(DISTINCT p)
    INTO members
    FROM unnest(participant_ids) AS p
   WHERE p IS NOT NULL;

  IF array_length(members, 1) < 2 THEN
    RAISE EXCEPTION 'INVALID: a conversation needs at least two distinct participants';
  END IF;

  -- Every id must be a real profile. A bogus uuid would otherwise fail on the
  -- FK with an opaque 23503 after the thread row had already been written.
  IF EXISTS (
    SELECT 1 FROM unnest(members) AS m
     WHERE NOT EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = m)
  ) THEN
    RAISE EXCEPTION 'INVALID: one or more participants do not exist';
  END IF;

  -- ── Atomic write. Thread and participants commit or roll back together.
  INSERT INTO public.dm_threads DEFAULT VALUES
  RETURNING id INTO new_thread_id;

  INSERT INTO public.dm_participants (thread_id, user_id)
  SELECT new_thread_id, m FROM unnest(members) AS m;

  RETURN new_thread_id;
END;
$$;

-- Not executable by anon. Only a signed-in caller may reach it, and the body
-- re-verifies auth.uid() regardless.
REVOKE ALL ON FUNCTION public.create_dm_thread(uuid[]) FROM public;
REVOKE ALL ON FUNCTION public.create_dm_thread(uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_dm_thread(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.create_dm_thread(uuid[]) IS
  'Atomically creates a DM thread and its participants, bypassing the is_thread_participant() bootstrap trap. SECURITY DEFINER: verifies auth.uid() is among participant_ids.';


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE granted_n integer; denied_n integer; null_n integer;
BEGIN
  SELECT count(*) FILTER (WHERE vault_access = 'GRANTED'),
         count(*) FILTER (WHERE vault_access = 'DENIED'),
         count(*) FILTER (WHERE vault_access IS NULL)
    INTO granted_n, denied_n, null_n
    FROM public.profiles;
  RAISE NOTICE 'profiles.vault_access -> % granted / % denied / % null', granted_n, denied_n, null_n;
  RAISE NOTICE 'create_dm_thread(uuid[]) installed (SECURITY DEFINER, caller-membership enforced).';
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY afterwards:
--   SELECT tier, vault_access, count(*) FROM public.profiles GROUP BY 1,2;
--   SELECT proname, prosecdef FROM pg_proc WHERE proname = 'create_dm_thread';
--   -- prosecdef must be true
--
-- NEGATIVE TEST (should RAISE, not succeed) — as a signed-in user, call with
-- an array that does NOT contain your own id:
--   SELECT public.create_dm_thread(ARRAY['<other-uuid>','<another-uuid>']::uuid[]);
--   -- expect: UNAUTHORISED: caller must be a participant
-- ============================================================================
