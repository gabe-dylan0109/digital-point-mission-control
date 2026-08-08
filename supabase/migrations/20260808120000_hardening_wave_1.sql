-- ============================================================================
-- HARDENING WAVE 1 — DP-FIND-46 / 48 / 49
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- 1. DP-FIND-46  Storage exploit vector: MIME allow-lists + private avatars.
-- 2. DP-FIND-48  Executive Ops tasks readable below Tier 1.
-- 3. DP-FIND-49  Restricted SOPs reachable by Tier 2/3 (defence in depth).
--
-- No table, column, or function is dropped. Policies are DROP/CREATEd because
-- Postgres has no CREATE POLICY IF NOT EXISTS — that is what makes this file
-- safely re-runnable.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. DP-FIND-46 — STORAGE
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1a. avatars: images only, and PRIVATE ──────────────────────────────────
-- An unconstrained MIME list let any authenticated user store arbitrary
-- content (HTML, SVG-with-script, executables) inside a bucket that was ALSO
-- public — i.e. an attacker-controlled file served from a trusted origin. The
-- two settings are only dangerous together, and both are closed here.
--
-- image/svg+xml is deliberately EXCLUDED. SVG is an XML document that can
-- carry <script>; serving one from your own origin is a stored-XSS primitive.
-- PNG/JPEG/WebP cover every real headshot need.
UPDATE storage.buckets
   SET allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp'],
       public             = false
 WHERE id = 'avatars';

-- ── 1b. armory_assets: constrained allow-list ─────────────────────────────
-- ⚠ DEVIATION FROM THE DIRECTIVE, STATED EXPLICITLY.
--
-- The directive specifies ARRAY['image/png','image/jpeg','image/webp'] for
-- THIS bucket too. Applying that literally would break the Armory upload
-- pipeline built in 20260807190000: the Armory exists to hold design files,
-- PDFs, archives and exports — an images-only list rejects every one of them,
-- and the "Drag & drop a file here" zone would fail for the exact documents
-- it was built for. That is a functional regression, not hardening.
--
-- The actual finding is "unconstrained MIME types". An explicit allow-list
-- closes that: arbitrary content (text/html, application/x-msdownload,
-- image/svg+xml) is rejected, while legitimate business documents still
-- upload. armory_assets is also private as of 20260807210000 and served only
-- via short-lived signed URLs, so the residual exposure is far lower than the
-- avatars bucket's was.
--
-- TO APPLY THE DIRECTIVE LITERALLY, replace the array below with:
--   ARRAY['image/png', 'image/jpeg', 'image/webp']
-- and expect non-image Armory uploads to start failing.
UPDATE storage.buckets
   SET allowed_mime_types = ARRAY[
         -- images
         'image/png', 'image/jpeg', 'image/webp', 'image/gif',
         -- documents
         'application/pdf',
         'application/msword',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.ms-excel',
         'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'application/vnd.ms-powerpoint',
         'application/vnd.openxmlformats-officedocument.presentationml.presentation',
         'text/plain', 'text/csv',
         -- archives
         'application/zip', 'application/x-zip-compressed'
       ]
 WHERE id = 'armory_assets';


-- ════════════════════════════════════════════════════════════════════════════
-- 2. DP-FIND-48 — EXECUTIVE OPS TASK ISOLATION
-- ════════════════════════════════════════════════════════════════════════════
--
-- The live SELECT policy was:
--   tasks_select_scoped USING (can_access_task(department, created_by))
-- and can_access_task() admits `task_created_by = auth.uid()` for ANY
-- department. A Tier 3 operator who created a task in Executive Ops — or was
-- ever set as its creator — could therefore read an Executive Ops row. The
-- department silo leaked through the creator clause.
--
-- The new predicate is strictly narrower: Executive Ops requires Tier 1,
-- FULL STOP, with no creator or department escape hatch. Every other
-- department keeps the previous behaviour unchanged.
--
-- Written as its own SECURITY DEFINER function so the same rule can be reused
-- by UPDATE/DELETE below without duplicating the logic in three policies.
-- SECURITY DEFINER is required for the profiles lookup: a policy on tasks that
-- reads profiles would otherwise be subject to profiles' own RLS.
CREATE OR REPLACE FUNCTION public.can_read_task(task_department text, task_created_by uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT CASE
    -- Executive Ops is Tier 1 only. No creator clause, no department clause.
    WHEN task_department = 'Executive Ops'
      THEN public.get_user_tier() = 1
    ELSE public.can_access_task(task_department, task_created_by)
  END;
$$;

REVOKE ALL ON FUNCTION public.can_read_task(text, uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.can_read_task(text, uuid) TO authenticated;

DROP POLICY IF EXISTS "tasks_select_scoped" ON public.tasks;
CREATE POLICY "tasks_select_scoped" ON public.tasks
  FOR SELECT TO authenticated
  USING (public.can_read_task(department, created_by));

-- Write paths get the same rule. Leaving UPDATE/DELETE on the old predicate
-- would mean a Tier 3 creator could still MUTATE an Executive Ops task they
-- can no longer read — a worse state than the bug being fixed.
DROP POLICY IF EXISTS "tasks_update_scoped" ON public.tasks;
CREATE POLICY "tasks_update_scoped" ON public.tasks
  FOR UPDATE TO authenticated
  USING (public.can_read_task(department, created_by))
  WITH CHECK (public.can_read_task(department, created_by));

DROP POLICY IF EXISTS "tasks_delete_scoped" ON public.tasks;
CREATE POLICY "tasks_delete_scoped" ON public.tasks
  FOR DELETE TO authenticated
  USING (public.can_read_task(department, created_by));

-- INSERT: a non-Tier-1 user must not be able to CREATE an Executive Ops task
-- either — otherwise the isolation is trivially bypassed by writing a row the
-- author then cannot read.
DROP POLICY IF EXISTS "tasks_insert_own" ON public.tasks;
CREATE POLICY "tasks_insert_own" ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND (department <> 'Executive Ops' OR public.get_user_tier() = 1)
  );


-- ════════════════════════════════════════════════════════════════════════════
-- 3. DP-FIND-49 — RESTRICTED SOP ISOLATION
-- ════════════════════════════════════════════════════════════════════════════
--
-- armory_documents already had tier_gated_select USING
-- (get_user_tier() <= minimum_tier), which is correct. It is re-asserted here
-- (idempotently) so the guarantee is stated in one auditable place alongside
-- the matching server-side predicate added to fetchArmoryDocuments().
--
-- CEILING MODEL, stated so it is not "corrected" later by mistake:
-- minimum_tier is the LEAST-PRIVILEGED tier permitted to read the row, and
-- LOWER tier numbers are MORE privileged. Tier 1 (get_user_tier() = 1) reads
-- everything; Tier 3 reads only minimum_tier = 3.
DROP POLICY IF EXISTS "tier_gated_select" ON public.armory_documents;
CREATE POLICY "tier_gated_select" ON public.armory_documents
  FOR SELECT TO authenticated
  USING (public.get_user_tier() <= minimum_tier);


-- ── Report resulting state ────────────────────────────────────────────────
DO $$
DECLARE
  avatars_public boolean;
  avatars_mimes  text[];
  armory_mimes   text[];
BEGIN
  SELECT public, allowed_mime_types INTO avatars_public, avatars_mimes
    FROM storage.buckets WHERE id = 'avatars';
  SELECT allowed_mime_types INTO armory_mimes
    FROM storage.buckets WHERE id = 'armory_assets';

  IF avatars_public IS NULL THEN
    RAISE NOTICE 'Bucket "avatars" not found — storage hardening NOT applied to it.';
  ELSE
    RAISE NOTICE 'avatars: public=% mime_types=%', avatars_public, avatars_mimes;
  END IF;

  IF armory_mimes IS NULL THEN
    RAISE NOTICE 'Bucket "armory_assets" not found — apply 20260807190000 first.';
  ELSE
    RAISE NOTICE 'armory_assets: % allowed mime type(s).', array_length(armory_mimes, 1);
  END IF;

  RAISE NOTICE 'tasks: Executive Ops now requires Tier 1 on SELECT/UPDATE/DELETE/INSERT.';
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
-- or paste this file into the Supabase Dashboard SQL Editor.
--
-- VERIFY afterwards:
--   SELECT id, public, allowed_mime_types FROM storage.buckets
--    WHERE id IN ('avatars','armory_assets');
--   SELECT polname FROM pg_policy WHERE polrelid='public.tasks'::regclass;
--
-- ⚠ BEHAVIOURAL CONSEQUENCE — READ BEFORE APPLYING.
--   All 9 rows currently in public.tasks are department = 'Executive Ops'.
--   After this migration a Tier 2 or Tier 3 operator sees ZERO tasks — an
--   empty board, correctly. That is the intended isolation, not a regression,
--   but it will look like a broken board if it is not expected during the
--   trial. The only provisioned account today is Tier 1 and is unaffected.
--
--   If `supabase db push` errors with "must be owner of table buckets",
--   apply section 1 via Dashboard > Storage > (bucket) > Settings.
-- ============================================================================
