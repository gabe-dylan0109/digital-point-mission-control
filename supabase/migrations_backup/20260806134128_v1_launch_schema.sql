-- V1 Launch Schema. Fixes the 22P02 integer/string mismatch and adds
-- public.financials + public.subtasks.
--
-- ── Root cause of ERROR 22P02 ────────────────────────────────────────────
-- profiles.tier is an INTEGER (verified live: int32, default 3). The failing
-- policy compared it against 'Tier 1 — Executive' — a descriptive STRING
-- that exists only in lib/data.ts's legacy mock USERS roster, never in the
-- database. Postgres tried to cast that string to integer and aborted the
-- transaction. Every tier comparison below uses the integer 1.
--
-- ⚠ ONE POLICY IN THIS FILE IS DELIBERATELY INCOMPLETE — see the
-- can_access_financials() block. It fails CLOSED (Tier 1 only) pending a
-- decision on the "Finance department" question raised in the chat summary.
-- Applying this file as-is is safe; it just grants narrower access than
-- ultimately intended.

-- ════════════════════════════════════════════════════════════════════════
-- 1. profiles — self-update policy
-- ════════════════════════════════════════════════════════════════════════
-- DROP first: CREATE POLICY has no IF NOT EXISTS form, so this keeps the
-- migration re-runnable.
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ⚠ PRIVILEGE ESCALATION GUARD — do not drop these two lines.
-- The policy above authorises the ROW but not the COLUMNS. On its own it
-- lets any authenticated user run
--     UPDATE profiles SET tier = 1 WHERE id = auth.uid()
-- and promote themselves to Executive — which would hand them the Executive
-- Vault, the Command Hub (operator provisioning), and every financial
-- table in one statement. RLS cannot express column restrictions, so the
-- fix is column-level GRANTs: revoke blanket UPDATE, then re-grant only the
-- three columns components/ProfileModal.tsx actually writes.
REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (full_name, avatar_url, emergency_contact) ON public.profiles TO authenticated;


-- ════════════════════════════════════════════════════════════════════════
-- 2. financials
-- ════════════════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.financials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_type text NOT NULL,
  category text,
  entity_name text NOT NULL,
  amount numeric(12, 2) NOT NULL,
  status text NOT NULL DEFAULT 'Pending',
  due_date timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- No CHECK constraints on transaction_type / status / category: the allowed
-- value sets were not specified and could not be derived from the codebase
-- (no component reads this table yet). Guessing them would risk rejecting
-- valid rows at insert time — the same class of failure as the Title-Case
-- priority constraint caught earlier in this project. Add them once the
-- vocabularies are settled.

CREATE OR REPLACE FUNCTION public.set_financials_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS financials_set_updated_at ON public.financials;
CREATE TRIGGER financials_set_updated_at
  BEFORE UPDATE ON public.financials
  FOR EACH ROW EXECUTE FUNCTION public.set_financials_updated_at();

ALTER TABLE public.financials ENABLE ROW LEVEL SECURITY;

-- SECURITY DEFINER so the policy can read public.profiles regardless of the
-- caller's own row-level permissions on that table. Without it the check
-- can deadlock against itself: unable to verify the tier without reading
-- the very row that proves it. Same pattern as this project's existing
-- is_finance_authorized() / get_user_tier().
--
-- ⚠ INCOMPLETE — the intended policy was "tier = 1 OR department =
-- 'Finance'". The integer half is verified and implemented. The department
-- half is NOT: 'Finance' does not exist in this codebase. lib/types.ts
-- declares the Department union EXHAUSTIVE — software | design | data |
-- comms | executive-ops | unassigned — DEPARTMENT_LABELS maps those to
-- 'Software' | 'Design' | 'Data' | 'Comms & PR' | 'Executive Ops' |
-- 'Unassigned', a repo-wide grep for 'Finance' returns nothing, and the
-- only department value in live profiles data is 'Executive Ops'. A
-- department clause is therefore left OUT rather than guessed: writing
-- department = 'Finance' would match zero rows (silently locking finance
-- staff out), and inventing a different string would silently widen access
-- to whichever real department it happened to name.
--
-- Once the intended value is confirmed, add the OR clause here, e.g.:
--     OR profiles.department = '<confirmed value>'
CREATE OR REPLACE FUNCTION public.can_access_financials()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE profiles.id = auth.uid()
      AND profiles.tier = 1
  );
$$;

DROP POLICY IF EXISTS "financials_tier1_finance_access" ON public.financials;
CREATE POLICY "financials_tier1_finance_access" ON public.financials
  FOR ALL TO authenticated
  USING (public.can_access_financials())
  WITH CHECK (public.can_access_financials());


-- ════════════════════════════════════════════════════════════════════════
-- 3. subtasks
-- ════════════════════════════════════════════════════════════════════════
-- ON DELETE CASCADE: a subtask has no meaning without its parent, and
-- without it deleting a task fails on the FK instead.
CREATE TABLE IF NOT EXISTS public.subtasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  title text NOT NULL,
  is_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS subtasks_task_id_idx ON public.subtasks (task_id);

ALTER TABLE public.subtasks ENABLE ROW LEVEL SECURITY;

-- `TO authenticated` rather than `USING (auth.role() = 'authenticated')`:
-- the two are equivalent in effect, but the role-targeted form is the
-- current Supabase-recommended spelling and is evaluated by Postgres before
-- the row expression rather than as part of it.
--
-- NOTE: this grants EVERY authenticated user full read/write on EVERY
-- subtask, including those hanging off tasks in departments they cannot see
-- — it does not inherit public.tasks' own visibility rules. That is what
-- was specified, and it is fine for V1, but it is a wider grant than the
-- parent table's. To tighten later, gate on the parent task instead:
--     USING (EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = subtasks.task_id))
-- combined with whatever SELECT policy public.tasks carries.
DROP POLICY IF EXISTS "subtasks_authenticated_all" ON public.subtasks;
CREATE POLICY "subtasks_authenticated_all" ON public.subtasks
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);
