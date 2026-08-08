-- ============================================================================
-- LEDGER DEPARTMENT SCOPING — DP-FIND-58
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- ⚠ READ THIS FIRST — THIS MIGRATION *WIDENS* ACCESS.
--
-- Verified against the live schema before authoring. The current policies are:
--   financials       -> can_access_financials()  =>  profiles.tier = 1 ONLY
--   project_budgets  -> get_user_tier() = 1      =>  Tier 1 ONLY
--
-- So Tier 2 and Tier 3 have NO financial access today — there is no
-- departmental *leak* to close, because there is nothing for them to leak.
-- The directive asks for "Tier 1 global visibility and Tier 2/3 departmental
-- isolation", which necessarily GRANTS Tier 2/3 a scoped view they do not
-- currently possess. That is a deliberate product decision, not a tightening,
-- and it is called out here so it is never mistaken for one.
--
-- NOTE: components/Sidebar.tsx still gates the Financial Ledger nav entry on
-- `execOnly` (Tier 1). Until that gate is relaxed, this new Tier 2/3 access is
-- reachable only by direct action call, not through the UI. Left as-is
-- deliberately: widening the nav is a separate, visible product change.
--
-- ── VOCABULARY PROBLEM AND ITS SOLUTION ────────────────────────────────────
-- profiles.department stores Title-Case LABELS ('Executive Ops'), while the
-- canonical Department union and armory_documents.department use SLUGS
-- ('executive-ops'). A naive `financials.department = profiles.department`
-- comparison would therefore match nothing and silently hide every row from
-- Tier 2/3 — a policy that looks correct and denies everything.
--
-- public.department_slug() below normalises BOTH sides, mirroring
-- toDepartmentSlug() in lib/data.ts exactly, so the comparison is
-- vocabulary-independent and cannot rot if one column is migrated later.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ── 1. Canonical department normaliser (SQL mirror of toDepartmentSlug) ─────
-- IMMUTABLE so it can be used in policies and, if ever needed, in an index.
-- Unrecognised input collapses to 'unassigned', matching the TS helper's
-- crash-proof fallback rather than returning NULL (which would make every
-- comparison below evaluate to NULL, i.e. deny — but silently).
CREATE OR REPLACE FUNCTION public.department_slug(value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE lower(btrim(coalesce(value, '')))
    WHEN 'software'            THEN 'software'
    WHEN 'design'              THEN 'design'
    WHEN 'data'                THEN 'data'
    WHEN 'comms'               THEN 'comms'
    WHEN 'comms & pr'          THEN 'comms'
    WHEN 'executive-ops'       THEN 'executive-ops'
    WHEN 'executive ops'       THEN 'executive-ops'
    WHEN 'unassigned'          THEN 'unassigned'
    -- Long-form labels seen in armory_documents before normalisation.
    WHEN 'software engineering' THEN 'software'
    WHEN 'design architecture'  THEN 'design'
    WHEN 'data analysis'        THEN 'data'
    WHEN 'executive operations' THEN 'executive-ops'
    ELSE 'unassigned'
  END;
$$;

REVOKE ALL ON FUNCTION public.department_slug(text) FROM public;
GRANT EXECUTE ON FUNCTION public.department_slug(text) TO authenticated;


-- ── 2. Caller's own department, as a slug ──────────────────────────────────
-- SECURITY DEFINER for the same reason every other helper here is: a policy
-- on financials that reads profiles would otherwise be subject to profiles'
-- own RLS. Reads ONLY the caller's row, returns a single scalar.
CREATE OR REPLACE FUNCTION public.get_user_department_slug()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT public.department_slug(department)
    FROM public.profiles
   WHERE id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.get_user_department_slug() FROM public;
GRANT EXECUTE ON FUNCTION public.get_user_department_slug() TO authenticated;


-- ── 3. Add the department column (idempotent) ──────────────────────────────
-- Nullable with NO default. A NULL department means "company-wide / not
-- attributed", and section 5 treats that as Tier 1 only — the safe reading,
-- since an unattributed ledger row is more likely executive than departmental.
ALTER TABLE public.financials
  ADD COLUMN IF NOT EXISTS department text;

ALTER TABLE public.project_budgets
  ADD COLUMN IF NOT EXISTS department text;

COMMENT ON COLUMN public.financials.department IS
  'Canonical Department slug (software|design|data|comms|executive-ops|unassigned). NULL = company-wide, Tier 1 only.';
COMMENT ON COLUMN public.project_budgets.department IS
  'Canonical Department slug. NULL = company-wide, Tier 1 only.';

-- Vocabulary guard. Added only when every existing row already conforms, so a
-- database holding legacy values is reported rather than failing the whole
-- migration. Both tables are currently EMPTY (verified), so this will apply.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'financials_department_check'
       AND conrelid = 'public.financials'::regclass
  ) AND NOT EXISTS (
    SELECT 1 FROM public.financials
     WHERE department IS NOT NULL
       AND department NOT IN ('software','design','data','comms','executive-ops','unassigned')
  ) THEN
    ALTER TABLE public.financials
      ADD CONSTRAINT financials_department_check
      CHECK (department IS NULL OR department IN
        ('software','design','data','comms','executive-ops','unassigned'));
    RAISE NOTICE 'financials_department_check added.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'project_budgets_department_check'
       AND conrelid = 'public.project_budgets'::regclass
  ) AND NOT EXISTS (
    SELECT 1 FROM public.project_budgets
     WHERE department IS NOT NULL
       AND department NOT IN ('software','design','data','comms','executive-ops','unassigned')
  ) THEN
    ALTER TABLE public.project_budgets
      ADD CONSTRAINT project_budgets_department_check
      CHECK (department IS NULL OR department IN
        ('software','design','data','comms','executive-ops','unassigned'));
    RAISE NOTICE 'project_budgets_department_check added.';
  END IF;
END $$;


-- ── 4. Shared visibility predicate ─────────────────────────────────────────
-- One definition, reused by both tables, so the two ledgers can never drift
-- apart in what they consider visible.
--
--   Tier 1                 -> every row, including NULL-department rows.
--   Tier 2 / 3             -> ONLY rows whose department slug equals their own.
--   NULL department        -> Tier 1 only (company-wide is executive by default).
--   Unknown/absent profile -> denied (get_user_tier() returns NULL, and
--                             `NULL = 1` is NULL, not true — fails closed).
CREATE OR REPLACE FUNCTION public.can_view_ledger_row(row_department text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT CASE
    WHEN public.get_user_tier() = 1 THEN true
    WHEN row_department IS NULL     THEN false
    ELSE public.department_slug(row_department) = public.get_user_department_slug()
  END;
$$;

REVOKE ALL ON FUNCTION public.can_view_ledger_row(text) FROM public;
GRANT EXECUTE ON FUNCTION public.can_view_ledger_row(text) TO authenticated;


-- ── 5. Policies ────────────────────────────────────────────────────────────
-- SELECT is scoped by department. WRITES remain Tier 1 ONLY — the directive
-- asks for departmental *visibility*, and granting Tier 2/3 the ability to
-- insert or amend financial records is a materially larger decision that was
-- not requested. Read and write are therefore split into separate policies
-- rather than one FOR ALL policy.

DROP POLICY IF EXISTS "financials_tier1_finance_access" ON public.financials;
DROP POLICY IF EXISTS "financials_select_scoped" ON public.financials;
CREATE POLICY "financials_select_scoped" ON public.financials
  FOR SELECT TO authenticated
  USING (public.can_view_ledger_row(department));

DROP POLICY IF EXISTS "financials_write_tier1" ON public.financials;
CREATE POLICY "financials_write_tier1" ON public.financials
  FOR ALL TO authenticated
  USING (public.can_access_financials())
  WITH CHECK (public.can_access_financials());

DROP POLICY IF EXISTS "project_budgets_tier1_access" ON public.project_budgets;
DROP POLICY IF EXISTS "project_budgets_select_scoped" ON public.project_budgets;
CREATE POLICY "project_budgets_select_scoped" ON public.project_budgets
  FOR SELECT TO authenticated
  USING (public.can_view_ledger_row(department));

DROP POLICY IF EXISTS "project_budgets_write_tier1" ON public.project_budgets;
CREATE POLICY "project_budgets_write_tier1" ON public.project_budgets
  FOR ALL TO authenticated
  USING (public.get_user_tier() = 1)
  WITH CHECK (public.get_user_tier() = 1);


-- ── 6. Report ──────────────────────────────────────────────────────────────
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM pg_policy
   WHERE polrelid IN ('public.financials'::regclass, 'public.project_budgets'::regclass);
  RAISE NOTICE 'financials + project_budgets now carry % policies (expect 4).', n;
  RAISE NOTICE 'SELECT is department-scoped; INSERT/UPDATE/DELETE remain Tier 1 only.';
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY afterwards:
--   SELECT polname, polcmd FROM pg_policy
--    WHERE polrelid = 'public.financials'::regclass;
--   SELECT public.department_slug('Executive Ops');   -- 'executive-ops'
--   SELECT public.department_slug('Comms & PR');      -- 'comms'
--
-- NOTE: multiple PERMISSIVE policies are OR-ed. financials_write_tier1 is
-- FOR ALL, so it also grants Tier 1 SELECT — harmless, since
-- can_view_ledger_row() already returns true for Tier 1. The split exists so
-- the *write* rule stays legible on its own rather than being implied.
-- ============================================================================
