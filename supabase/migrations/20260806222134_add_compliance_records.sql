-- Compliance Engine: public.compliance_records.
--
-- Replaces the session-local `complianceRecords` useState array in
-- components/ExecutiveVault.tsx, which had no backing table — every
-- statutory obligation entered was lost on refresh. Of all the session-local
-- surfaces in this app this was the most consequential: these rows represent
-- real tax and regulatory liabilities (GRA, SSNIT, Registrar General).

CREATE TABLE IF NOT EXISTS public.compliance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  obligation text NOT NULL DEFAULT '',
  authority text NOT NULL DEFAULT '',
  -- TEXT, not DATE, deliberately: the existing UI is a free-text input and
  -- prior values were strings like 'Sep 30, 2026' and even 'Filed' — a
  -- non-date sentinel. A DATE column would reject both with 22007.
  -- Migrate to DATE alongside a date picker AND a separate status for
  -- 'Filed', not before.
  due text NOT NULL DEFAULT '',
  -- NUMERIC, not text. The old mock values were display strings carrying a
  -- currency symbol and grouping ('₵6,120'), which cannot be summed,
  -- compared, or sorted. The Server Action parses the UI's free-text input
  -- into a real number before it reaches this column; formatting is a
  -- presentation concern applied on the way out.
  amount numeric(12, 2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'UPCOMING'
    CHECK (status IN ('UPCOMING', 'DUE SOON', 'COMPLIANT', 'OVERDUE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Every column defaults so the UI's "add a blank row, then fill it in
-- inline" flow inserts cleanly rather than failing a NOT NULL constraint.

CREATE INDEX IF NOT EXISTS idx_compliance_records_status ON public.compliance_records(status);

CREATE OR REPLACE FUNCTION public.set_compliance_records_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS compliance_records_set_updated_at ON public.compliance_records;
CREATE TRIGGER compliance_records_set_updated_at
  BEFORE UPDATE ON public.compliance_records
  FOR EACH ROW EXECUTE FUNCTION public.set_compliance_records_updated_at();

ALTER TABLE public.compliance_records ENABLE ROW LEVEL SECURITY;

-- SECURITY DEFINER so the policy can read public.profiles regardless of the
-- caller's own row-level permissions there — without it the check can
-- deadlock against itself. CREATE OR REPLACE rather than assuming the
-- function already exists (pg_proc is unreachable from the app environment,
-- so its presence cannot be verified), which keeps this migration
-- self-contained and order-independent. tier is compared as an INTEGER.
CREATE OR REPLACE FUNCTION public.get_user_tier()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT tier FROM public.profiles WHERE id = auth.uid();
$$;

-- Zero-Trust: Tier 1 (Executive) only, matching financials, project_budgets
-- and client_deals. Statutory Compliance lives inside the Executive Vault,
-- already Tier 1-gated at the sidebar (L1) and at mount (L2); this is the
-- authoritative third layer.
DROP POLICY IF EXISTS "compliance_records_tier1_access" ON public.compliance_records;
CREATE POLICY "compliance_records_tier1_access" ON public.compliance_records
  FOR ALL TO authenticated
  USING (public.get_user_tier() = 1)
  WITH CHECK (public.get_user_tier() = 1);
