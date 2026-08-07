-- True relational task assignment.
--
-- Until now public.tasks had no assignee column at all (verified live: id,
-- display_id, title, description, department, status, priority,
-- parent_task_id, due_date, created_by, created_at, updated_at). The app
-- faked it in lib/data.ts's mapTaskRowToTask by aliasing created_by as the
-- assignee — so every task appeared assigned to whoever created it, and the
-- New Task form's assignee dropdown was collected and silently discarded.
--
-- ON DELETE SET NULL rather than CASCADE: deleting a departed operator's
-- profile must orphan their tasks (leaving the work visible and
-- reassignable), never delete the work itself.

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS assignee_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

-- IF NOT EXISTS keeps this migration re-runnable. The index matters because
-- assignee_id is a hot filter path: Tier 3's "My Desk" board, the Mission
-- Board assignee filter, and TimelineCalendar's per-user view all narrow on
-- it on every render.
CREATE INDEX IF NOT EXISTS idx_tasks_assignee_id ON public.tasks(assignee_id);

-- ── Data note — read before running ─────────────────────────────────────
-- This column starts NULL for every EXISTING row, and the application code
-- shipped alongside this migration removes the created_by fallback
-- entirely. Existing tasks will therefore render as genuinely Unassigned
-- rather than silently attributed to their creator. That is the intended,
-- honest outcome — but it is a visible change, not a no-op.
--
-- To instead preserve the previous (fictional) attribution as a starting
-- point, run this ONCE after the ALTER above:
--
--   UPDATE public.tasks SET assignee_id = created_by WHERE assignee_id IS NULL;
--
-- It is deliberately left commented out: backfilling would bake the very
-- assumption this migration exists to remove into real data.
