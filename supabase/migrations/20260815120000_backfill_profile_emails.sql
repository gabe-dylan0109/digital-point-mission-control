-- ============================================================================
-- BACKFILL public.profiles.email FROM auth.users
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- ⚠ PREMISE CORRECTION — READ BEFORE APPLYING.
--
-- The directive describes "foundational Tier 1 accounts missing email values".
-- Verified against the live schema, that is not the shape of the problem:
-- public.profiles has NO email column at all. Confirmed both from the schema
-- (id, full_name, tier, department, created_at, avatar_url, emergency_contact,
-- clearance, vault_access) and from the standing comment in
-- app/actions/profile.actions.ts, which documents the omission deliberately.
--
-- So this is not a partial backfill of a few rows — EVERY profile lacks an
-- address, because the column was never created. A bare UPDATE would fail with
-- 42703 (column does not exist).
--
-- The ordering below is therefore load-bearing:
--   1. ADD COLUMN email  (nullable — every existing row becomes NULL)
--   2. UPDATE ... WHERE email IS NULL  (the specified guard, now meaningful)
--   3. rebuild directory_profiles so the view exposes the new column
--
-- Step 3 is NOT optional. fetchDirectory() reads the VIEW, not the base table,
-- and a view does not acquire columns its base table gains — it is frozen at
-- its CREATE. Without the rebuild, .select('… email') returns PGRST204 and the
-- entire directory fails to load, which is strictly worse than a missing field.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. THE COLUMN
-- ════════════════════════════════════════════════════════════════════════════

-- Nullable, and deliberately NOT UNIQUE / NOT NULL. auth.users owns identity;
-- this is a denormalised read-cache for the directory UI. A UNIQUE constraint
-- here would let a stale copy block a legitimate signup in GoTrue, making an
-- auth system depend on the consistency of a convenience column.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email text;

COMMENT ON COLUMN public.profiles.email IS
  'Denormalised copy of auth.users.email for directory display. NOT the source of truth — auth.users is. May lag after an address change; see the trigger below.';


-- ════════════════════════════════════════════════════════════════════════════
-- 2. THE BACKFILL
-- ════════════════════════════════════════════════════════════════════════════
--
-- Exact primary-key join, and WHERE p.email IS NULL so no existing value is
-- ever overwritten — the binding constraint of this change. Re-running is a
-- no-op once every row is populated.
--
-- `AND u.email IS NOT NULL` is the addition worth noting: auth.users.email is
-- itself nullable (phone-only and some OAuth identities carry no address).
-- Without it those rows would be "updated" from NULL to NULL, which costs a
-- row rewrite and reports a misleading count.
--
-- Runs with migration privileges, which is what makes reading auth.users
-- possible at all — it is not reachable from the anon or authenticated roles.
UPDATE public.profiles p
   SET email = u.email
  FROM auth.users u
 WHERE p.id = u.id
   AND p.email IS NULL
   AND u.email IS NOT NULL;


-- ════════════════════════════════════════════════════════════════════════════
-- 3. KEEP IT IN SYNC
-- ════════════════════════════════════════════════════════════════════════════
--
-- Without this, the backfill is a one-shot snapshot: an operator who changes
-- their address in GoTrue would show the OLD one in the directory forever,
-- which is worse than showing nothing because it looks authoritative.
--
-- SECURITY DEFINER so the trigger can write public.profiles regardless of the
-- (system) role performing the auth update. search_path pinned — a definer
-- function without it can be hijacked via a caller-controlled search_path.
CREATE OR REPLACE FUNCTION public.sync_profile_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email AND NEW.email IS NOT NULL THEN
    UPDATE public.profiles SET email = NEW.email WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_profile_email ON auth.users;
CREATE TRIGGER trg_sync_profile_email
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_profile_email();


-- ════════════════════════════════════════════════════════════════════════════
-- 4. REBUILD directory_profiles
-- ════════════════════════════════════════════════════════════════════════════
--
-- CREATE OR REPLACE VIEW cannot ADD a column to an existing view — Postgres
-- rejects it with "cannot change name of view column". The view must be
-- dropped and recreated, which is why this is a DROP, not a REPLACE.
--
-- ⚠ EMAIL IS EXPOSED UNMASKED, and that is a deliberate decision worth stating
-- rather than burying. The other three columns here are masked because they
-- are personal or security-sensitive (a private phone number; a clearance
-- level that would let any operator enumerate the org's security posture). A
-- work email in an internal company directory is neither — it is the field the
-- directory exists to provide, and masking it would make the whole feature
-- pointless. If addresses are ever considered sensitive here, wrap this in the
-- same CASE the columns below use.
DROP VIEW IF EXISTS public.directory_profiles;

CREATE VIEW public.directory_profiles AS
SELECT
  -- ── Non-sensitive: pass through untouched ────────────────────────────────
  p.id,
  p.full_name,
  p.tier,
  p.department,
  p.avatar_url,
  p.created_at,
  p.email,

  -- ── Sensitive: masked per-caller (unchanged from the original view) ──────
  -- Fails CLOSED on an unknown tier: get_user_tier() returns NULL for a caller
  -- with no readable profile, and `NULL = 1` is NULL — not true — so the CASE
  -- falls through to the ELSE and masks.
  CASE
    WHEN auth.uid() = p.id OR public.get_user_tier() = 1 THEN p.emergency_contact
    ELSE NULL
  END AS emergency_contact,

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
  'Global operator roster. Definer-rights view over public.profiles: every row is visible, but emergency_contact / clearance / vault_access resolve to NULL unless the caller owns the row or is Tier 1. Email is exposed unmasked as directory data. The ONLY sanctioned multi-row read of profiles.';

-- Grants do NOT survive a DROP — they must be reissued or every authenticated
-- read of the directory fails with "permission denied for view".
REVOKE ALL ON public.directory_profiles FROM anon;
GRANT SELECT ON public.directory_profiles TO authenticated;


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE total_n integer; filled_n integer; missing_n integer;
BEGIN
  SELECT count(*), count(*) FILTER (WHERE email IS NOT NULL)
    INTO total_n, filled_n FROM public.profiles;
  missing_n := total_n - filled_n;

  RAISE NOTICE 'profiles: % total, % with email, % still NULL.', total_n, filled_n, missing_n;
  IF missing_n > 0 THEN
    RAISE NOTICE 'Rows still NULL have no address in auth.users either (phone-only or OAuth identities). The UI renders an em-dash for these.';
  END IF;
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY:
--   SELECT full_name, tier, email FROM public.profiles ORDER BY tier;
--   -- expect every Tier 1 row populated
--
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name = 'directory_profiles' AND column_name = 'email';
--   -- expect one row; if empty, step 4 did not run and fetchDirectory WILL
--   -- fail with PGRST204 once the frontend requests the column.
--
-- ⚠ APPLICATION DEPENDENCY: fetchDirectory() now selects `email`. Shipping
-- that code without this migration breaks the directory outright. They must
-- land together.
-- ============================================================================
