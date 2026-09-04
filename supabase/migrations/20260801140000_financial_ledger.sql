-- Financial Ledger foundational schema: invoices (Accounts Receivable),
-- expenses (Accounts Payable), and project_budgets. Column shapes mirror
-- the mock data in components/FinancialLedger.tsx so a later swap to live
-- data requires no UI-side field renaming.
--
-- RLS restricts SELECT/INSERT/UPDATE/DELETE on all three tables to Tier 1
-- (Executive) and Tier 2 (Department Head) personnel only, matched against
-- public.profiles.tier (integer: 1 = Executive, 2 = Department Head,
-- 3 = Contributor — per the app's confirmed tier model) keyed to
-- auth.uid(). Assumes public.profiles already exists with an integer
-- `tier` column and a `pgcrypto`-provided gen_random_uuid() — both are
-- Supabase project defaults, but neither could be verified against the
-- actual provisioned database from this codebase alone, since no other
-- migration files exist here to confirm against.

-- ── Shared authorization check ──────────────────────────────────────────
-- SECURITY DEFINER so this function can read `profiles` regardless of the
-- calling user's own row-level permissions on that table — without it, if
-- profiles has RLS enabled without a policy permitting a user to read their
-- own row, this check would deadlock: unable to verify tier because unable
-- to read the very row that proves it.
CREATE OR REPLACE FUNCTION public.is_finance_authorized()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE profiles.id = auth.uid()
      AND profiles.tier IN (1, 2)
  );
$$;

-- ── Accounts Receivable ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  description text NOT NULL,
  client text NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Paid', 'Pending', 'Overdue')),
  due_date date,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tier_1_2_full_access" ON public.invoices
  FOR ALL
  USING (public.is_finance_authorized())
  WITH CHECK (public.is_finance_authorized());

-- ── Accounts Payable ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item text NOT NULL,
  vendor text NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Paid', 'Pending', 'Overdue')),
  expense_date date,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tier_1_2_full_access" ON public.expenses
  FOR ALL
  USING (public.is_finance_authorized())
  WITH CHECK (public.is_finance_authorized());

-- ── Project Budgets ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.project_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name text NOT NULL,
  total_budget numeric(12, 2) NOT NULL CHECK (total_budget >= 0),
  amount_spent numeric(12, 2) NOT NULL DEFAULT 0 CHECK (amount_spent >= 0),
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.project_budgets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tier_1_2_full_access" ON public.project_budgets
  FOR ALL
  USING (public.is_finance_authorized())
  WITH CHECK (public.is_finance_authorized());
