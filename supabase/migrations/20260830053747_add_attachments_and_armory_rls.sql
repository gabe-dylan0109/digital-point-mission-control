-- ============================================================================
-- ATTACHMENTS + ARMORY FOLDER-SCOPED STORAGE RLS
-- DP-SOP-ENG-001 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- 1. public.dm_messages.attachment_url  TEXT        — one storage path per DM
-- 2. public.tasks.attachment_urls       TEXT[]      — ordered list of paths
-- 3. Private buckets message_attachments + task_attachments
-- 4. Folder-scoped INSERT/UPDATE on armory_assets (isolation; SELECT unchanged)
-- 5. Folder-scoped INSERT/UPDATE + participant/task-gated SELECT on new buckets
--
-- Path contract (all three buckets):
--   <auth.uid()>/<parent-uuid>/<timestamp>-<sanitized-filename>
-- folder[1] = uploader, folder[2] = thread_id (messages) or tasks.id (tasks)
-- or unused-for-isolation on armory (armory still namespaces by uid).
--
-- NOT executed by this change. Dylan applies via `supabase db push`.
-- ============================================================================


-- ── Helper: parse a uuid out of a storage object path without throwing ────
-- storage.foldername()[n]::uuid raises if the segment is not a uuid, which
-- would abort the whole policy evaluation. Returning NULL fails CLOSED.
CREATE OR REPLACE FUNCTION public.storage_path_uuid(object_name text, folder_index integer)
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = public, storage
AS $$
  SELECT CASE
    WHEN (storage.foldername(object_name))[folder_index]
         ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN ((storage.foldername(object_name))[folder_index])::uuid
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION public.storage_path_uuid(text, integer) FROM public;
GRANT EXECUTE ON FUNCTION public.storage_path_uuid(text, integer) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 1. COLUMNS
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.dm_messages
  ADD COLUMN IF NOT EXISTS attachment_url text;

COMMENT ON COLUMN public.dm_messages.attachment_url IS
  'Storage path in bucket message_attachments (<uid>/<thread_id>/…). NULL = no file. Never a signed URL.';

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS attachment_urls text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.tasks.attachment_urls IS
  'Storage paths in bucket task_attachments (<uid>/<task_id>/…). Empty array = none. Never signed URLs.';


-- ════════════════════════════════════════════════════════════════════════════
-- 2. BUCKETS (private, 25 MiB, MIME allow-list matching armory_assets)
-- ════════════════════════════════════════════════════════════════════════════

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'message_attachments',
    'message_attachments',
    false,
    26214400,
    ARRAY[
      'image/png', 'image/jpeg', 'image/webp', 'image/gif',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain', 'text/csv',
      'application/zip', 'application/x-zip-compressed'
    ]
  ),
  (
    'task_attachments',
    'task_attachments',
    false,
    26214400,
    ARRAY[
      'image/png', 'image/jpeg', 'image/webp', 'image/gif',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain', 'text/csv',
      'application/zip', 'application/x-zip-compressed'
    ]
  )
ON CONFLICT (id) DO UPDATE
  SET public             = EXCLUDED.public,
      file_size_limit    = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;


-- ════════════════════════════════════════════════════════════════════════════
-- 3. ARMORY — folder-scoped INSERT/UPDATE (SELECT + DELETE unchanged)
-- ════════════════════════════════════════════════════════════════════════════

DROP POLICY IF EXISTS "armory_assets_insert_authenticated" ON storage.objects;
CREATE POLICY "armory_assets_insert_authenticated" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'armory_assets'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "armory_assets_update_authenticated" ON storage.objects;
CREATE POLICY "armory_assets_update_authenticated" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'armory_assets'
    AND auth.uid()::text = (storage.foldername(name))[1]
  )
  WITH CHECK (
    bucket_id = 'armory_assets'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );


-- ════════════════════════════════════════════════════════════════════════════
-- 4. message_attachments
--    INSERT/UPDATE: own folder AND the second segment is a thread the caller
--                   already participates in.
--    SELECT:        any participant of that thread (so signed URLs work).
--    DELETE:        own folder.
-- ════════════════════════════════════════════════════════════════════════════

DROP POLICY IF EXISTS "message_attachments_insert_own" ON storage.objects;
CREATE POLICY "message_attachments_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'message_attachments'
    AND auth.uid()::text = (storage.foldername(name))[1]
    AND public.is_thread_participant(public.storage_path_uuid(name, 2))
  );

DROP POLICY IF EXISTS "message_attachments_update_own" ON storage.objects;
CREATE POLICY "message_attachments_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'message_attachments'
    AND auth.uid()::text = (storage.foldername(name))[1]
  )
  WITH CHECK (
    bucket_id = 'message_attachments'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "message_attachments_select_participant" ON storage.objects;
CREATE POLICY "message_attachments_select_participant" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'message_attachments'
    AND public.is_thread_participant(public.storage_path_uuid(name, 2))
  );

DROP POLICY IF EXISTS "message_attachments_delete_own" ON storage.objects;
CREATE POLICY "message_attachments_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'message_attachments'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );


-- ════════════════════════════════════════════════════════════════════════════
-- 5. task_attachments
--    INSERT/UPDATE: own folder AND the second segment is a task the caller
--                   can already SELECT (tasks RLS applies to the subquery).
--    SELECT:        same task-visibility subquery, so teammates can sign.
--    DELETE:        own folder.
-- ════════════════════════════════════════════════════════════════════════════

DROP POLICY IF EXISTS "task_attachments_insert_own" ON storage.objects;
CREATE POLICY "task_attachments_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'task_attachments'
    AND auth.uid()::text = (storage.foldername(name))[1]
    AND EXISTS (
      SELECT 1 FROM public.tasks t
       WHERE t.id = public.storage_path_uuid(name, 2)
    )
  );

DROP POLICY IF EXISTS "task_attachments_update_own" ON storage.objects;
CREATE POLICY "task_attachments_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'task_attachments'
    AND auth.uid()::text = (storage.foldername(name))[1]
  )
  WITH CHECK (
    bucket_id = 'task_attachments'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "task_attachments_select_via_task" ON storage.objects;
CREATE POLICY "task_attachments_select_via_task" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'task_attachments'
    AND EXISTS (
      SELECT 1 FROM public.tasks t
       WHERE t.id = public.storage_path_uuid(name, 2)
    )
  );

DROP POLICY IF EXISTS "task_attachments_delete_own" ON storage.objects;
CREATE POLICY "task_attachments_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'task_attachments'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );


-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY afterwards (as an authenticated role, not service_role):
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='dm_messages' AND column_name='attachment_url';
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='tasks' AND column_name='attachment_urls';
--   SELECT id, public, file_size_limit FROM storage.buckets
--    WHERE id IN ('message_attachments','task_attachments','armory_assets');
--   SELECT polname FROM pg_policy
--    WHERE polrelid='storage.objects'::regclass
--      AND polname LIKE ANY (ARRAY['armory_assets_%','message_attachments_%','task_attachments_%']);
-- ============================================================================
