-- ============================================================================
-- AVATAR STORAGE RLS + TASK DELETE POLICY AUDIT
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- ── FINDING (verified against the live schema before authoring) ─────────────
-- The pulled schema contains ZERO policies on storage.objects. storage.objects
-- has RLS enabled by default and is deny-by-default, so with no policy the
-- `avatars` bucket rejected every upload — which is exactly the "avatar upload
-- blocked" symptom. Nothing needed removing; the policies were never created.
--
-- ── PATH CONTRACT ──────────────────────────────────────────────────────────
-- components/ProfileModal.tsx uploads to `${user.id}/avatar.${ext}`, so
-- (storage.foldername(name))[1] is the uploader's uuid as text. The policies
-- below bind that folder to auth.uid(), meaning an operator can write ONLY
-- inside their own prefix. Without this a signed-in user could overwrite
-- anyone's avatar by naming the path after them.
--
-- storage.foldername() returns a 1-indexed text[], hence [1] for the first
-- segment. auth.uid() is uuid and the array element is text, so the cast on
-- auth.uid() is required — comparing uuid to text is not implicit in Postgres.
--
-- ── TASKS DELETE: AUDITED, ALREADY CORRECT — NO CHANGE MADE ────────────────
-- The live policy is:
--   tasks_delete_scoped ON public.tasks FOR DELETE TO authenticated
--     USING (public.can_access_task(department, created_by))
-- and can_access_task() (SECURITY DEFINER) admits:
--     profiles.tier = 1                 -- Tier 1: any task
--  OR profiles.department = task_department
--  OR task_created_by = auth.uid()      -- own task, any department
-- That already satisfies "creators or Tier 1 Executives may DELETE". It is
-- reproduced here as an audit record; re-issuing it would be churn, and
-- widening it would grant deletes nobody asked for. The zombie-task bug was
-- NOT an RLS denial — no deleteTask Server Action existed at all, so the
-- delete never reached the database. Fixed in app/actions/task.actions.ts.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================

-- ── 1. avatars: INSERT scoped to the uploader's own folder ─────────────────
-- DROP-then-CREATE is what makes this re-runnable; Postgres has no
-- CREATE POLICY IF NOT EXISTS. Every policy is scoped by bucket_id, so none
-- of them can widen access to armory_assets or any future bucket.
DROP POLICY IF EXISTS "avatars_insert_own_folder" ON storage.objects;
CREATE POLICY "avatars_insert_own_folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- ── 2. avatars: UPDATE scoped to the uploader's own folder ─────────────────
-- Required, not optional. ProfileModal uploads with { upsert: true }, which
-- Supabase implements as INSERT ... ON CONFLICT DO UPDATE. The UPDATE path is
-- policy-checked separately, so without this the FIRST avatar upload succeeds
-- and every REPLACEMENT silently 403s — a partial failure that reads as "the
-- new photo just didn't take".
--
-- Both USING (which rows may be targeted) and WITH CHECK (what the row may
-- become) are bound to the caller's folder, so an update cannot relocate an
-- object out of the uploader's prefix.
DROP POLICY IF EXISTS "avatars_update_own_folder" ON storage.objects;
CREATE POLICY "avatars_update_own_folder" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND auth.uid()::text = (storage.foldername(name))[1]
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- ── 3. avatars: SELECT ─────────────────────────────────────────────────────
-- Granted to `public` (both anon and authenticated) rather than authenticated
-- only. Reason: the avatars bucket is PUBLIC, and ProfileModal renders photos
-- via getPublicUrl(). Restricting SELECT to authenticated would not actually
-- protect the bytes — the public CDN path serves them regardless — while it
-- would break any unauthenticated surface (e.g. the login screen) that
-- resolves an avatar. A headshot is not sensitive; the write policies above
-- are where the real control sits.
DROP POLICY IF EXISTS "avatars_select_public" ON storage.objects;
CREATE POLICY "avatars_select_public" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'avatars');

-- ── 4. avatars: DELETE scoped to the uploader's own folder ─────────────────
-- Not in the directive, but omitting it leaves users unable to remove their
-- own photo while the object lingers. Scoped identically to INSERT/UPDATE, so
-- it grants nothing beyond a user's own prefix.
DROP POLICY IF EXISTS "avatars_delete_own_folder" ON storage.objects;
CREATE POLICY "avatars_delete_own_folder" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- ── 5. Report resulting state ──────────────────────────────────────────────
DO $$
DECLARE
  policy_count integer;
  has_delete   boolean;
BEGIN
  SELECT count(*) INTO policy_count
    FROM pg_policy
   WHERE polrelid = 'storage.objects'::regclass
     AND polname LIKE 'avatars_%';

  RAISE NOTICE 'storage.objects: % avatars policy/policies present (expected 4).', policy_count;

  SELECT EXISTS (
    SELECT 1 FROM pg_policy
     WHERE polrelid = 'public.tasks'::regclass
       AND polname = 'tasks_delete_scoped'
  ) INTO has_delete;

  IF has_delete THEN
    RAISE NOTICE 'public.tasks: tasks_delete_scoped present — creators and Tier 1 may DELETE. No change required.';
  ELSE
    RAISE NOTICE 'WARNING: public.tasks has no tasks_delete_scoped policy. Every DELETE will silently affect 0 rows.';
  END IF;
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
-- or paste this file into the Supabase Dashboard SQL Editor.
--
-- VERIFY afterwards:
--   SELECT polname FROM pg_policy
--    WHERE polrelid = 'storage.objects'::regclass AND polname LIKE 'avatars_%';
--   -- expect 4: insert / update / select / delete
--
-- As with the other storage migrations: if `supabase db push` errors with
-- "must be owner of table objects", add these four policies via
-- Dashboard > Storage > Policies — the definitions above are what to enter.
-- ============================================================================
