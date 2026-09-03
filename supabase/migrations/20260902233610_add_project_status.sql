-- ============================================================================
-- PROJECT SOFT-DELETE / CLAWBACK STATUS
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- public.projects.status ALREADY EXISTS (20260814120000) as
--   text NOT NULL DEFAULT 'ACTIVE'
--   CHECK (status IN ('ACTIVE', 'ON_HOLD', 'COMPLETE', 'ARCHIVED')).
--
-- A bare `ADD COLUMN status` would fail on staging. This file:
--   1. ADD COLUMN IF NOT EXISTS (no-op when the column is already present)
--   2. Re-asserts DEFAULT 'ACTIVE'
--   3. Replaces projects_status_check so CANCELLED and COMPLETED are storable
--
-- Existing ON_HOLD / COMPLETE / ARCHIVED rows stay legal. Narrowing the
-- CHECK to only (ACTIVE, COMPLETED, CANCELLED) would reject those rows.
--
-- NOT EXECUTED BY THIS CHANGE. Apply deliberately:
--   npx supabase db push
-- ============================================================================

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS status text DEFAULT 'ACTIVE';

ALTER TABLE public.projects
  ALTER COLUMN status SET DEFAULT 'ACTIVE';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'projects_status_check'
       AND conrelid = 'public.projects'::regclass
  ) THEN
    ALTER TABLE public.projects DROP CONSTRAINT projects_status_check;
  END IF;
END $$;

ALTER TABLE public.projects
  ADD CONSTRAINT projects_status_check
  CHECK (status IN (
    'ACTIVE',
    'ON_HOLD',
    'COMPLETE',
    'COMPLETED',
    'ARCHIVED',
    'CANCELLED'
  ));

COMMENT ON COLUMN public.projects.status IS
  'Soft-archive lifecycle. Daily operator views show ACTIVE and ON_HOLD. CANCELLED triggers an immutable financials clawback. COMPLETED/COMPLETE/ARCHIVED are closed, not deleted.';

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   npx supabase db push
--
-- VERIFY:
--   SELECT conname, pg_get_constraintdef(oid)
--     FROM pg_constraint
--    WHERE conname = 'projects_status_check';
--   -- expect CANCELLED and COMPLETED in the CHECK list
--
-- NEGATIVE TEST (should be rejected):
--   UPDATE public.projects SET status = 'DELETED' WHERE true;
-- ============================================================================
