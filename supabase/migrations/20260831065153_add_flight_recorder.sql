-- Flight Recorder / Operations Log: public.system_logs
--
-- Executive operations ledger (actor + action + entity + metadata).
-- Distinct from public.audit_logs, which drives notification/task telemetry.
--
-- READ: Tier 1 only via get_user_tier() = 1 (fails closed on NULL).
-- WRITE: any authenticated operator may INSERT; actor_id must equal auth.uid().
-- IMMUTABLE: UPDATE and DELETE are explicitly denied.

CREATE TABLE IF NOT EXISTS public.system_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  action text NOT NULL,
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_system_logs_created_at
  ON public.system_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_system_logs_actor_id
  ON public.system_logs (actor_id);

ALTER TABLE public.system_logs ENABLE ROW LEVEL SECURITY;

-- INSERT: every authenticated operator may write.
-- actor_id must equal the session uid so a caller cannot impersonate.
DROP POLICY IF EXISTS "system_logs_insert_authenticated" ON public.system_logs;
CREATE POLICY "system_logs_insert_authenticated" ON public.system_logs
  FOR INSERT TO authenticated
  WITH CHECK (actor_id = auth.uid());

-- SELECT: Tier 1 only. get_user_tier() returns NULL for an unknown
-- profile, so this equality fails closed for Tier 2, Tier 3, and
-- unprovisioned users.
DROP POLICY IF EXISTS "system_logs_select_tier1" ON public.system_logs;
CREATE POLICY "system_logs_select_tier1" ON public.system_logs
  FOR SELECT TO authenticated
  USING (public.get_user_tier() = 1);

-- Append-only. Explicit USING (false) so a future FOR ALL policy cannot
-- make the ledger mutable by omission.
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
