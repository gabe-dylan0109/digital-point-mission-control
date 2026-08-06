-- CRM Engine: public.client_deals.
--
-- Replaces the session-local `clientDeals` useState array in
-- components/ExecutiveVault.tsx, which had no backing table at all — every
-- deal a founder entered was lost on refresh.

CREATE TABLE IF NOT EXISTS public.client_deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client text NOT NULL DEFAULT '',
  deal text NOT NULL DEFAULT '',
  -- TEXT, not DATE, deliberately: the existing UI is a free-text input whose
  -- prior mock values were strings like 'Jul 08, 2026'. A DATE column would
  -- reject those outright with 22007. Migrate to DATE alongside a date-picker
  -- input, not before.
  last_contacted text NOT NULL DEFAULT '',
  next_action text NOT NULL DEFAULT '',
  stage text NOT NULL DEFAULT 'NEGOTIATION'
    CHECK (stage IN ('NEGOTIATION', 'PENDING', 'CLOSED')),
  -- ON DELETE SET NULL so removing a departed operator's profile orphans
  -- the deal (still visible, still reassignable) rather than deleting
  -- revenue history.
  owner_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Every column except owner_id is NOT NULL DEFAULT '' because the UI creates
-- a blank row first and fills it in via inline editing — an insert with no
-- values must succeed rather than fail a NOT NULL constraint.

CREATE INDEX IF NOT EXISTS idx_client_deals_owner_id ON public.client_deals(owner_id);
CREATE INDEX IF NOT EXISTS idx_client_deals_stage ON public.client_deals(stage);

CREATE OR REPLACE FUNCTION public.set_client_deals_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS client_deals_set_updated_at ON public.client_deals;
CREATE TRIGGER client_deals_set_updated_at
  BEFORE UPDATE ON public.client_deals
  FOR EACH ROW EXECUTE FUNCTION public.set_client_deals_updated_at();

ALTER TABLE public.client_deals ENABLE ROW LEVEL SECURITY;

-- SECURITY DEFINER so the policy can read public.profiles regardless of the
-- caller's own row-level permissions there — without it the check can
-- deadlock against itself. CREATE OR REPLACE rather than assuming the
-- function exists: it was first defined in 20260803145338_armory_assets.sql,
-- but function existence cannot be verified from this environment (pg_proc
-- is unreachable without a linked CLI). Redefining it identically makes this
-- migration self-contained and order-independent.
--
-- tier is compared as an INTEGER. Comparing it against a descriptive string
-- such as 'Tier 1 — Executive' is exactly what produced the earlier
-- ERROR 22P02: invalid input syntax for type integer.
CREATE OR REPLACE FUNCTION public.get_user_tier()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT tier FROM public.profiles WHERE id = auth.uid();
$$;

-- Zero-Trust: Tier 1 (Executive) only, matching public.financials and
-- public.project_budgets. Client Intelligence lives inside the Executive
-- Vault, which is already Tier 1-gated at the sidebar (L1) and at mount
-- (L2); this is the third, authoritative layer.
DROP POLICY IF EXISTS "client_deals_tier1_access" ON public.client_deals;
CREATE POLICY "client_deals_tier1_access" ON public.client_deals
  FOR ALL TO authenticated
  USING (public.get_user_tier() = 1)
  WITH CHECK (public.get_user_tier() = 1);
