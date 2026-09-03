-- ============================================================================
-- PAYROLL DISTRIBUTION ARCHITECTURE
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- Replaces the hardcoded percentage-based Corporate War Chest with a
-- versioned Distribution Run: a header pool (payroll_runs) and per-operator
-- lines (payroll_distributions).
--
-- Monetary columns are numeric(12,2) — never float/double. Payroll is
-- Tier 1 only. get_user_tier() returns NULL for an unknown profile, and
-- `NULL = 1` is not true, so Tier 2 / Tier 3 / unprovisioned sessions fail
-- closed on every verb.
--
-- NOT EXECUTED BY THIS CHANGE. Apply deliberately:
--   npx supabase db push
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. public.payroll_runs
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title                     text NOT NULL,
  total_distributable_pool  numeric(12,2) NOT NULL DEFAULT 0,
  corporate_retention       numeric(12,2) NOT NULL DEFAULT 0,
  status                    text NOT NULL DEFAULT 'DRAFT',
  created_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payroll_runs_status_check
    CHECK (status IN ('DRAFT', 'EXECUTED')),
  CONSTRAINT payroll_runs_pool_nonnegative
    CHECK (total_distributable_pool >= 0),
  CONSTRAINT payroll_runs_retention_nonnegative
    CHECK (corporate_retention >= 0)
);

COMMENT ON TABLE public.payroll_runs IS
  'A Distribution Run header: the pool to split and the corporate retention. Tier 1 only.';

COMMENT ON COLUMN public.payroll_runs.total_distributable_pool IS
  'Pesewa-precise pool (numeric(12,2)). Never float.';

COMMENT ON COLUMN public.payroll_runs.corporate_retention IS
  'Pesewa-precise amount retained by the company (numeric(12,2)). Never float.';

COMMENT ON COLUMN public.payroll_runs.status IS
  'DRAFT = editable allocation. EXECUTED = locked run.';

CREATE INDEX IF NOT EXISTS idx_payroll_runs_status
  ON public.payroll_runs (status);

CREATE INDEX IF NOT EXISTS idx_payroll_runs_created_at
  ON public.payroll_runs (created_at DESC);


-- ════════════════════════════════════════════════════════════════════════════
-- 2. public.payroll_distributions
-- ════════════════════════════════════════════════════════════════════════════
--
-- run_id   ON DELETE CASCADE  — deleting a run removes its lines.
-- profile_id ON DELETE RESTRICT — a profile with a payroll line cannot be
--                                 dropped; the financial history stays.

CREATE TABLE IF NOT EXISTS public.payroll_distributions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id      uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount      numeric(12,2) NOT NULL,
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payroll_distributions_amount_nonnegative
    CHECK (amount >= 0)
);

COMMENT ON TABLE public.payroll_distributions IS
  'Per-operator line of a Distribution Run. Amount is numeric(12,2). Tier 1 only.';

COMMENT ON COLUMN public.payroll_distributions.amount IS
  'Pesewa-precise allocation (numeric(12,2)). Never float.';

CREATE INDEX IF NOT EXISTS idx_payroll_distributions_run_id
  ON public.payroll_distributions (run_id);

CREATE INDEX IF NOT EXISTS idx_payroll_distributions_profile_id
  ON public.payroll_distributions (profile_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 3. RLS — Tier 1 only, four explicit verbs per table
-- ════════════════════════════════════════════════════════════════════════════
--
-- Separate policies per verb rather than one FOR ALL, so a future change to
-- (say) UPDATE cannot silently widen INSERT alongside it.

ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_distributions ENABLE ROW LEVEL SECURITY;

-- ── payroll_runs ───────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "payroll_runs_select_tier1" ON public.payroll_runs;
CREATE POLICY "payroll_runs_select_tier1" ON public.payroll_runs
  FOR SELECT TO authenticated
  USING (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "payroll_runs_insert_tier1" ON public.payroll_runs;
CREATE POLICY "payroll_runs_insert_tier1" ON public.payroll_runs
  FOR INSERT TO authenticated
  WITH CHECK (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "payroll_runs_update_tier1" ON public.payroll_runs;
CREATE POLICY "payroll_runs_update_tier1" ON public.payroll_runs
  FOR UPDATE TO authenticated
  USING (public.get_user_tier() = 1)
  WITH CHECK (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "payroll_runs_delete_tier1" ON public.payroll_runs;
CREATE POLICY "payroll_runs_delete_tier1" ON public.payroll_runs
  FOR DELETE TO authenticated
  USING (public.get_user_tier() = 1);

-- ── payroll_distributions ──────────────────────────────────────────────────
DROP POLICY IF EXISTS "payroll_distributions_select_tier1" ON public.payroll_distributions;
CREATE POLICY "payroll_distributions_select_tier1" ON public.payroll_distributions
  FOR SELECT TO authenticated
  USING (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "payroll_distributions_insert_tier1" ON public.payroll_distributions;
CREATE POLICY "payroll_distributions_insert_tier1" ON public.payroll_distributions
  FOR INSERT TO authenticated
  WITH CHECK (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "payroll_distributions_update_tier1" ON public.payroll_distributions;
CREATE POLICY "payroll_distributions_update_tier1" ON public.payroll_distributions
  FOR UPDATE TO authenticated
  USING (public.get_user_tier() = 1)
  WITH CHECK (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "payroll_distributions_delete_tier1" ON public.payroll_distributions;
CREATE POLICY "payroll_distributions_delete_tier1" ON public.payroll_distributions
  FOR DELETE TO authenticated
  USING (public.get_user_tier() = 1);


-- ════════════════════════════════════════════════════════════════════════════
-- 4. Grants — RLS remains the access boundary
-- ════════════════════════════════════════════════════════════════════════════

REVOKE ALL ON public.payroll_runs FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payroll_runs TO authenticated;
GRANT ALL ON public.payroll_runs TO service_role;

REVOKE ALL ON public.payroll_distributions FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payroll_distributions TO authenticated;
GRANT ALL ON public.payroll_distributions TO service_role;


-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   npx supabase db push
--
-- VERIFY:
--   SELECT column_name, data_type, numeric_precision, numeric_scale
--     FROM information_schema.columns
--    WHERE table_schema = 'public'
--      AND table_name IN ('payroll_runs', 'payroll_distributions')
--      AND column_name IN ('total_distributable_pool', 'corporate_retention', 'amount');
--   -- expect numeric / 12 / 2 for all three
--
--   SELECT polname, polcmd FROM pg_policy
--    WHERE polrelid IN ('public.payroll_runs'::regclass,
--                       'public.payroll_distributions'::regclass)
--    ORDER BY polrelid, polname;
--   -- expect eight policies, all USING/CHECK get_user_tier() = 1
--
-- NEGATIVE TEST (as a Tier 2/3 session — should return zero rows / be refused):
--   SELECT * FROM public.payroll_runs;
--   SELECT * FROM public.payroll_distributions;
-- ============================================================================
