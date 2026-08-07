-- ============================================================================
-- PROVISION SUPABASE STORAGE BUCKET: armory_assets
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- Backs the Armory drag-and-drop file upload pipeline. Binary objects live in
-- storage; public.armory_assets keeps ONLY the resulting public URL, in its
-- existing `url` column. NO change is made to public.armory_assets — no
-- column added, renamed, or dropped by this file.
--
-- ── SECURITY MODEL ──────────────────────────────────────────────────────────
--   INSERT  authenticated  — any signed-in operator may upload an asset.
--   SELECT  authenticated  — any signed-in operator may read/list objects.
--   UPDATE  authenticated  — required for upload({ upsert: true }), which
--                            performs an UPDATE when the path already exists.
--                            Without it an upsert silently 403s on re-upload.
--   DELETE  Tier 1 only    — via public.get_user_tier() = 1.
--
-- The bucket is created with public = true, so getPublicUrl() returns a URL
-- that resolves without a signed token. UNDERSTAND THE TRADE-OFF: object
-- CONTENTS are then readable by anyone holding the URL, even unauthenticated.
-- The SELECT policy below governs the Storage API (listing/downloading via
-- the client), NOT the public CDN path. This matches the directive's
-- getPublicUrl() requirement and the existing `avatars` bucket convention.
-- If Armory files must never be world-readable, set public = false here and
-- switch the action to createSignedUrl() — that is a deliberate product
-- decision, flagged rather than silently chosen.

-- ── 1. Bucket ───────────────────────────────────────────────────────────────
-- ON CONFLICT makes this re-runnable. The DO UPDATE keeps a re-run
-- authoritative over the limits below rather than leaving a divergent bucket
-- silently in place.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'armory_assets',
  'armory_assets',
  true,
  26214400,  -- 25 MiB ceiling, enforced by Storage itself. The Server Action
             -- checks the same limit first so the user gets a readable error
             -- instead of an opaque 413 after a long upload.
  NULL       -- MIME allow-list intentionally open: the Armory holds design
             -- files, PDFs, archives and credentials exports. Narrowing this
             -- to a guessed list would reject legitimate assets on day one.
)
ON CONFLICT (id) DO UPDATE
  SET public            = EXCLUDED.public,
      file_size_limit   = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ── 2. Policies on storage.objects ──────────────────────────────────────────
-- storage.objects already has RLS enabled by Supabase; this file does not
-- toggle it. Every policy is scoped by `bucket_id = 'armory_assets'` so none
-- of them can widen access to the avatars bucket or any future bucket.
--
-- DROP-then-CREATE (rather than CREATE IF NOT EXISTS, which Postgres does not
-- support for policies) is what makes this block idempotent.

DROP POLICY IF EXISTS "armory_assets_insert_authenticated" ON storage.objects;
CREATE POLICY "armory_assets_insert_authenticated" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'armory_assets');

DROP POLICY IF EXISTS "armory_assets_select_authenticated" ON storage.objects;
CREATE POLICY "armory_assets_select_authenticated" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'armory_assets');

-- Required by upload({ upsert: true }). Supabase implements an upsert as
-- INSERT ... ON CONFLICT DO UPDATE, so the UPDATE path is policy-checked
-- separately; omitting this makes first uploads succeed and re-uploads fail.
DROP POLICY IF EXISTS "armory_assets_update_authenticated" ON storage.objects;
CREATE POLICY "armory_assets_update_authenticated" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'armory_assets')
  WITH CHECK (bucket_id = 'armory_assets');

-- Tier 1 only. get_user_tier() is SECURITY DEFINER (defined in an earlier
-- migration) so it can read the caller's profiles row without being subject
-- to that table's own RLS — the established pattern throughout this schema.
DROP POLICY IF EXISTS "armory_assets_delete_tier1" ON storage.objects;
CREATE POLICY "armory_assets_delete_tier1" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'armory_assets'
    AND public.get_user_tier() = 1
  );

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
-- or paste this file into the Supabase Dashboard SQL Editor.
--
-- VERIFY afterwards:
--   SELECT id, public, file_size_limit FROM storage.buckets WHERE id = 'armory_assets';
--   SELECT polname FROM pg_policy
--    WHERE polrelid = 'storage.objects'::regclass AND polname LIKE 'armory_assets%';
--   -- expect 4 policies: insert / select / update / delete
--
-- NOTE: some Supabase projects restrict direct DDL on the storage schema to
-- the dashboard owner role. If `supabase db push` errors with "must be owner
-- of table objects", create the bucket in Dashboard > Storage and add these
-- four policies via Dashboard > Storage > Policies — the definitions above
-- are what to enter.
-- ============================================================================
