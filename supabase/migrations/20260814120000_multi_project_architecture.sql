-- ============================================================================
-- PHASE 4 STRIKE 1 — MULTI-PROJECT ARCHITECTURE
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- Introduces public.projects and makes every task belong to one.
--
-- ⚠ THIS MIGRATION ADDS A NOT NULL FOREIGN KEY TO A POPULATED TABLE.
-- public.tasks currently holds 13 rows (verified live). Adding
-- `project_id NOT NULL` in one step would fail outright — Postgres cannot
-- satisfy NOT NULL for existing rows with no value. The five-step order below
-- is what makes it safe, and the steps are NOT interchangeable:
--
--   1. create projects
--   2. insert the default project        <- must exist before anything points at it
--   3. add project_id as NULLABLE        <- existing rows tolerate this
--   4. backfill every task               <- now no NULLs remain
--   5. only then SET NOT NULL            <- succeeds because step 4 ran
--
-- Step 5 is additionally guarded: if any task is somehow still unassigned it
-- raises a NOTICE and skips rather than aborting, so a partial dataset cannot
-- leave the migration half-applied.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. public.projects
-- ════════════════════════════════════════════════════════════════════════════

-- Sequence-backed display keys. Deliberately NOT the read-then-increment
-- pattern used for tasks.display_id: that computes "last + 1" over two round
-- trips and two concurrent creates can collide. A sequence is atomic, so
-- PRJ-001 can never be issued twice.
CREATE SEQUENCE IF NOT EXISTS public.projects_display_seq START 1;

CREATE TABLE IF NOT EXISTS public.projects (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_key  text NOT NULL UNIQUE
                 DEFAULT 'PRJ-' || lpad(nextval('public.projects_display_seq')::text, 3, '0'),
  title        text NOT NULL,
  department   text NOT NULL,
  owner_id     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  total_budget numeric(12,2),
  status       text NOT NULL DEFAULT 'ACTIVE',
  due_date     date,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT projects_status_check CHECK (status IN ('ACTIVE', 'ON_HOLD', 'COMPLETE', 'ARCHIVED'))
);

-- total_budget is NULLABLE on purpose: a project can exist before its budget
-- is agreed. NULL means "not yet set" and the UI renders 'N/A' — distinct from
-- a real GH₵0.00 allocation, which means something different entirely.
--
-- owner_id is ON DELETE SET NULL, not CASCADE: removing an operator must never
-- delete the projects they owned along with every task inside them.

COMMENT ON COLUMN public.projects.total_budget IS
  'NULL = no budget agreed yet (renders N/A). 0 = a real zero allocation. These are different states.';

CREATE INDEX IF NOT EXISTS idx_projects_department ON public.projects (department);
CREATE INDEX IF NOT EXISTS idx_projects_status ON public.projects (status);


-- ════════════════════════════════════════════════════════════════════════════
-- 2. THE DEFAULT PROJECT — must exist before step 4 can point at it
-- ════════════════════════════════════════════════════════════════════════════
--
-- department 'Global' is a sentinel, not a real department. It is not a member
-- of the canonical Department union, and the SELECT policy below treats it
-- explicitly — without that clause the backfilled project would be invisible
-- to every Tier 2/3 operator, and the swimlane holding all 13 of their
-- existing tasks would render with no header.
--
-- WHERE NOT EXISTS rather than ON CONFLICT: title has no unique constraint
-- (two real projects may legitimately share a name), so this is what keeps the
-- migration re-runnable without creating duplicates.
INSERT INTO public.projects (title, department, status)
SELECT 'Initial Operations', 'Global', 'ACTIVE'
 WHERE NOT EXISTS (
   SELECT 1 FROM public.projects WHERE title = 'Initial Operations' AND department = 'Global'
 );


-- ════════════════════════════════════════════════════════════════════════════
-- 3-5. ATTACH TASKS — nullable, backfill, then constrain
-- ════════════════════════════════════════════════════════════════════════════

-- Step 3: nullable first. Existing rows accept the column with no value.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS project_id uuid;

-- FK added separately and idempotently. ON DELETE RESTRICT is deliberate:
-- deleting a project that still holds tasks must FAIL loudly rather than
-- cascade-deleting operational work, or silently orphaning it with SET NULL
-- against a NOT NULL column (which would error at an unhelpful moment).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'tasks_project_id_fkey' AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_project_id_fkey
      FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;
  END IF;
END $$;

-- Step 4: backfill. Only NULL rows, so a re-run cannot move a task that has
-- since been assigned to a real project.
UPDATE public.tasks
   SET project_id = (
     SELECT id FROM public.projects
      WHERE title = 'Initial Operations' AND department = 'Global'
      LIMIT 1
   )
 WHERE project_id IS NULL;

-- Step 5: constrain — guarded, so an unexpected NULL reports rather than
-- aborting the whole migration and leaving steps 1-4 applied.
DO $$
DECLARE orphan_n integer;
BEGIN
  SELECT count(*) INTO orphan_n FROM public.tasks WHERE project_id IS NULL;

  IF orphan_n > 0 THEN
    RAISE NOTICE 'SKIPPED SET NOT NULL: % task(s) still have no project_id. Backfill them, then re-run.', orphan_n;
  ELSIF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema='public' AND table_name='tasks'
       AND column_name='project_id' AND is_nullable='YES'
  ) THEN
    ALTER TABLE public.tasks ALTER COLUMN project_id SET NOT NULL;
    RAISE NOTICE 'tasks.project_id is now NOT NULL — no orphaned tasks are possible.';
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON public.tasks (project_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 6. RLS
-- ════════════════════════════════════════════════════════════════════════════
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

-- ── SELECT: Tier 1 everything; Tier 2/3 own department (read-only) ─────────
-- The 'Global' clause is load-bearing, not a convenience: the default project
-- carries every pre-existing task, and without it those tasks would render in
-- a swimlane whose project header the operator cannot read.
--
-- department_slug() normalises both sides — projects.department may hold a
-- Title-Case label while profiles.department holds another form, and a raw
-- `=` between them matches nothing.
DROP POLICY IF EXISTS "projects_select_scoped" ON public.projects;
CREATE POLICY "projects_select_scoped" ON public.projects
  FOR SELECT TO authenticated
  USING (
    public.get_user_tier() = 1
    OR department = 'Global'
    OR public.department_slug(department) = public.get_user_department_slug()
  );

-- ── WRITE: Tier 1 only, all three verbs ────────────────────────────────────
-- Separate policies per verb rather than one FOR ALL, so a future change to
-- (say) UPDATE cannot silently widen INSERT alongside it.
--
-- Fails CLOSED: get_user_tier() returns NULL for a caller with no readable
-- profile, and `NULL = 1` is NULL — not true — so the write is refused.
DROP POLICY IF EXISTS "projects_insert_tier1" ON public.projects;
CREATE POLICY "projects_insert_tier1" ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "projects_update_tier1" ON public.projects;
CREATE POLICY "projects_update_tier1" ON public.projects
  FOR UPDATE TO authenticated
  USING (public.get_user_tier() = 1)
  WITH CHECK (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "projects_delete_tier1" ON public.projects;
CREATE POLICY "projects_delete_tier1" ON public.projects
  FOR DELETE TO authenticated
  USING (public.get_user_tier() = 1);


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE proj_n integer; task_n integer; orphan_n integer; is_nn text;
BEGIN
  SELECT count(*) INTO proj_n FROM public.projects;
  SELECT count(*), count(*) FILTER (WHERE project_id IS NULL)
    INTO task_n, orphan_n FROM public.tasks;
  SELECT is_nullable INTO is_nn FROM information_schema.columns
   WHERE table_schema='public' AND table_name='tasks' AND column_name='project_id';

  RAISE NOTICE 'projects: % row(s). tasks: % total, % unassigned. project_id nullable: %',
    proj_n, task_n, orphan_n, is_nn;
  IF orphan_n > 0 THEN
    RAISE NOTICE 'WARNING: unassigned tasks remain — the NOT NULL constraint was skipped.';
  END IF;
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY:
--   SELECT display_key, title, department, status, total_budget FROM public.projects;
--   -- expect PRJ-001 / Initial Operations / Global / ACTIVE / NULL
--   SELECT count(*) FROM public.tasks WHERE project_id IS NULL;  -- expect 0
--
-- ⚠ APPLICATION DEPENDENCY: once project_id is NOT NULL, any INSERT into
-- tasks that omits it FAILS. createTask has been updated in the same commit to
-- require and send it. Applying this migration WITHOUT that code, or shipping
-- that code without this migration, breaks task creation in both directions.
-- ============================================================================
