-- ============================================================================
-- PRODUCTION BASELINE — 2026-09-04
-- DP-SOP-ENG-001 — idempotent, re-runnable, safe on a brand-new empty instance.
-- ============================================================================
--
-- Captures every table / column / policy that was added by dashboard SQL or
-- later migrations and is required by types/supabase.ts + Server Actions:
--   • public.system_audit_logs   (forensic ledger — dashboard-only until now)
--   • public.payroll_runs
--   • public.payroll_distributions
--   • public.system_logs         (Flight Recorder)
--   • armory / task / ledger column extensions
--
-- Role grants (mc_auditor and any other custom role) are wrapped in
-- conditional DO blocks. A fresh Supabase project has no mc_auditor role;
-- an unconditional GRANT is what crashed local `db pull` / Docker apply.
--
-- NOT executed by this change. Apply deliberately:
--   npx supabase db push
-- ============================================================================


CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;


-- ════════════════════════════════════════════════════════════════════════════
-- 1. public.system_audit_logs — Forensic ledger (Tier 1 financial mutations)
-- ════════════════════════════════════════════════════════════════════════════
--
-- Written by logForensicAuditAction() in app/actions/audit.actions.ts.
-- Columns match the live insert contract: operator_id, action_type, payload,
-- ip_address. Distinct from public.system_logs (Flight Recorder) and
-- public.audit_logs (task/notification telemetry).

CREATE TABLE IF NOT EXISTS public.system_audit_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action_type  text NOT NULL,
  payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.system_audit_logs IS
  'Immutable forensic ledger for Tier 1 financial / payroll mutations. Fail-silent secondary write. Distinct from system_logs (Flight Recorder) and audit_logs (task telemetry).';

COMMENT ON COLUMN public.system_audit_logs.operator_id IS
  'Session-stamped auth.users.id. Never accepted from the client.';

COMMENT ON COLUMN public.system_audit_logs.payload IS
  'Structured mutation facts (pesewa integers, run ids). jsonb, never text-encoded money.';

CREATE INDEX IF NOT EXISTS idx_system_audit_logs_created_at
  ON public.system_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_system_audit_logs_operator_id
  ON public.system_audit_logs (operator_id);

CREATE INDEX IF NOT EXISTS idx_system_audit_logs_action_type
  ON public.system_audit_logs (action_type);

ALTER TABLE public.system_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "system_audit_logs_insert_authenticated" ON public.system_audit_logs;
CREATE POLICY "system_audit_logs_insert_authenticated" ON public.system_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (operator_id = auth.uid());

DROP POLICY IF EXISTS "system_audit_logs_select_tier1" ON public.system_audit_logs;
CREATE POLICY "system_audit_logs_select_tier1" ON public.system_audit_logs
  FOR SELECT TO authenticated
  USING (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "system_audit_logs_no_update" ON public.system_audit_logs;
CREATE POLICY "system_audit_logs_no_update" ON public.system_audit_logs
  FOR UPDATE TO authenticated
  USING (false);

DROP POLICY IF EXISTS "system_audit_logs_no_delete" ON public.system_audit_logs;
CREATE POLICY "system_audit_logs_no_delete" ON public.system_audit_logs
  FOR DELETE TO authenticated
  USING (false);

REVOKE ALL ON public.system_audit_logs FROM anon, public;
GRANT SELECT, INSERT ON public.system_audit_logs TO authenticated;
GRANT ALL ON public.system_audit_logs TO service_role;
REVOKE UPDATE, DELETE ON public.system_audit_logs FROM authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 2. public.payroll_runs / public.payroll_distributions
-- ════════════════════════════════════════════════════════════════════════════
--
-- Monetary columns are numeric(12,2). Application writes convert to integer
-- pesewas (Math.round(val * 100)) then back to canonical two-decimal text.
-- Never float/double.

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
  'Distribution Run header. Tier 1 only. Amounts are pesewa-precise numeric(12,2).';

CREATE INDEX IF NOT EXISTS idx_payroll_runs_status
  ON public.payroll_runs (status);

CREATE INDEX IF NOT EXISTS idx_payroll_runs_created_at
  ON public.payroll_runs (created_at DESC);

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

CREATE INDEX IF NOT EXISTS idx_payroll_distributions_run_id
  ON public.payroll_distributions (run_id);

CREATE INDEX IF NOT EXISTS idx_payroll_distributions_profile_id
  ON public.payroll_distributions (profile_id);

ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_distributions ENABLE ROW LEVEL SECURITY;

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

REVOKE ALL ON public.payroll_runs FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payroll_runs TO authenticated;
GRANT ALL ON public.payroll_runs TO service_role;

REVOKE ALL ON public.payroll_distributions FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payroll_distributions TO authenticated;
GRANT ALL ON public.payroll_distributions TO service_role;


-- ════════════════════════════════════════════════════════════════════════════
-- 3. public.system_logs — Flight Recorder (re-assert if missing)
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.system_logs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id   uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  action     text NOT NULL,
  entity_id  uuid,
  metadata   jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_system_logs_created_at
  ON public.system_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_system_logs_actor_id
  ON public.system_logs (actor_id);

ALTER TABLE public.system_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "system_logs_insert_authenticated" ON public.system_logs;
CREATE POLICY "system_logs_insert_authenticated" ON public.system_logs
  FOR INSERT TO authenticated
  WITH CHECK (actor_id = auth.uid());

DROP POLICY IF EXISTS "system_logs_select_tier1" ON public.system_logs;
CREATE POLICY "system_logs_select_tier1" ON public.system_logs
  FOR SELECT TO authenticated
  USING (public.get_user_tier() = 1);

DROP POLICY IF EXISTS "system_logs_no_update" ON public.system_logs;
CREATE POLICY "system_logs_no_update" ON public.system_logs
  FOR UPDATE TO authenticated
  USING (false);

DROP POLICY IF EXISTS "system_logs_no_delete" ON public.system_logs;
CREATE POLICY "system_logs_no_delete" ON public.system_logs
  FOR DELETE TO authenticated
  USING (false);

REVOKE ALL ON public.system_logs FROM anon, public;
GRANT SELECT, INSERT ON public.system_logs TO authenticated;
GRANT ALL ON public.system_logs TO service_role;
REVOKE UPDATE, DELETE ON public.system_logs FROM authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 4. Column extensions — armory / tasks / ledger / identity / messaging
-- ════════════════════════════════════════════════════════════════════════════
--
-- Each ADD is IF NOT EXISTS so a database that already ran the dated
-- migrations is a no-op. Constraints are added only when absent.

ALTER TABLE public.armory_documents
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'departmental';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'armory_documents_audience_check'
       AND conrelid = 'public.armory_documents'::regclass
  ) THEN
    ALTER TABLE public.armory_documents
      ADD CONSTRAINT armory_documents_audience_check
      CHECK (audience IN ('global', 'departmental'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_armory_documents_audience
  ON public.armory_documents (audience);

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS classification text NOT NULL DEFAULT 'standard';

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS attachment_urls text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS project_id uuid;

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
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tasks_classification ON public.tasks (classification);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date       ON public.tasks (due_date);

ALTER TABLE public.dm_messages
  ADD COLUMN IF NOT EXISTS attachment_url text;

ALTER TABLE public.dm_threads
  ADD COLUMN IF NOT EXISTS name text;

ALTER TABLE public.financials
  ADD COLUMN IF NOT EXISTS department text;

ALTER TABLE public.financials
  ADD COLUMN IF NOT EXISTS payment_due_date date;

ALTER TABLE public.project_budgets
  ADD COLUMN IF NOT EXISTS department text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS vault_access text NOT NULL DEFAULT 'DENIED';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'profiles_vault_access_check'
       AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_vault_access_check
      CHECK (vault_access IN ('GRANTED', 'DENIED'));
  END IF;
END $$;


-- ════════════════════════════════════════════════════════════════════════════
-- 5. Conditional custom-role grants — environment portable
-- ════════════════════════════════════════════════════════════════════════════
--
-- mc_auditor is provisioned only on the forensic-enabled production project.
-- Fresh hosted instances and local Docker do not have this role. An
-- unconditional GRANT USAGE / GRANT SELECT is a hard abort (role "mc_auditor"
-- does not exist) — the exact failure that blocked `supabase db pull`.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mc_auditor') THEN
    GRANT USAGE ON SCHEMA forensics TO mc_auditor;
    IF to_regclass('forensics.audit_logs') IS NOT NULL THEN
      GRANT SELECT ON TABLE forensics.audit_logs TO mc_auditor;
    END IF;
  END IF;
END $$;


-- ============================================================================
-- VERIFY (after db push, not run here):
--   SELECT to_regclass('public.system_audit_logs');
--   SELECT to_regclass('public.payroll_runs');
--   SELECT to_regclass('public.payroll_distributions');
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='tasks'
--      AND column_name IN ('classification','attachment_urls','project_id');
--   SELECT rolname FROM pg_roles WHERE rolname = 'mc_auditor';
--     -- may be empty on a fresh instance; grants above must still succeed.
-- ============================================================================
