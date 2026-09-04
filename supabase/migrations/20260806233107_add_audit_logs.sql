-- Immutable Ledger: public.audit_logs.
--
-- Replaces the session-local `auditLog` useState array in DashboardShell.tsx.
-- Telemetry that only ever lived in one browser tab is not an audit trail —
-- an RBAC denial recorded there vanished the moment the tab closed.
--
-- COLUMN SET derived from the ACTUAL AuditLogEntry interface
-- (type / taskId / message / timestamp / mentionedUserId), not from the
-- action/target/actor shape suggested in the brief — those fields do not
-- exist on this entity and nothing reads them.

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Constrained to the exact union in AuditLogEntry['type'].
  -- selectNotifications() branches on these values; an out-of-vocabulary
  -- string would silently fall through every branch and be invisible.
  type text NOT NULL
    CHECK (type IN ('STATUS_UPDATE', 'ACCESS_DENIED', 'COMMENT_ADDED', 'TASK_ASSIGNED', 'MENTION')),
  message text NOT NULL,
  -- TEXT holding a display_id ('DP-001'), NOT a uuid FK to tasks.
  -- Two deliberate reasons: the frontend's Task.id IS display_id (see
  -- mapTaskRowToTask) and selectNotifications compares against it directly;
  -- and an FK with ON DELETE CASCADE would let deleting a task erase its own
  -- audit history — precisely what an immutable ledger must prevent.
  task_id text,
  -- ON DELETE SET NULL, never CASCADE: removing a person must not delete the
  -- record of what they did. The ledger outlives the actor.
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  mentioned_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Ledger is read newest-first and filtered by recipient.
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_mentioned_user_id ON public.audit_logs(mentioned_user_id);

-- No updated_at column and no update trigger, by design: a row that can
-- record its own modification is a row that is expected to be modified.

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.get_user_tier()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT tier FROM public.profiles WHERE id = auth.uid();
$$;

-- APPEND: any authenticated user may write telemetry. Logging must never be
-- the thing that fails — an RBAC denial has to be recordable by the very
-- user who was denied.
DROP POLICY IF EXISTS "audit_logs_insert_authenticated" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_authenticated" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (true);

-- READ: Tier 1 only.
--
-- ⚠ FUNCTIONAL CONSEQUENCE, flagged rather than buried: Sidebar.tsx's
-- notification bell is driven by selectNotifications(currentUser, auditLog,
-- tasks), which includes MENTION entries scoped to the recipient. With reads
-- restricted to Tier 1, Tier 2 and Tier 3 users will receive an empty array
-- and their notification bell will be permanently empty — including for
-- @mentions addressed directly to them. That is what this brief specified,
-- and it is defensible for a security ledger, but it IS a behaviour change.
--
-- To let non-executives see only what is addressed to them, add alongside
-- (permissive policies are OR'd, so this widens nothing for anyone else):
--
--   CREATE POLICY "audit_logs_select_own_mentions" ON public.audit_logs
--     FOR SELECT TO authenticated
--     USING (mentioned_user_id = auth.uid());
--
-- Left commented out rather than applied, because widening read access on an
-- audit ledger is a decision for the Managing Director, not a default.
DROP POLICY IF EXISTS "audit_logs_select_tier1" ON public.audit_logs;
CREATE POLICY "audit_logs_select_tier1" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.get_user_tier() = 1);

-- IMMUTABILITY.
--
-- With RLS enabled, a command with no matching policy is already denied — so
-- omitting UPDATE/DELETE policies would technically suffice. These explicit
-- USING (false) policies are declared anyway so the prohibition is visible
-- in the schema itself: a future engineer adding a permissive FOR ALL policy
-- has to consciously delete these, rather than silently making the ledger
-- mutable by omission.
DROP POLICY IF EXISTS "audit_logs_no_update" ON public.audit_logs;
CREATE POLICY "audit_logs_no_update" ON public.audit_logs
  FOR UPDATE TO authenticated
  USING (false);

DROP POLICY IF EXISTS "audit_logs_no_delete" ON public.audit_logs;
CREATE POLICY "audit_logs_no_delete" ON public.audit_logs
  FOR DELETE TO authenticated
  USING (false);

-- Belt and braces at the privilege layer as well as the policy layer: even
-- if a permissive policy were added later, the role simply lacks the verb.
REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated;
