-- Additive SELECT on public.profiles for Tier 1.
--
-- Does NOT drop or replace profiles_select_own (own-row) or any other
-- existing policy. Permissive policies are OR'd, so Tier 2/3 remain
-- own-row on the base table; Tier 1 may now read every profiles row.
--
-- Motivation: Flight Recorder resolves actor names from operator ids.
-- profiles_select_own made every peer lookup return zero rows, so the UI
-- showed "Unknown operator" for anyone except the current user.
--
-- Sensitive columns (emergency_contact, clearance, vault_access) are already
-- visible to Tier 1 via directory_profiles. This policy does not widen that
-- set; it only restores a direct SELECT path the roster view already grants.
--
-- Apply with: npx supabase db push
-- Do not DROP profiles_select_own.

DROP POLICY IF EXISTS "profiles_select_tier1" ON public.profiles;
CREATE POLICY "profiles_select_tier1" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.get_user_tier() = 1);

COMMENT ON POLICY "profiles_select_tier1" ON public.profiles IS
  'Tier 1 may SELECT every profiles row. Additive; own-row policy for other tiers is unchanged.';
