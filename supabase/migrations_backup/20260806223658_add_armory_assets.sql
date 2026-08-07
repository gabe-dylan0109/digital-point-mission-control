-- Armory Engine: public.armory_assets.
--
-- Replaces the session-local `assets` useState array in
-- components/Armory.tsx, seeded from lib/data.ts's ARMORY_ASSETS mock.
--
-- COLUMN SET derived from the ACTUAL ArmoryAsset interface in lib/types.ts
-- (title / subtitle / icon / url / pinned / department), not from the
-- name/type/clearance shape suggested in the brief — those fields do not
-- exist on this entity, and inventing them would leave the UI writing to
-- columns nothing reads.
--
-- NOTE: this file is distinct from 20260803145338_armory_assets.sql, which
-- despite its filename created public.armory_DOCUMENTS (the Knowledge Vault
-- SOP table). Different entity, different table; both coexist.

CREATE TABLE IF NOT EXISTS public.armory_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '',
  subtitle text NOT NULL DEFAULT '',
  -- Constrained to the exact union in lib/types.ts's ArmoryAsset['icon'].
  -- ICON_MAP in Armory.tsx indexes directly by this value, so an
  -- out-of-vocabulary string would resolve to `undefined` and crash the
  -- render on <Icon />.
  icon text NOT NULL DEFAULT 'pin'
    CHECK (icon IN ('pin', 'key', 'database', 'external')),
  url text,
  pinned boolean NOT NULL DEFAULT false,
  -- Nullable BY DESIGN, and it is a real access control input, not just a
  -- label: selectVisibleArmoryAssets() treats a missing/unrecognised
  -- department as 'unassigned' and hides the asset from every non-executive.
  -- NULL therefore means "Tier 1 exclusive", mirroring selectVisibleTasks().
  department text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_armory_assets_department ON public.armory_assets(department);

CREATE OR REPLACE FUNCTION public.set_armory_assets_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS armory_assets_set_updated_at ON public.armory_assets;
CREATE TRIGGER armory_assets_set_updated_at
  BEFORE UPDATE ON public.armory_assets
  FOR EACH ROW EXECUTE FUNCTION public.set_armory_assets_updated_at();

ALTER TABLE public.armory_assets ENABLE ROW LEVEL SECURITY;

-- SECURITY DEFINER so the policy can read public.profiles regardless of the
-- caller's own row-level permissions there. CREATE OR REPLACE rather than
-- assuming the function exists (pg_proc is unreachable from the app
-- environment), keeping this migration self-contained and order-independent.
CREATE OR REPLACE FUNCTION public.get_user_tier()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT tier FROM public.profiles WHERE id = auth.uid();
$$;

-- READ: every authenticated user. Department-level scoping is applied in the
-- application by selectVisibleArmoryAssets(), which is a UI silo rather than
-- a security boundary — the Armory is a shared company asset register.
DROP POLICY IF EXISTS "armory_assets_read_authenticated" ON public.armory_assets;
CREATE POLICY "armory_assets_read_authenticated" ON public.armory_assets
  FOR SELECT TO authenticated
  USING (true);

-- WRITE: Tier 1 and Tier 2 only. Separate policies per command rather than
-- one FOR ALL, so read access can never be widened or narrowed by accident
-- when a write rule is edited.
--
-- A caller with no profiles row yields NULL from get_user_tier(); NULL <= 2
-- evaluates to NULL, which Postgres treats as "not true" — so these fail
-- CLOSED for an unprovisioned user rather than granting access.
DROP POLICY IF EXISTS "armory_assets_insert_tier1_2" ON public.armory_assets;
CREATE POLICY "armory_assets_insert_tier1_2" ON public.armory_assets
  FOR INSERT TO authenticated
  WITH CHECK (public.get_user_tier() <= 2);

DROP POLICY IF EXISTS "armory_assets_update_tier1_2" ON public.armory_assets;
CREATE POLICY "armory_assets_update_tier1_2" ON public.armory_assets
  FOR UPDATE TO authenticated
  USING (public.get_user_tier() <= 2)
  WITH CHECK (public.get_user_tier() <= 2);

DROP POLICY IF EXISTS "armory_assets_delete_tier1_2" ON public.armory_assets;
CREATE POLICY "armory_assets_delete_tier1_2" ON public.armory_assets
  FOR DELETE TO authenticated
  USING (public.get_user_tier() <= 2);
