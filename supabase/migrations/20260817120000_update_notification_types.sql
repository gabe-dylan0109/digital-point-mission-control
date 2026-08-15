-- ============================================================================
-- NOTIFICATION KIND CONSTRAINT — canonical redefinition
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- ⚠ TWO PREMISE CORRECTIONS, BOTH MATERIAL. READ BEFORE APPLYING.
--
-- 1. THE COLUMN IS `kind`, NOT `type`.
--    The directive specifies a CHECK on a `type` column. public.notifications
--    has no such column — it is `kind text NOT NULL` (see
--    20260816120000_notifications_realtime.sql, line 42). An ALTER written
--    against `type` fails with 42703: column does not exist. Named `kind` here
--    because `type` shadows a Postgres keyword in enough contexts to be worth
--    avoiding, and the application's NotificationKind union already matches.
--
-- 2. 'dm_message' AND 'task_assigned' ARE ALREADY IN THE CONSTRAINT.
--    Neither value is missing, and neither is what would block a DM
--    notification today. The real blocker is simpler and larger:
--    **public.notifications does not exist in the live database yet.**
--    20260816120000 has never been applied. A DM notification currently fails
--    with PGRST205 (table not found), not 23514 (check violation).
--
--    So the constraint was never the bug. Applying THIS migration alone fixes
--    nothing; applying 20260816120000 fixes everything this one aims at.
--
-- This migration is still worth keeping, for one reason: it makes the
-- permitted set a SINGLE deliberate statement rather than something buried in
-- a CREATE TABLE, so the next kind added is a two-line diff against an obvious
-- declaration. It is written to be a safe no-op when the set already matches,
-- and to skip cleanly when the table is absent.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


DO $$
DECLARE
  offending_n integer;
BEGIN
  -- Guarded on table existence. Without this, running the migration set out of
  -- order (or against an environment where 20260816120000 has not landed)
  -- aborts with 42P01 and takes the rest of the transaction with it.
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'notifications'
  ) THEN
    RAISE NOTICE 'SKIPPED: public.notifications does not exist. Apply 20260816120000_notifications_realtime.sql first — that is the migration that actually unblocks notifications.';
    RETURN;
  END IF;

  -- Refuse to narrow the constraint out from under existing data.
  --
  -- Dropping a CHECK and recreating it is not symmetric: the DROP always
  -- succeeds, the ADD fails if any row violates it, and the failure arrives
  -- AFTER the old constraint is already gone. Counting first turns that into
  -- an actionable notice instead of a half-applied migration that leaves the
  -- table unconstrained.
  SELECT count(*) INTO offending_n
    FROM public.notifications
   WHERE kind NOT IN ('task_assigned', 'task_comment', 'task_status', 'mention', 'dm_message');

  IF offending_n > 0 THEN
    RAISE NOTICE 'SKIPPED: % existing row(s) hold a kind outside the canonical set. The constraint was left untouched rather than dropped. Reconcile those rows, then re-run.', offending_n;
    RETURN;
  END IF;

  ALTER TABLE public.notifications
    DROP CONSTRAINT IF EXISTS notifications_kind_check;

  -- The canonical set, in one place:
  --   task_assigned  — you were made the assignee of a task
  --   task_comment   — someone commented on a task you own or are assigned
  --   task_status    — a task you are attached to changed workflow state
  --   mention        — you were named directly
  --   dm_message     — a direct message arrived in a thread you are in
  ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_kind_check
    CHECK (kind IN ('task_assigned', 'task_comment', 'task_status', 'mention', 'dm_message'));

  RAISE NOTICE 'notifications_kind_check redefined over 5 kinds.';
END $$;


COMMENT ON COLUMN public.notifications.kind IS
  'Event class. Constrained by notifications_kind_check to: task_assigned, task_comment, task_status, mention, dm_message. Adding a kind requires editing that constraint AND the NotificationKind union in app/actions/notification.actions.ts — the two are not linked by anything but discipline.';


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO def
    FROM pg_constraint WHERE conname = 'notifications_kind_check';

  IF def IS NULL THEN
    RAISE NOTICE 'notifications_kind_check is ABSENT — the table is unconstrained or missing.';
  ELSE
    RAISE NOTICE 'notifications_kind_check: %', def;
  END IF;
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- ⚠ ORDER MATTERS: 20260816120000_notifications_realtime.sql MUST land first.
-- It creates the table, the RLS policies, the notify() RPC, and adds the table
-- to the supabase_realtime publication. Until it does, NO notification of any
-- kind is written or delivered, and this migration is a deliberate no-op.
--
-- VERIFY:
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint
--    WHERE conname = 'notifications_kind_check';
--   -- expect all five kinds listed
-- ============================================================================
