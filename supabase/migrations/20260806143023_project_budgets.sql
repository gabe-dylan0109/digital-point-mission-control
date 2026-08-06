-- Recreates public.project_budgets for the V1 Launch.
--
-- CONTEXT — this is a RECREATE, not a first-time create. A project_budgets
-- table previously existed (from 20260801140000_financial_ledger.sql) with
-- columns total_budget / amount_spent / created_by. Live introspection
-- immediately before writing this file confirms it is now ABSENT — the live
-- schema is armory_documents, financials, profiles, tasks, subtasks. The
-- column names below (allocated_amount / spent_amount) are the ones
-- specified for V1 and deliberately differ from that dropped table's, so
-- there is no silent-mismatch risk: CREATE TABLE IF NOT EXISTS has nothing
-- to collide with.

CREATE TABLE IF NOT EXISTS public.project_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name text NOT NULL,
  allocated_amount numeric(12, 2) NOT NULL DEFAULT 0,
  spent_amount numeric(12, 2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.project_budgets ENABLE ROW LEVEL SECURITY;

-- SECURITY DEFINER so the policy can read public.profiles regardless of the
-- caller's own row-level permissions on that table — without it the check
-- can deadlock against itself (cannot verify the tier without reading the
-- very row that proves it).
--
-- CREATE OR REPLACE rather than assuming the function already exists: it
-- was first defined in 20260803145338_armory_assets.sql, but function
-- existence cannot be verified from this environment (pg_proc is
-- unreachable without a linked CLI or direct Postgres connection). Redefining
-- it identically here makes this migration self-contained and safe to run in
-- any order. tier is compared as an INTEGER — comparing it against a
-- descriptive string like 'Tier 1 — Executive' is exactly what produced the
-- earlier `ERROR 22P02: invalid input syntax for type integer`.
CREATE OR REPLACE FUNCTION public.get_user_tier()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT tier FROM public.profiles WHERE id = auth.uid();
$$;

-- Zero-Trust: Tier 1 (Executive) only, matching public.financials. No
-- department clause — 'Finance' does not exist in this codebase's
-- EXHAUSTIVE Department union (software | design | data | comms |
-- executive-ops | unassigned), so including one would either match zero
-- rows or silently widen access to an unintended real department.
DROP POLICY IF EXISTS "project_budgets_tier1_access" ON public.project_budgets;
CREATE POLICY "project_budgets_tier1_access" ON public.project_budgets
  FOR ALL TO authenticated
  USING (public.get_user_tier() = 1)
  WITH CHECK (public.get_user_tier() = 1);
