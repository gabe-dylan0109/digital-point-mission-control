-- ============================================================================
-- PGRST116 ROOT CAUSE: public.profiles has RLS ENABLED and NO SELECT POLICY.
-- ============================================================================
--
-- Postgres RLS is deny-by-default. Enabling RLS on a table without a
-- permissive SELECT policy makes every row invisible to every non-superuser
-- role — the rows still exist, they are simply filtered out of the result
-- set before PostgREST ever sees them. PostgREST then reports what it
-- actually received: zero rows. `.single()` requires exactly one, so it
-- raises PGRST116 "The result contains 0 rows".
--
-- This is why the failure looked like a missing row when the row provably
-- exists:
--   * service_role (bypasses RLS entirely) returns the profile.
--   * anon / authenticated (subject to RLS) return [].
--
-- Verified against the live database during diagnosis, read-only:
--   service_role -> Content-Range: 0-0/1   (the row exists)
--   anon         -> []                     (RLS is on and filtering)
--   profiles.id  = 7778c543-…-0b61b3fdf066
--   auth.users.id= 7778c543-…-0b61b3fdf066 (ids match exactly)
--
-- Every migration in this repo was grepped for a SELECT policy on
-- public.profiles: there is none. The gap was never noticed earlier because
-- every tier check in the codebase (get_user_tier, is_finance_authorized,
-- is_thread_participant) is SECURITY DEFINER — those run as the function
-- owner and bypass RLS, so authorization gating kept working perfectly while
-- every *direct* client read of profiles silently returned nothing. Ten read
-- sites were affected simultaneously (app/page.tsx plus nine Server Actions),
-- which is why the roster, directory, assignee dropdowns and Vault access
-- table all rendered empty.
--
-- NOTE: this file only declares the fix. It is NOT executed against the
-- cloud database by this change — apply it deliberately (see footer).

-- ── 0. Ensure RLS is actually on ────────────────────────────────────────────
-- Idempotent and intentional. The policies below are the whole security
-- model for this table; enabling RLS here guarantees they are enforced
-- rather than quietly inert if the flag were ever cleared.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- ── 1. Helper: caller's own department ──────────────────────────────────────
-- SECURITY DEFINER is REQUIRED, not stylistic. A policy ON public.profiles
-- that inlined `SELECT department FROM public.profiles WHERE id = auth.uid()`
-- would re-enter the very policy being evaluated and abort with
-- "infinite recursion detected in policy for relation profiles". Running as
-- the function owner bypasses RLS for this one narrow lookup and breaks the
-- cycle — the same pattern already proven by is_thread_participant().
--
-- The function reads ONLY the caller's own row (WHERE id = auth.uid()) and
-- returns a single scalar, so the definer privilege cannot be used to read
-- anyone else's data.
CREATE OR REPLACE FUNCTION public.get_user_department()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT department FROM public.profiles WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.get_user_department() FROM public;
GRANT EXECUTE ON FUNCTION public.get_user_department() TO authenticated;

-- ── 2. Helper: does the caller share a DM thread with this person? ──────────
-- Same recursion argument. Without this, group conversations that span
-- departments would render with blank participant names, because the
-- department-scoped policy below would hide the counterpart's profile.
-- Scoped strictly to counterparties in threads the caller is already in.
CREATE OR REPLACE FUNCTION public.shares_dm_thread_with(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.dm_participants AS mine
    JOIN public.dm_participants AS theirs
      ON theirs.thread_id = mine.thread_id
    WHERE mine.user_id = auth.uid()
      AND theirs.user_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION public.shares_dm_thread_with(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.shares_dm_thread_with(uuid) TO authenticated;

-- ── 3. THE FIX: a user may always read their own profile ────────────────────
-- This single policy is what unblocks login. app/page.tsx's
-- `.eq('id', user.id).single()` matches exactly this predicate.
--
-- TO authenticated (never `public`): an unauthenticated caller has
-- auth.uid() = NULL, and `NULL = id` evaluates to NULL — not true — so anon
-- is already excluded by the predicate. Naming the role as well makes that
-- exclusion explicit rather than incidental.
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

-- ── 4. Roster visibility, mirroring the app's existing silo doctrine ────────
-- Tier 1 (Executive) sees the whole roster; everyone else sees only their
-- own department. This is deliberately the SAME rule fetchAssignableProfiles
-- already enforces in application code — declaring it here means the rule is
-- enforced by the database rather than merely by the Server Action, so it
-- holds even against a caller crafting requests by hand.
--
-- This does NOT widen access beyond what the UI already intends to show; it
-- is what makes the assignee dropdowns, directory and Vault access table
-- return rows at all instead of an empty list.
DROP POLICY IF EXISTS "profiles_select_roster" ON public.profiles;
CREATE POLICY "profiles_select_roster" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    public.get_user_tier() = 1
    OR department IS NOT DISTINCT FROM public.get_user_department()
  );

-- ── 5. DM counterparties ────────────────────────────────────────────────────
-- Narrow addition so cross-department conversations resolve real names.
DROP POLICY IF EXISTS "profiles_select_dm_counterparties" ON public.profiles;
CREATE POLICY "profiles_select_dm_counterparties" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.shares_dm_thread_with(id));

-- ── 6. Confirm the SELECT grant exists ──────────────────────────────────────
-- RLS filters ROWS; GRANT controls whether the role may issue SELECT on the
-- table at all. Both are required. A prior migration ran
-- `REVOKE UPDATE ON public.profiles FROM authenticated` — that touched only
-- UPDATE, but this makes the SELECT privilege explicit rather than assumed.
GRANT SELECT ON public.profiles TO authenticated;

-- ============================================================================
-- Multiple permissive SELECT policies on one table are OR-ed together, so a
-- row is visible if ANY of policies 3/4/5 admits it. Policy 3 alone
-- guarantees a user can always reach their own row, which is the specific
-- condition that unblocks login.
--
-- TO APPLY (not run automatically by this change):
--   supabase db push
-- or paste this file into the Supabase Dashboard SQL Editor.
--
-- VERIFY afterwards — as the logged-in user, not service_role:
--   select id, full_name from public.profiles where id = auth.uid();
-- One row means the blockade is cleared.
-- ============================================================================
