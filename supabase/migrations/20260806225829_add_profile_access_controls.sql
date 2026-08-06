-- Zero-Trust Access Control: clearance + vault_access on public.profiles.
--
-- Replaces the session-local `accessRecords` array in ExecutiveVault.tsx.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS clearance text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS vault_access text
  CONSTRAINT profiles_vault_access_check CHECK (vault_access IN ('GRANTED', 'DENIED'));

-- Both nullable with no default: NULL means "never explicitly set", which is
-- distinct from an executive deliberately choosing DENIED. The UI derives a
-- sensible display value from `tier` when these are NULL rather than the
-- database inventing one.


-- ════════════════════════════════════════════════════════════════════════
-- ⚠ WHY THIS USES A SECURITY DEFINER FUNCTION AND NOT A PLAIN RLS POLICY
--
-- 20260806134128_v1_launch_schema.sql locked profiles down at the COLUMN
-- level, deliberately, to stop privilege escalation:
--
--     REVOKE UPDATE ON public.profiles FROM authenticated;
--     GRANT UPDATE (full_name, avatar_url, emergency_contact) ... ;
--
-- That grant is ANDed with RLS. So:
--
--   • A plain `.update({ clearance })` from the app FAILS with "permission
--     denied for column clearance" — an RLS policy alone cannot re-open a
--     column the role was never granted.
--
--   • Simply adding `GRANT UPDATE (clearance, vault_access) TO authenticated`
--     would fix that failure and CREATE A PRIVILEGE ESCALATION HOLE: the
--     existing "Users can update own profile" policy permits any user to
--     update their OWN row, so every Tier 3 operator could then set their own
--     clearance and vault_access. RLS grants rows, not columns — it cannot
--     express "you may edit your name but not your clearance".
--
-- A SECURITY DEFINER function is the correct instrument: it executes with the
-- owner's privileges (so no broad column grant is needed), and it performs
-- its OWN tier check against the CALLER's identity before writing. Callers
-- get exactly one narrow, audited path to these two columns.
-- ════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.admin_update_user_access(
  target_user_id uuid,
  new_clearance text DEFAULT NULL,
  new_vault_access text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_tier integer;
BEGIN
  -- Caller identity comes from auth.uid(), never from an argument — a
  -- client cannot claim to be someone else.
  SELECT tier INTO caller_tier FROM public.profiles WHERE id = auth.uid();

  -- NULL (no profile row) fails this check, so an unprovisioned session is
  -- rejected rather than slipping through a NULL comparison.
  IF caller_tier IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Tier 1 clearance required to modify access control.';
  END IF;

  IF new_vault_access IS NOT NULL AND new_vault_access NOT IN ('GRANTED', 'DENIED') THEN
    RAISE EXCEPTION 'Invalid vault_access value: %', new_vault_access;
  END IF;

  -- COALESCE keeps this a partial update: passing NULL for a parameter
  -- leaves that column untouched rather than blanking it.
  UPDATE public.profiles
  SET
    clearance = COALESCE(new_clearance, clearance),
    vault_access = COALESCE(new_vault_access, vault_access)
  WHERE id = target_user_id;
END;
$$;

-- EXECUTE is granted broadly; the function's internal tier check is the real
-- gate. A non-Tier-1 caller reaches the function and is refused by it.
GRANT EXECUTE ON FUNCTION public.admin_update_user_access(uuid, text, text) TO authenticated;


-- Uniquely named so it cannot clash with or replace "Users can update own
-- profile", which remains the path for a user editing their own name/avatar/
-- emergency contact.
--
-- Defense in depth only: this permits a Tier 1 user to target ANY row, but
-- the column-level GRANT above still restricts WHICH columns they may touch
-- directly. clearance and vault_access remain reachable solely through
-- admin_update_user_access(). Deliberately NOT paired with a column grant —
-- adding one would reintroduce the escalation described above.
DROP POLICY IF EXISTS "Tier 1 users can update access columns" ON public.profiles;
CREATE POLICY "Tier 1 users can update access columns" ON public.profiles
  FOR UPDATE TO authenticated
  USING (public.get_user_tier() = 1)
  WITH CHECK (public.get_user_tier() = 1);
