-- ============================================================================
-- 3D TOPOLOGY FOUNDATION — tasks.classification (L3 data filtering)
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- Adds the classification axis the topology view's three-layer RBAC depends
-- on. L1 (DOM exclusion) and L2 (route guard) are rendering/navigation
-- concerns; THIS file is the only layer that is actually a security control.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================

-- ── 1. Column ──────────────────────────────────────────────────────────────
-- NOT NULL DEFAULT 'standard' means every existing row becomes 'standard'
-- before the backfill runs — fail-closed by construction: a row is never
-- accidentally executive, only deliberately promoted by section 3.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS classification text NOT NULL DEFAULT 'standard';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'tasks_classification_check'
       AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_classification_check
      CHECK (classification IN ('standard', 'executive'));
    RAISE NOTICE 'tasks_classification_check added.';
  END IF;
END $$;

COMMENT ON COLUMN public.tasks.classification IS
  'Topology RBAC axis. ''executive'' rows are readable only by Tier 1 (see policy tasks_classification_tier1_only).';

-- ── 2. Indexes ─────────────────────────────────────────────────────────────
-- classification: every topology query filters on it, and it is the predicate
-- inside a RESTRICTIVE policy evaluated for every row of every task read.
-- due_date: the topology encodes overdue state and time-orders nodes.
CREATE INDEX IF NOT EXISTS idx_tasks_classification ON public.tasks (classification);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date       ON public.tasks (due_date);

-- ── 3. Backfill ────────────────────────────────────────────────────────────
-- Explicit UPDATE, as required — not a DEFAULT or a trigger.
--
-- The department comparison is written to accept BOTH vocabularies present in
-- this database: public.tasks.department stores Title-Case labels
-- ('Executive Ops') while the canonical union uses slugs ('executive-ops').
-- Matching only one form would silently promote zero rows and leave the
-- executive tier unprotected while appearing to have run.
--
-- Deliberately NOT calling public.department_slug(): that helper is created by
-- 20260808150000, and this migration must remain applicable even if the two
-- are run out of order or that one is rolled back.
UPDATE public.tasks
   SET classification = 'executive'
 WHERE classification <> 'executive'
   AND lower(btrim(department)) IN ('executive ops', 'executive-ops', 'executive operations');

-- ── 4. RLS — RESTRICTIVE, not permissive ───────────────────────────────────
-- THIS DISTINCTION IS LOAD-BEARING. Postgres OR-s multiple PERMISSIVE
-- policies together: adding a permissive "Tier 1 may read executive rows"
-- policy alongside the existing tasks_select_scoped would WIDEN access — any
-- row admitted by either policy becomes visible, which is the exact opposite
-- of the requirement.
--
-- A RESTRICTIVE policy is AND-ed with every permissive policy instead, so a
-- row must satisfy BOTH tasks_select_scoped AND this one. That makes the
-- executive gate an absolute ceiling that no other policy can override.
--
-- FAILS CLOSED: get_user_tier() returns NULL when the caller has no readable
-- profile row. `NULL = 1` evaluates to NULL — not true — so an unknown or
-- absent tier is denied rather than defaulted. Phase 3.5 (multi-user RBAC
-- trial) has not run, so this null-path behaviour is asserted here rather
-- than assumed.
DROP POLICY IF EXISTS "tasks_classification_tier1_only" ON public.tasks;
CREATE POLICY "tasks_classification_tier1_only" ON public.tasks
  AS RESTRICTIVE
  FOR SELECT TO authenticated
  USING (
    classification <> 'executive'
    OR public.get_user_tier() = 1
  );

-- Write parity: a non-Tier-1 caller must not be able to CREATE or relabel a
-- row as executive either. Without this, the read gate is bypassable by
-- writing a row you then cannot read — or by demoting one you should not see.
DROP POLICY IF EXISTS "tasks_classification_write_tier1_only" ON public.tasks;
CREATE POLICY "tasks_classification_write_tier1_only" ON public.tasks
  AS RESTRICTIVE
  FOR ALL TO authenticated
  USING (
    classification <> 'executive'
    OR public.get_user_tier() = 1
  )
  WITH CHECK (
    classification <> 'executive'
    OR public.get_user_tier() = 1
  );

-- ── 5. Report ──────────────────────────────────────────────────────────────
DO $$
DECLARE exec_count integer; std_count integer;
BEGIN
  SELECT count(*) FILTER (WHERE classification = 'executive'),
         count(*) FILTER (WHERE classification = 'standard')
    INTO exec_count, std_count
    FROM public.tasks;
  RAISE NOTICE 'tasks: % executive / % standard after backfill.', exec_count, std_count;
  RAISE NOTICE 'Executive rows are now readable by Tier 1 only (RESTRICTIVE policy).';
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY afterwards:
--   SELECT classification, count(*) FROM public.tasks GROUP BY 1;
--   SELECT polname, polpermissive FROM pg_policy
--    WHERE polrelid = 'public.tasks'::regclass;
--   -- tasks_classification_* must report polpermissive = false
--
-- NOTE: public.tasks currently holds ZERO rows (surgical wipe), so the
-- backfill will report 0/0. It remains correct for future inserts and for any
-- environment restored from a pre-wipe snapshot.
-- ============================================================================
