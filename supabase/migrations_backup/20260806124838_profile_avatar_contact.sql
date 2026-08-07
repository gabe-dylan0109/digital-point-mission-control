-- Avatar Unblock: adds the two columns the Profile Modal needs in order to
-- persist anything beyond full_name. Verified immediately before writing
-- this file (PostgREST OpenAPI introspection): public.profiles currently has
-- exactly five columns — id, full_name, tier, department, created_at.
-- Neither avatar_url nor emergency_contact exists yet, which is why the
-- avatar upload and the Emergency Contact field were previously left
-- unwired / labelled "(not saved)".
--
-- Additive and idempotent: IF NOT EXISTS on both, nullable, no defaults,
-- no backfill. Existing rows are untouched and remain valid. Nothing here
-- drops, renames, or rewrites data.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS emergency_contact text;


-- ── Storage RLS for the `avatars` bucket ────────────────────────────────
-- The bucket already exists and is marked public (verified via the Storage
-- API), which governs READ only. Uploads still go through RLS on
-- storage.objects, and with no INSERT policy every upload fails with
-- "new row violates row-level security policy" — so the bucket being
-- public is NOT sufficient on its own for the upload flow to work.
--
-- These policies scope each user to a folder named after their own uid
-- (avatars/<auth.uid()>/…), which is what components/ProfileModal.tsx's
-- upload path builds. A user can therefore write and overwrite their own
-- avatar and nobody else's.
--
-- DROP ... IF EXISTS first so this migration is safely re-runnable
-- (CREATE POLICY has no IF NOT EXISTS form in Postgres).

DROP POLICY IF EXISTS "avatars_insert_own_folder" ON storage.objects;
CREATE POLICY "avatars_insert_own_folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_update_own_folder" ON storage.objects;
CREATE POLICY "avatars_update_own_folder" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_delete_own_folder" ON storage.objects;
CREATE POLICY "avatars_delete_own_folder" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- No SELECT policy is created: the bucket is public, so reads are served
-- through the public object endpoint and do not need one. If the bucket is
-- ever flipped to private, add a SELECT policy here or avatars will 404.


-- ── NOT INCLUDED, deliberately ──────────────────────────────────────────
-- No UPDATE policy is added for public.profiles itself. Whether one already
-- exists (letting a user update their own row) could not be verified from
-- this environment — pg_policies is unreachable without a linked CLI or a
-- direct Postgres connection, both unavailable here. If "Save Profile"
-- returns an RLS error after this migration runs, that is the missing piece,
-- and the fix is:
--
--   CREATE POLICY "profiles_update_own" ON public.profiles
--     FOR UPDATE TO authenticated
--     USING (id = auth.uid()) WITH CHECK (id = auth.uid());
--
-- It is left commented out rather than applied blind, since silently
-- widening write access on the table that backs every RBAC decision in this
-- app is not something to do without confirming what is already there.
