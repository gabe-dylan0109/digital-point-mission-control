-- ============================================================================
-- PHASE 3.5 REGRESSIONS — relational RLS + Armory lateral isolation
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- ⚠ TWO PREMISE CORRECTIONS, STATED UP FRONT.
--
-- (1) public.task_comments DOES NOT EXIST. Verified live: PGRST205 "Could not
--     find the table". A SELECT policy cannot be written for a table that is
--     not there — the migration would abort on the first CREATE POLICY.
--
--     The "ghost comments" symptom is therefore NOT an RLS failure. Comments
--     live only in React state (Task.comments, populated in-session and never
--     persisted), so they vanish on refresh — which looks exactly like a read
--     being denied. The real fix is the missing table, so this migration
--     CREATES it with the relational policy the directive describes.
--
-- (2) There is no `owning_department` column. Both armory tables use
--     `department`. Policies below use the real column name.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. task_comments — the table, then the relational policy
-- ════════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.task_comments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id    uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  author_id  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  body       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ON DELETE CASCADE on task_id: a comment cannot outlive its task. Without it,
-- deleting a task would fail on the FK, and deleteTask() would start returning
-- the opaque "server rejected" error for any task that had ever been commented
-- on. author_id is SET NULL instead — a departed operator's comment stays
-- readable as the record of what was said.

CREATE INDEX IF NOT EXISTS idx_task_comments_task_id ON public.task_comments (task_id);

ALTER TABLE public.task_comments ENABLE ROW LEVEL SECURITY;

-- ── Relational SELECT: inherit the parent task's visibility ────────────────
--
-- EXISTS against public.tasks, exactly as specified. This delegates the whole
-- decision to the task's own policies (tasks_select_scoped +
-- tasks_classification_tier1_only), so a comment is readable precisely when
-- its task is. Duplicating the tier/department/classification logic here would
-- create a second rule to keep in sync, and the two would drift.
--
-- NO RECURSION RISK: task_comments references tasks, and tasks references
-- nothing back. The dependency is a one-way edge, not a cycle — unlike the
-- dm_participants self-reference that required is_thread_participant().
--
-- The inner SELECT is RLS-checked as the caller (this policy is not SECURITY
-- DEFINER), which is precisely what makes the inheritance work.
DROP POLICY IF EXISTS "task_comments_select_via_task" ON public.task_comments;
CREATE POLICY "task_comments_select_via_task" ON public.task_comments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tasks
       WHERE tasks.id = task_comments.task_id
    )
  );

-- ── INSERT: must own the comment AND be able to see the task ───────────────
-- Both halves matter: author_id = auth.uid() stops impersonation, the EXISTS
-- stops commenting on a task you cannot read.
DROP POLICY IF EXISTS "task_comments_insert_own" ON public.task_comments;
CREATE POLICY "task_comments_insert_own" ON public.task_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.tasks WHERE tasks.id = task_comments.task_id)
  );

-- ── DELETE: author only. No UPDATE policy at all ───────────────────────────
-- Comments are append-only by omission: with no UPDATE policy, editing is
-- denied by default. A discussion record that can be silently rewritten after
-- the fact is worth less than one that cannot.
DROP POLICY IF EXISTS "task_comments_delete_own" ON public.task_comments;
CREATE POLICY "task_comments_delete_own" ON public.task_comments
  FOR DELETE TO authenticated
  USING (author_id = auth.uid());


-- ════════════════════════════════════════════════════════════════════════════
-- 2. ARMORY LATERAL ISOLATION
-- ════════════════════════════════════════════════════════════════════════════
--
-- CRITICAL: these REPLACE the existing policies rather than sitting alongside
-- them. Multiple PERMISSIVE policies are OR-ed, so adding a department policy
-- next to the current tier policy would WIDEN access — a Tier 3 operator would
-- match the new one and gain rows the old one withheld. The predicates are
-- therefore combined into a single policy per table with AND.

-- ── armory_documents ───────────────────────────────────────────────────────
-- Two independent gates, both must pass:
--   clearance ceiling  get_user_tier() <= minimum_tier   (existing behaviour)
--   lateral isolation  Tier 1 sees all; Tier 2/3 own department only  (new)
--
-- department_slug() normalises both sides: armory_documents.department holds
-- canonical slugs, while profiles.department holds Title-Case labels. A raw
-- `=` between them matches nothing and would silently hide every document.
DROP POLICY IF EXISTS "tier_gated_select" ON public.armory_documents;
DROP POLICY IF EXISTS "armory_documents_select_scoped" ON public.armory_documents;
CREATE POLICY "armory_documents_select_scoped" ON public.armory_documents
  FOR SELECT TO authenticated
  USING (
    public.get_user_tier() <= minimum_tier
    AND (
      public.get_user_tier() = 1
      OR public.department_slug(department) = public.get_user_department_slug()
    )
  );

-- ── armory_assets ──────────────────────────────────────────────────────────
-- No clearance column here, so lateral isolation is the only gate.
-- A NULL department means company-wide: readable by everyone rather than
-- nobody. Without that clause an unattributed asset would be invisible to all
-- non-Tier-1 operators, which is not isolation — it is data loss.
DROP POLICY IF EXISTS "armory_assets_select_all" ON public.armory_assets;
DROP POLICY IF EXISTS "armory_assets_select_scoped" ON public.armory_assets;
CREATE POLICY "armory_assets_select_scoped" ON public.armory_assets
  FOR SELECT TO authenticated
  USING (
    public.get_user_tier() = 1
    OR department IS NULL
    OR public.department_slug(department) = public.get_user_department_slug()
  );


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE c_exists boolean; doc_n integer; asset_n integer;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'task_comments'
  ) INTO c_exists;

  SELECT count(*) INTO doc_n FROM pg_policy
   WHERE polrelid = 'public.armory_documents'::regclass AND polcmd = 'r';
  SELECT count(*) INTO asset_n FROM pg_policy
   WHERE polrelid = 'public.armory_assets'::regclass AND polcmd = 'r';

  RAISE NOTICE 'task_comments table present: %', c_exists;
  RAISE NOTICE 'armory_documents SELECT policies: % (expect 1)', doc_n;
  RAISE NOTICE 'armory_assets SELECT policies: % (expect 1)', asset_n;
  RAISE NOTICE 'More than 1 SELECT policy on either table means the old one survived and is OR-widening access.';
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY — as a TIER 2 operator, not service_role:
--   SELECT DISTINCT department FROM public.armory_documents;
--   -- expect ONLY their own department
--   SELECT DISTINCT department FROM public.armory_assets;
--   -- expect their own department, plus NULL-department (company-wide) rows
--
-- AS TIER 1: every department.
--
-- ⚠ BEHAVIOURAL CONSEQUENCE. armory_documents currently holds 7 rows across
-- executive-ops / software / comms / design / data. After this migration a
-- Tier 2 operator sees only the one or two in their own department, where
-- previously the clearance ceiling alone let them see every document at or
-- below their tier. That is the requested isolation, but it is a visible
-- reduction — expect the Knowledge Vault to look much emptier for Tier 2/3.
-- ============================================================================
