-- ============================================================================
-- SECURE ARMORY BUCKET (private) + EXPAND AVATAR CAPACITY (50 MB)
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- Two independent infrastructure changes, both scoped to storage.buckets. No
-- table, column, or RLS policy is altered by this file.
--
-- 1. avatars        -> file_size_limit 50 MB (was 2 MB in the client, and
--                      whatever the bucket carried). Profile photos may now be
--                      uploaded uncompressed at high resolution.
-- 2. armory_assets  -> public = false. Object contents are no longer readable
--                      by anyone holding the URL; access is granted per-object
--                      via time-limited signed URLs minted server-side.
--
-- ── WHY THE ARMORY LOCKDOWN MATTERS ─────────────────────────────────────────
-- A public bucket serves object bytes over an unauthenticated CDN path. The
-- SELECT policy on storage.objects governs the Storage API, NOT that path — so
-- while the bucket was public, anyone who obtained (or guessed) an object URL
-- could read it without a session. The Armory holds design files, internal
-- protocols and "sealed credentials"; that exposure is unacceptable. With
-- public = false the CDN path stops serving, and the ONLY way to read an
-- object is a signed URL minted by an authenticated caller.
--
-- ── COMPANION CODE CHANGE (required — this SQL alone is not sufficient) ─────
-- app/actions/armory.actions.ts changes in the same commit:
--   * createArmoryAsset now stores the raw storage PATH in
--     public.armory_assets.url (not a public URL).
--   * fetchArmoryAssets mints a 1-hour signed URL for any url that is not an
--     external http(s) link, immediately before handing rows to the client.
-- Applying this migration WITHOUT that code, or vice versa, breaks asset links.
--
-- ── LEGACY DATA ─────────────────────────────────────────────────────────────
-- Verified against the live database before authoring: public.armory_assets
-- currently holds ZERO rows, so there are no previously-stored public URLs to
-- rewrite. Had any existed they would now point at a private bucket and 400,
-- since they begin with 'http' and would bypass the signing branch. If rows
-- are added before this is applied, convert them with:
--   UPDATE public.armory_assets
--      SET url = regexp_replace(url, '^.*/object/public/armory_assets/', '')
--    WHERE url LIKE '%/object/public/armory_assets/%';
-- ============================================================================

-- ── 1. Avatars: 50 MB ceiling ───────────────────────────────────────────────
-- Idempotent by nature: re-running sets the same value. The client-side check
-- in components/ProfileModal.tsx is updated to match in the same commit —
-- that check is for fast feedback only; THIS is the enforcement point.
UPDATE storage.buckets
   SET file_size_limit = 52428800  -- 50 MiB
 WHERE id = 'avatars';

-- ── 2. Armory: private ──────────────────────────────────────────────────────
-- The four storage.objects policies from
-- 20260807190000_provision_armory_bucket.sql are unchanged and still apply:
-- INSERT/SELECT/UPDATE for authenticated, DELETE for Tier 1 only. Flipping
-- `public` does not weaken or bypass any of them — it only stops the
-- unauthenticated CDN path from serving object bytes.
UPDATE storage.buckets
   SET public = false
 WHERE id = 'armory_assets';

-- NOTE: armory_assets.file_size_limit is deliberately left at its existing
-- 25 MB. This course correction expands AVATAR capacity only; silently
-- raising the Armory ceiling was not requested and would change upload
-- behaviour nobody asked to change.

-- ── 3. Report the resulting state ───────────────────────────────────────────
-- A notice rather than an assertion: if a bucket is missing, that is worth
-- seeing in the migration output, but it must not abort and leave the other
-- bucket's change unapplied.
DO $$
DECLARE
  avatars_limit  bigint;
  armory_public  boolean;
BEGIN
  SELECT file_size_limit INTO avatars_limit FROM storage.buckets WHERE id = 'avatars';
  SELECT public          INTO armory_public FROM storage.buckets WHERE id = 'armory_assets';

  IF avatars_limit IS NULL THEN
    RAISE NOTICE 'Bucket "avatars" not found — avatar limit NOT applied. Create the bucket, then re-run.';
  ELSE
    RAISE NOTICE 'Bucket "avatars": file_size_limit is now % bytes.', avatars_limit;
  END IF;

  IF armory_public IS NULL THEN
    RAISE NOTICE 'Bucket "armory_assets" not found — apply 20260807190000_provision_armory_bucket.sql first.';
  ELSIF armory_public THEN
    RAISE NOTICE 'WARNING: bucket "armory_assets" is still public. Lockdown did NOT take effect.';
  ELSE
    RAISE NOTICE 'Bucket "armory_assets" is now PRIVATE. Signed URLs are required to read objects.';
  END IF;
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
-- or paste this file into the Supabase Dashboard SQL Editor.
--
-- VERIFY afterwards:
--   SELECT id, public, file_size_limit FROM storage.buckets
--    WHERE id IN ('avatars', 'armory_assets');
--   -- expect: avatars public=<unchanged> limit=52428800
--   --         armory_assets public=false
--
-- As with the bucket provisioning migration: if `supabase db push` errors with
-- "must be owner of table buckets", make both changes in
-- Dashboard > Storage > (bucket) > Settings instead.
-- ============================================================================
