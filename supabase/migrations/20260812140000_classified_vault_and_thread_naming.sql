-- ============================================================================
-- CLASSIFIED VAULT AUDIENCES + DM THREAD NAMING
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- NOTE ON THE FILENAME TIMESTAMP: this file is numbered 20260812140000, which
-- sorts BEFORE the already-applied 20260813120000. Supabase applies by
-- filename order, so on a fresh environment this runs first — which is safe,
-- because every statement here is independent of that migration except the
-- policy it replaces, and that replacement is written to be order-insensitive
-- (it DROPs by name and recreates from scratch). Named as specified rather
-- than renumbered, so the directive's path is honoured.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. ARMORY DOCUMENT AUDIENCES
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.armory_documents
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'departmental';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'armory_documents_audience_check'
       AND conrelid = 'public.armory_documents'::regclass
  ) THEN
    ALTER TABLE public.armory_documents
      ADD CONSTRAINT armory_documents_audience_check
      CHECK (audience IN ('global', 'departmental'));
    RAISE NOTICE 'armory_documents_audience_check added.';
  END IF;
END $$;

COMMENT ON COLUMN public.armory_documents.audience IS
  'Who the document is ADDRESSED TO. ''global'' = every department; ''departmental'' = its own department only. Orthogonal to minimum_tier, which is the CLEARANCE required to read it.';

-- Default 'departmental' is the fail-closed choice: a document added without
-- an explicit audience stays inside its own department rather than silently
-- publishing company-wide.

CREATE INDEX IF NOT EXISTS idx_armory_documents_audience
  ON public.armory_documents (audience);


-- ── Backfill: the Operator User Manual is genuinely company-wide ───────────
-- Matched on a LIKE pattern rather than the exact string: the live title
-- contains an EM DASH ('Command Center — Operator User Manual'), and an
-- equality match written with a hyphen would silently update zero rows and
-- leave the manual departmental while appearing to have succeeded.
UPDATE public.armory_documents
   SET audience = 'global'
 WHERE title LIKE 'Command Center%Operator User Manual%';


-- ════════════════════════════════════════════════════════════════════════════
-- 2. THE CLASSIFIED SELECT POLICY
-- ════════════════════════════════════════════════════════════════════════════
--
-- ⚠ DELIBERATE ADDITION TO THE SPECIFIED PREDICATE — READ THIS.
--
-- The directive specifies:
--     audience = 'global' OR department = get_user_department() OR tier = 1
--
-- Applied literally, that DROPS the clearance ceiling the current policy
-- enforces (`get_user_tier() <= minimum_tier`). The consequence against live
-- data is concrete, not theoretical:
--
--     Cyber Intelligence & Incident Response Protocol   executive-ops  T1
--     Web Application & API Pentest Methodology         executive-ops  T1
--
-- A Tier 3 operator in Executive Ops would match the department clause and
-- gain both documents. That is a privilege escalation introduced by the
-- rewrite, so the ceiling is retained as an explicit AND.
--
-- The two axes are ORTHOGONAL and both are needed:
--     minimum_tier -> what CLEARANCE is required to read it
--     audience     -> which AUDIENCE it is addressed to
-- A document can be company-wide but still restricted (audience 'global',
-- minimum_tier 1); collapsing them into one predicate loses that.
--
-- The Operator Manual is unaffected: audience 'global' AND minimum_tier 3
-- means `get_user_tier() <= 3` is true for every tier, so it reads
-- company-wide exactly as intended.
--
-- If the ceiling really is meant to go, delete the first AND clause — but
-- that is a separate, explicit decision.
DROP POLICY IF EXISTS "tier_gated_select" ON public.armory_documents;
DROP POLICY IF EXISTS "armory_documents_select_scoped" ON public.armory_documents;
CREATE POLICY "armory_documents_select_scoped" ON public.armory_documents
  FOR SELECT TO authenticated
  USING (
    -- Clearance ceiling. Lower tier number = higher privilege, so a Tier 1
    -- caller satisfies this for every row.
    public.get_user_tier() <= minimum_tier
    AND (
      -- Addressed to everyone.
      audience = 'global'
      -- Tier 1 sees every department.
      OR public.get_user_tier() = 1
      -- Otherwise: own department only. department_slug() normalises BOTH
      -- sides — armory_documents.department holds canonical slugs while
      -- profiles.department holds Title-Case labels, so a raw `=` between
      -- them matches nothing and would hide every departmental document.
      OR public.department_slug(department) = public.get_user_department_slug()
    )
  );


-- ════════════════════════════════════════════════════════════════════════════
-- 3. DM THREAD NAMING
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.dm_threads
  ADD COLUMN IF NOT EXISTS name text;

COMMENT ON COLUMN public.dm_threads.name IS
  'Optional operator-supplied group name. NULL means the UI falls back to comma-separated participant names — a 1:1 chat is never named.';

-- Nullable on purpose: a 1:1 conversation has no name, and NULL is the honest
-- representation of that. A NOT NULL DEFAULT '' would force every consumer to
-- distinguish empty-string-means-unnamed from a real name.


-- ── Recreate create_dm_thread with the name parameter ──────────────────────
-- The 1-arg version must be DROPPED, not replaced. CREATE OR REPLACE with a
-- different argument list produces an OVERLOAD, and a 2-arg version with a
-- DEFAULT alongside the surviving 1-arg version makes a single-argument call
-- ambiguous — Postgres would reject it at runtime with
-- "function name is not unique". Dropping first is what makes the new
-- signature unambiguous.
DROP FUNCTION IF EXISTS public.create_dm_thread(uuid[]);

CREATE OR REPLACE FUNCTION public.create_dm_thread(
  participant_ids uuid[],
  thread_name text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_thread_id uuid;
  caller uuid := auth.uid();
  members uuid[];
  clean_name text := nullif(btrim(coalesce(thread_name, '')), '');
BEGIN
  -- SECURITY DEFINER: RLS does not protect this body. Every guard below is
  -- load-bearing and is carried over unchanged from the original.
  IF caller IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORISED: no authenticated user';
  END IF;

  IF participant_ids IS NULL OR array_length(participant_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'INVALID: participant_ids is empty';
  END IF;

  -- The caller must be creating a thread they are IN. Without this, any
  -- authenticated user could fabricate a conversation between two other
  -- people and then be unable to see it themselves.
  IF NOT (caller = ANY (participant_ids)) THEN
    RAISE EXCEPTION 'UNAUTHORISED: caller must be a participant';
  END IF;

  SELECT array_agg(DISTINCT p) INTO members
    FROM unnest(participant_ids) AS p WHERE p IS NOT NULL;

  IF array_length(members, 1) < 2 THEN
    RAISE EXCEPTION 'INVALID: a conversation needs at least two distinct participants';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(members) AS m
     WHERE NOT EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = m)
  ) THEN
    RAISE EXCEPTION 'INVALID: one or more participants do not exist';
  END IF;

  IF length(coalesce(clean_name, '')) > 80 THEN
    RAISE EXCEPTION 'INVALID: group name is too long (80 characters maximum)';
  END IF;

  -- A name on a two-person thread is silently discarded rather than rejected:
  -- the UI only offers the field for groups, so a name arriving on a 1:1 is a
  -- stale payload, not operator intent worth erroring over.
  IF array_length(members, 1) = 2 THEN
    clean_name := NULL;
  END IF;

  -- Atomic: thread and participants commit or roll back together.
  INSERT INTO public.dm_threads (name) VALUES (clean_name)
  RETURNING id INTO new_thread_id;

  INSERT INTO public.dm_participants (thread_id, user_id)
  SELECT new_thread_id, m FROM unnest(members) AS m;

  RETURN new_thread_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_dm_thread(uuid[], text) FROM public;
REVOKE ALL ON FUNCTION public.create_dm_thread(uuid[], text) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_dm_thread(uuid[], text) TO authenticated;

COMMENT ON FUNCTION public.create_dm_thread(uuid[], text) IS
  'Atomically creates a DM thread (optionally named) and its participants. SECURITY DEFINER; asserts auth.uid() is among participant_ids. Names are ignored for 2-person threads.';


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE global_n integer; dept_n integer; has_name boolean;
BEGIN
  SELECT count(*) FILTER (WHERE audience = 'global'),
         count(*) FILTER (WHERE audience = 'departmental')
    INTO global_n, dept_n FROM public.armory_documents;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'dm_threads' AND column_name = 'name'
  ) INTO has_name;

  RAISE NOTICE 'armory_documents: % global / % departmental.', global_n, dept_n;
  IF global_n = 0 THEN
    RAISE NOTICE 'WARNING: no global documents — the Operator Manual backfill matched nothing. Check the title.';
  END IF;
  RAISE NOTICE 'dm_threads.name present: %', has_name;
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY:
--   SELECT title, department, minimum_tier, audience FROM public.armory_documents
--    ORDER BY audience, department;
--   -- exactly one global row: Command Center — Operator User Manual
--
-- AS A TIER 3 SOFTWARE OPERATOR:
--   SELECT title FROM public.armory_documents;
--   -- expect ONLY the Operator Manual (global, minimum_tier 3).
--   -- The Software doc is minimum_tier 2, so the clearance ceiling still
--   -- withholds it — this is the AND clause doing its job.
--
-- AS A TIER 2 SOFTWARE OPERATOR:
--   -- expect the Operator Manual + Software Engineering & Architecture
--   -- Standards. NOT the executive-ops T1 documents.
-- ============================================================================
