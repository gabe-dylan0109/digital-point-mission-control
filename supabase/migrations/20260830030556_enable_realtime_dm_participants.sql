-- ============================================================================
-- ENABLE REALTIME ON public.dm_participants
-- Authorized schema change: add this table to supabase_realtime so the
-- Messages client can receive last_read_at UPDATE events (read receipts)
-- without a page refresh.
--
-- Does not create tables, alter columns, or change RLS.
-- ============================================================================

-- Guarded: adding a table already in the publication raises 42710.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'dm_participants'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.dm_participants;
    RAISE NOTICE 'public.dm_participants added to supabase_realtime.';
  ELSE
    RAISE NOTICE 'public.dm_participants already published.';
  END IF;
EXCEPTION
  WHEN undefined_object THEN
    RAISE NOTICE 'SKIPPED: publication supabase_realtime does not exist on this instance.';
END $$;
