-- ============================================================================
-- REAL-TIME NOTIFICATIONS
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- ⚠ PREMISE CORRECTION: the directive says to "append a secondary INSERT to
-- the notifications table". There is no notifications table. Verified against
-- the live schema and the codebase — notifications are currently DERIVED
-- client-side by selectNotifications() in lib/data.ts from audit_log rows, so
-- nothing is persisted per-recipient and nothing can be subscribed to.
--
-- That derivation also cannot be made real-time as it stands: it reads a prop
-- array already filtered by the caller's own visibility, so a listener on it
-- would only ever fire for events the client had already fetched.
--
-- This migration creates the table the feature needs.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1. public.notifications
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- The RECIPIENT. Named user_id (not recipient_id) because the RLS policy and
  -- the Realtime filter below both key off it, and `user_id=eq.<uuid>` is the
  -- filter string the client sends.
  --
  -- ON DELETE CASCADE: a removed operator's notifications have no meaning and
  -- must not linger as rows nobody can read.
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,

  -- Who caused it. SET NULL, not CASCADE — deleting the actor must not delete
  -- the notification, or removing one operator would silently erase everyone
  -- else's history of what they did.
  actor_id    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,

  kind        text NOT NULL,
  title       text NOT NULL,
  body        text,

  -- Deep link. See the note in the deep-link section below — this is stored as
  -- a query string on the app's ONE real route, not '/mission-board'.
  url         text,

  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),

  -- 'dm_message' included from the outset rather than added later: this
  -- migration is not yet applied, so amending the CHECK here is cleaner than
  -- shipping a second migration to widen a constraint that never existed in
  -- any live database. notify() rejects an unlisted kind via this constraint,
  -- so a DM notification would otherwise fail with 23514.
  CONSTRAINT notifications_kind_check
    CHECK (kind IN ('task_assigned', 'task_comment', 'task_status', 'mention', 'dm_message'))
);

-- read_at as a NULLABLE TIMESTAMP rather than a boolean `is_read`: it answers
-- both "is it read" (IS NULL) and "when", and a boolean cannot be widened
-- later without another migration.
COMMENT ON COLUMN public.notifications.read_at IS
  'NULL = unread. Timestamp = when the recipient read it. Nullable timestamp rather than a boolean so "when" is recoverable.';

COMMENT ON COLUMN public.notifications.url IS
  'In-app deep link: /?taskId=DP-002 for tasks, /?chatId=<uuid> for DMs. NOT /mission-board or /messages — neither route exists; both are client-side views inside the single dynamic route /.';

-- Partial index: every read this feature performs is "my unread, newest
-- first". Indexing only unread rows keeps it small as history accumulates.
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications (user_id, created_at DESC);


-- ════════════════════════════════════════════════════════════════════════════
-- 2. RLS — the boundary that makes the Realtime filter trustworthy
-- ════════════════════════════════════════════════════════════════════════════
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- ⚠ THIS IS THE SECURITY CONTROL FOR REALTIME, NOT THE CLIENT-SIDE FILTER.
--
-- The browser subscribes with `filter: user_id=eq.<uuid>`, but that string is
-- supplied BY THE CLIENT and can be edited in devtools. Supabase Realtime
-- evaluates RLS against the subscriber's JWT before broadcasting any row, so
-- this policy is what actually stops an operator receiving a peer's
-- notifications. The client filter is a bandwidth optimisation.
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- Recipients may only mark their OWN rows read. WITH CHECK repeats the USING
-- predicate so a row cannot be updated INTO someone else's ownership.
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- NO INSERT POLICY IS DEFINED, DELIBERATELY.
--
-- With RLS enabled and no permissive INSERT policy, every direct insert from
-- the authenticated role is refused. Notifications are created exclusively by
-- notify() below, which is SECURITY DEFINER and therefore bypasses RLS. That
-- is the point: if clients could insert, any operator could fabricate a
-- notification in a peer's tray — a phishing primitive pointing at an
-- attacker-chosen url.


-- ════════════════════════════════════════════════════════════════════════════
-- 3. notify() — the ONLY write path
-- ════════════════════════════════════════════════════════════════════════════
--
-- SECURITY DEFINER so it can insert past the deliberate absence of an INSERT
-- policy. search_path is pinned: a definer function without it can be hijacked
-- through a caller-controlled search_path.
CREATE OR REPLACE FUNCTION public.notify(
  p_user_id uuid,
  p_kind    text,
  p_title   text,
  p_body    text DEFAULT NULL,
  p_url     text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORISED: no authenticated user';
  END IF;

  -- Self-notification suppressed. Telling someone they commented on their own
  -- task is noise, and noise is what makes operators stop reading the tray.
  IF p_user_id IS NULL OR p_user_id = caller THEN
    RETURN;
  END IF;

  -- The recipient must exist. Without this a stale assignee_id would raise an
  -- FK violation that aborts the CALLER'S transaction — a failed notification
  -- must never roll back the comment or assignment that triggered it.
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RETURN;
  END IF;

  -- actor_id is taken from auth.uid(), never from a parameter: a client-
  -- supplied actor would let anyone attribute a notification to anyone.
  INSERT INTO public.notifications (user_id, actor_id, kind, title, body, url)
  VALUES (p_user_id, caller, p_kind, left(p_title, 200), left(p_body, 500), p_url);
END;
$$;

REVOKE ALL ON FUNCTION public.notify(uuid, text, text, text, text) FROM public;
REVOKE ALL ON FUNCTION public.notify(uuid, text, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.notify(uuid, text, text, text, text) TO authenticated;

COMMENT ON FUNCTION public.notify(uuid, text, text, text, text) IS
  'The only sanctioned write path for public.notifications. SECURITY DEFINER; derives actor_id from auth.uid() and suppresses self-notification. Clients cannot INSERT directly — no INSERT policy exists.';


-- ════════════════════════════════════════════════════════════════════════════
-- 4. ENABLE REALTIME
-- ════════════════════════════════════════════════════════════════════════════
--
-- Without this the client's .subscribe() succeeds and then silently never
-- fires — the single most common cause of "Realtime doesn't work". The table
-- must be a member of the supabase_realtime publication.
--
-- Guarded: adding a table already in the publication raises 42710.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    RAISE NOTICE 'public.notifications added to supabase_realtime.';
  ELSE
    RAISE NOTICE 'public.notifications already published.';
  END IF;
EXCEPTION
  WHEN undefined_object THEN
    RAISE NOTICE 'SKIPPED: publication supabase_realtime does not exist on this instance.';
END $$;


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE published boolean; policy_n integer;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='notifications'
  ) INTO published;

  SELECT count(*) INTO policy_n FROM pg_policies
   WHERE schemaname='public' AND tablename='notifications';

  RAISE NOTICE 'notifications: % policies, realtime published: %', policy_n, published;
  IF NOT published THEN
    RAISE NOTICE 'WARNING: not published — the client listener will connect but never receive events.';
  END IF;
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY (as an authenticated operator):
--   SELECT count(*) FROM public.notifications;       -- only your own rows
--   INSERT INTO public.notifications (user_id, kind, title)
--     VALUES (auth.uid(), 'mention', 'test');        -- MUST fail: no INSERT policy
-- ============================================================================
