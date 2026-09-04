-- The Armory / Knowledge Vault: live SOP document storage, replacing the
-- mock SOP_DOCUMENTS array in lib/data.ts. Column shapes are this task's own
-- exact "strict schema" spec — no category or author/created_by column,
-- unlike the mock data's shape, since neither was in that spec.

-- ── Tier lookup — SECURITY DEFINER to avoid RLS self-recursion ──────────
-- A policy on armory_documents that reads the caller's own profiles.tier
-- would, if not for SECURITY DEFINER, itself be subject to profiles' RLS —
-- risking a deadlock where the tier can't be verified without a read that
-- itself needs the tier to already be verified. Mirrors the exact pattern
-- already established by is_finance_authorized() in
-- 20260801140000_financial_ledger.sql.
CREATE OR REPLACE FUNCTION public.get_user_tier()
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT tier FROM public.profiles WHERE id = auth.uid();
$$;

CREATE TABLE IF NOT EXISTS public.armory_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  department text NOT NULL,
  content text NOT NULL,
  minimum_tier integer NOT NULL CHECK (minimum_tier IN (1, 2, 3)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Keeps updated_at meaningful on any future edit path — otherwise it would
-- just be a second, static created_at, since nothing else here assigns it.
CREATE OR REPLACE FUNCTION public.set_armory_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER armory_documents_set_updated_at
  BEFORE UPDATE ON public.armory_documents
  FOR EACH ROW EXECUTE FUNCTION public.set_armory_updated_at();

ALTER TABLE public.armory_documents ENABLE ROW LEVEL SECURITY;

-- Ceiling model, matching lib/data.ts's selectVisibleSOPDocuments() exactly:
-- Tier 1 is the most privileged (numerically smallest) and sees every
-- document; Tier 2 sees minimum_tier 2 and 3; Tier 3 sees only minimum_tier
-- 3. get_user_tier() <= minimum_tier expresses this directly — verified
-- against the existing mock selector's logic, not just this task's own
-- wording, before implementing it.
CREATE POLICY "tier_gated_select" ON public.armory_documents
  FOR SELECT
  USING (public.get_user_tier() <= minimum_tier);

-- No INSERT/UPDATE/DELETE policy is created. RLS enabled with no matching
-- policy defaults to deny for every role except service_role (which bypasses
-- RLS entirely) — correct here, since this task builds no create/edit path
-- (no such Server Action or UI exists yet). Writes stay fully closed until
-- that feature is actually built, rather than left open "just in case."
