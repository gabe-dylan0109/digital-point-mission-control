-- ============================================================================
-- OPEN THE MESSAGING MATRIX — company-wide roster, masked sensitive columns
-- (Option B) · DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- GOAL: every operator can find and message every other operator, WITHOUT
-- gaining access to their personal phone number or their security posture.
--
-- ── WHY A VIEW AND NOT A WIDER RLS POLICY ──────────────────────────────────
-- RLS filters ROWS. It cannot mask COLUMNS. `USING (true)` on profiles would
-- hand every authenticated operator the whole row — emergency_contact,
-- clearance and vault_access included — and no client-side omission fixes
-- that, because the data has already crossed the wire.
--
-- Column-level `REVOKE SELECT (col)` is the other native tool, but it is
-- unconditional: revoking emergency_contact from `authenticated` would also
-- block operators reading their OWN number and Tier 1 doing legitimate
-- administration. The rule here is conditional, so a GRANT cannot express it.
--
-- A view with CASE masking is the mechanism that can: one row per operator,
-- sensitive columns resolved per-caller, evaluated in the database.
--
-- ── THE TWO-PART STRUCTURE (both halves are required) ──────────────────────
--   1. public.profiles SELECT is RESTRICTED to the caller's own row.
--      Any direct `from('profiles').select(...)` therefore returns only you —
--      so a future query that forgets to use the view leaks nothing. This is
--      the fail-safe: the insecure path returns too little, never too much.
--   2. public.directory_profiles is the ONLY company-wide read surface, and
--      it masks the three sensitive columns.
--
-- Dropping (1) would make the view cosmetic — anyone could bypass it by
-- querying the table. Dropping (2) would break the directory. Neither half
-- works alone.
--
-- ── WHY security_invoker IS OFF (the default) ──────────────────────────────
-- With security_invoker = on the view would run under the CALLER's RLS, hit
-- the own-row-only policy from (1), and return exactly one row — useless as a
-- directory. Left as a definer-rights view, it reads the base table as its
-- owner and the CASE expressions below become the entire access control.
-- That is deliberate, and it is why every branch is spelled out explicitly.
--
-- CRITICAL CORRECTNESS POINT: definer rights do NOT change who the caller is.
-- auth.uid() reads the per-request JWT claim from a session GUC, and
-- get_user_tier() is itself SECURITY DEFINER over auth.uid(). Both therefore
-- evaluate against the REQUESTING operator on every row, even though the view
-- reads the table with elevated privilege. Masking is per-caller, per-row.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. RESTRICT THE BASE TABLE
-- ════════════════════════════════════════════════════════════════════════════
--
-- profiles_select_roster (Tier 1 all / others own-department) and
-- profiles_select_dm_counterparties (anyone you share a thread with) both
-- returned FULL rows to peers — emergency_contact included. Neither can
-- survive alongside a masking view, because either one would let a caller
-- read unmasked columns straight from the table and bypass the mask entirely.
DROP POLICY IF EXISTS "profiles_select_roster" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_dm_counterparties" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_all_authenticated" ON public.profiles;

-- Own row only. Re-asserted idempotently; this is now the ONLY SELECT policy
-- on the base table.
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

COMMENT ON POLICY "profiles_select_own" ON public.profiles IS
  'Own row only. Company-wide reads go through public.directory_profiles, which masks emergency_contact / clearance / vault_access.';


-- ════════════════════════════════════════════════════════════════════════════
-- 2. THE MASKING VIEW
-- ════════════════════════════════════════════════════════════════════════════
--
-- One row per operator — row visibility IS company-wide, which is the point.
-- Column visibility is conditional.
--
-- ACCESS RULE, applied identically to all three sensitive columns:
--     reading your OWN row            -> real value
--     requesting operator is Tier 1   -> real value
--     otherwise                       -> NULL
--
-- Fails CLOSED on an unknown tier: get_user_tier() returns NULL for a caller
-- with no readable profile, and `NULL = 1` evaluates to NULL — not true — so
-- the CASE falls through to the ELSE and masks.
CREATE OR REPLACE VIEW public.directory_profiles AS
SELECT
  -- ── Non-sensitive: pass through untouched ────────────────────────────────
  p.id,
  p.full_name,
  p.tier,
  p.department,
  p.avatar_url,
  p.created_at,

  -- ── Sensitive: masked per-caller ─────────────────────────────────────────
  -- A personal phone number. Visible to its owner and to Tier 1 only.
  CASE
    WHEN auth.uid() = p.id OR public.get_user_tier() = 1 THEN p.emergency_contact
    ELSE NULL
  END AS emergency_contact,

  -- Security posture. Peer-readable clearance lets any operator enumerate who
  -- holds what — org-chart intelligence that has no place in a chat picker.
  CASE
    WHEN auth.uid() = p.id OR public.get_user_tier() = 1 THEN p.clearance
    ELSE NULL
  END AS clearance,

  CASE
    WHEN auth.uid() = p.id OR public.get_user_tier() = 1 THEN p.vault_access
    ELSE NULL
  END AS vault_access

FROM public.profiles p;

COMMENT ON VIEW public.directory_profiles IS
  'Company-wide operator roster. Definer-rights view over public.profiles: every row is visible, but emergency_contact / clearance / vault_access resolve to NULL unless the caller owns the row or is Tier 1. The ONLY sanctioned multi-row read of profiles.';

-- anon must never reach the roster; the view carries no RLS of its own, so the
-- GRANT is the gate on who may execute it at all.
REVOKE ALL ON public.directory_profiles FROM PUBLIC;
REVOKE ALL ON public.directory_profiles FROM anon;
GRANT SELECT ON public.directory_profiles TO authenticated;


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE sel_n integer; view_ok boolean;
BEGIN
  SELECT count(*) INTO sel_n
    FROM pg_policy
   WHERE polrelid = 'public.profiles'::regclass AND polcmd = 'r';

  SELECT EXISTS (
    SELECT 1 FROM pg_views
     WHERE schemaname = 'public' AND viewname = 'directory_profiles'
  ) INTO view_ok;

  RAISE NOTICE 'profiles: % SELECT policy/policies (expect 1 — own row only).', sel_n;
  RAISE NOTICE 'directory_profiles view present: %', view_ok;
  RAISE NOTICE 'Sensitive columns are masked for peers; Tier 1 and self read them in full.';
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY — as a TIER 3 operator, not service_role:
--   SELECT count(*) FROM public.directory_profiles;
--   -- expect the FULL roster (company-wide visibility)
--
--   SELECT full_name, emergency_contact, clearance, vault_access
--     FROM public.directory_profiles WHERE id <> auth.uid();
--   -- expect all three columns NULL for every peer
--
--   SELECT emergency_contact FROM public.directory_profiles WHERE id = auth.uid();
--   -- expect the REAL value — you can always read your own
--
--   SELECT count(*) FROM public.profiles;
--   -- expect 1. The base table is own-row only; anything querying it
--   -- directly for a roster is a bug, and this is how it surfaces.
--
-- AS TIER 1: every column resolves for every row.
--
-- ROLLBACK:
--   DROP VIEW public.directory_profiles;
--   CREATE POLICY "profiles_select_roster" ON public.profiles
--     FOR SELECT TO authenticated
--     USING (public.get_user_tier() = 1
--            OR department IS NOT DISTINCT FROM public.get_user_department());
--
-- NOTE ON dm_threads: untouched. Its policies gate on is_thread_participant(),
-- which is correct — a public DIRECTORY is not public MESSAGE HISTORY.
-- ============================================================================
