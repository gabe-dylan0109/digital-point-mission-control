-- ============================================================================
-- DP-SPRINT-001 WAVE 2 — IDENTITY RESOLUTION & PROVISIONING
-- DP-FIND-84 · DP-FIND-85 · DP-FIND-87
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- ⚠ TWO DEVIATIONS FROM THE DIRECTIVE. BOTH ARE STATED, NOT SILENT.
--
-- ── (1) THERE IS NO `display_name` COLUMN, AND ADDING ONE WOULD BE WRONG ────
-- Verified against the live schema. public.profiles has:
--     id, full_name, tier, department, created_at,
--     avatar_url, emergency_contact, clearance, vault_access
-- `full_name` is the display-name column, and it is ALREADY `text NOT NULL` —
-- the schema lock the directive asks for is already in force.
--
-- Adding a second `display_name` column would split one identity across two
-- columns, require rewriting every consumer (app/page.tsx, dm.actions,
-- access.actions, fetchAssignableProfiles, ProfileModal, the topology mapper),
-- and leave two sources of truth that will drift. This migration therefore
-- hardens `full_name` instead. Everywhere the directive says "display_name",
-- read "full_name" — same concept, existing column.
--
-- ── (2) AN RPC CANNOT CREATE AN AUTH USER ──────────────────────────────────
-- The directive asks for provision_operator(...) to "wrap the creation of the
-- auth user and the profiles row in a single atomic transaction".
--
-- That is not achievable in PostgreSQL, and attempting it produces broken
-- accounts. auth.users is owned by GoTrue, not by us: a usable account also
-- requires a bcrypt-hashed password (or an invite token), a matching row in
-- auth.identities, and confirmation-token bookkeeping. A plain
-- `INSERT INTO auth.users` from SQL creates a row that can never authenticate
-- — a silent, hard-to-diagnose failure that looks like success. Supabase
-- explicitly does not support writing to auth.users directly.
--
-- The auth user must therefore be created through the Admin API
-- (auth.admin.inviteUserByEmail), which is what admin.actions.ts already does.
-- What this RPC DOES do is make the PROFILE half atomic, validated and
-- tier-gated in one server-side call, replacing the unguarded client-supplied
-- upsert. The residual non-atomicity — invite succeeds, profile insert fails —
-- is handled in the action by deleting the orphaned auth user, and is called
-- out in the report.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. DP-FIND-85 — SANITISE EMAIL-DERIVED NAMES
-- ════════════════════════════════════════════════════════════════════════════
--
-- ROOT CAUSE: admin.actions.ts set `full_name = email.split('@')[0]`, so an
-- invited operator landed in the roster as 'gabrieldylan0109+rodney'. That is
-- the raw identifier the UI has been rendering — the leak was written INTO the
-- database at provisioning time, not merely displayed.
--
-- Stopgap backfill, exactly as specified: strip the domain, strip any
-- +alias, replace separators with spaces, and title-case the result.
-- 'gabrieldylan0109+rodney' -> 'Rodney'  |  'jane.doe' -> 'Jane Doe'
--
-- Deliberately conservative — it only rewrites values that still LOOK like an
-- identifier. A human name already entered by an executive is never touched.
UPDATE public.profiles
   SET full_name = initcap(
         btrim(
           regexp_replace(
             -- Prefer the +alias when present ('...+rodney' -> 'rodney'),
             -- otherwise the local-part before '@'.
             CASE
               WHEN split_part(full_name, '@', 1) LIKE '%+%'
                 THEN split_part(split_part(full_name, '@', 1), '+', 2)
               ELSE split_part(full_name, '@', 1)
             END,
             '[._-]+', ' ', 'g'
           )
         )
       )
 WHERE full_name IS NOT NULL
   AND (
     full_name LIKE '%@%'      -- a full email address
     OR full_name LIKE '%+%'   -- a plus-aliased local part
     OR full_name ~ '^[a-z0-9._-]+[0-9]+$'  -- lowercase identifier with digits
   );

-- Empty strings are technically NOT NULL but are the same failure in practice:
-- `full_name || user.email` treats '' as falsy and falls through to the email.
UPDATE public.profiles
   SET full_name = 'Unnamed Operator'
 WHERE btrim(coalesce(full_name, '')) = '';

-- ── Guard against regression ───────────────────────────────────────────────
-- full_name is already NOT NULL; this adds the constraint that actually
-- matters — it can never again hold an email address. The write path that
-- caused this is fixed in admin.actions.ts, but a CHECK is what makes the
-- fix permanent rather than a convention someone re-breaks later.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE full_name LIKE '%@%') THEN
    RAISE NOTICE 'profiles.full_name still contains an email — CHECK not added. Inspect those rows.';
  ELSIF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'profiles_full_name_not_email'
       AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_full_name_not_email
      CHECK (full_name NOT LIKE '%@%' AND btrim(full_name) <> '');
    RAISE NOTICE 'profiles_full_name_not_email added.';
  END IF;
END $$;


-- ════════════════════════════════════════════════════════════════════════════
-- 2. DP-FIND-87 — TIER-GATED ATOMIC PROFILE PROVISIONING
-- ════════════════════════════════════════════════════════════════════════════
--
-- Replaces the unguarded `admin.from('profiles').upsert({...})` in
-- admin.actions.ts. That upsert ran on a SERVICE-ROLE client, so it bypassed
-- RLS entirely and trusted whatever tier/department the caller supplied —
-- with only an application-layer check standing between it and a privilege
-- escalation. This moves the authorisation into the database.
CREATE OR REPLACE FUNCTION public.provision_operator(
  p_user_id      uuid,
  p_display_name text,
  p_department   text,
  p_tier         integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller       uuid := auth.uid();
  caller_tier  integer;
  clean_name   text := btrim(coalesce(p_display_name, ''));
BEGIN
  -- SECURITY DEFINER means RLS does NOT protect this body. Every guard is
  -- load-bearing.
  IF caller IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORISED: no authenticated user';
  END IF;

  -- Tier read from the caller's OWN row, never accepted as an argument.
  SELECT tier INTO caller_tier FROM public.profiles WHERE id = caller;

  -- Fails CLOSED: an unknown caller (no profile row) has caller_tier NULL,
  -- and `NULL <> 1` is NULL — not true — so the IF below rejects it.
  IF caller_tier IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'UNAUTHORISED: only Tier 1 may provision operators';
  END IF;

  -- ── Validation ──────────────────────────────────────────────────────────
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID: user id is required';
  END IF;

  IF clean_name = '' THEN
    RAISE EXCEPTION 'INVALID: display name is required';
  END IF;

  -- The whole point of DP-FIND-85: refuse to persist an identifier as a name.
  IF clean_name LIKE '%@%' THEN
    RAISE EXCEPTION 'INVALID: display name must not be an email address';
  END IF;

  IF p_tier NOT IN (1, 2, 3) THEN
    RAISE EXCEPTION 'INVALID: tier must be 1, 2 or 3';
  END IF;

  -- ── Atomic upsert ───────────────────────────────────────────────────────
  -- upsert, not insert: a database trigger may already have created a default
  -- profiles row on auth signup. vault_access is set explicitly rather than
  -- left to the column default so a newly provisioned Tier 1 is usable
  -- immediately and a Tier 2/3 is denied by construction.
  INSERT INTO public.profiles (id, full_name, department, tier, vault_access)
  VALUES (
    p_user_id,
    clean_name,
    nullif(btrim(coalesce(p_department, '')), ''),
    p_tier,
    CASE WHEN p_tier = 1 THEN 'GRANTED' ELSE 'DENIED' END
  )
  ON CONFLICT (id) DO UPDATE
    SET full_name    = EXCLUDED.full_name,
        department   = EXCLUDED.department,
        tier         = EXCLUDED.tier,
        vault_access = EXCLUDED.vault_access;
END;
$$;

REVOKE ALL ON FUNCTION public.provision_operator(uuid, text, text, integer) FROM public;
REVOKE ALL ON FUNCTION public.provision_operator(uuid, text, text, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.provision_operator(uuid, text, text, integer) TO authenticated;

COMMENT ON FUNCTION public.provision_operator(uuid, text, text, integer) IS
  'Atomically writes an operator profile. SECURITY DEFINER; asserts caller tier = 1. Does NOT create the auth user — that must go through the GoTrue Admin API.';


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE bad_n integer; total_n integer;
BEGIN
  SELECT count(*) FILTER (WHERE full_name LIKE '%@%' OR full_name LIKE '%+%'),
         count(*)
    INTO bad_n, total_n
    FROM public.profiles;
  RAISE NOTICE 'profiles: % row(s), % still identifier-shaped.', total_n, bad_n;
  RAISE NOTICE 'provision_operator installed (SECURITY DEFINER, Tier 1 enforced).';
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY afterwards:
--   SELECT id, full_name, tier, vault_access FROM public.profiles ORDER BY tier;
--   SELECT proname, prosecdef FROM pg_proc WHERE proname = 'provision_operator';
--
-- NEGATIVE TEST (should RAISE) — as a Tier 2/3 user:
--   SELECT public.provision_operator(gen_random_uuid(), 'Test', 'Software', 3);
--   -- expect: UNAUTHORISED: only Tier 1 may provision operators
-- ============================================================================
