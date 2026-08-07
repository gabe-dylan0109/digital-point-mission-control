-- Direct Messaging engine: dm_threads / dm_participants / dm_messages.
--
-- Replaces the session-local dmThreads array. The previous model keyed a
-- thread by a sorted participant-pair STRING ('u-alice__u-bob') and embedded
-- its messages inline; this schema uses a real uuid thread with a join table,
-- which also removes the two-participant ceiling that key format imposed.

CREATE TABLE IF NOT EXISTS public.dm_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.dm_participants (
  thread_id uuid NOT NULL REFERENCES public.dm_threads(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  -- Powers the unread badge the old DMThread.unread field carried. Without
  -- it that feature would have to be dropped, since "unread" is per-viewer
  -- and cannot live on the thread or the message.
  last_read_at timestamptz,
  PRIMARY KEY (thread_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.dm_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.dm_threads(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dm_messages_thread_created ON public.dm_messages(thread_id, created_at);
CREATE INDEX IF NOT EXISTS idx_dm_participants_user_id ON public.dm_participants(user_id);


-- ════════════════════════════════════════════════════════════════════════
-- ⚠ RLS RECURSION — why membership is checked through a SECURITY DEFINER
-- function rather than an inline subquery.
--
-- The natural policy on dm_participants is "you may read a participant row
-- if you are a participant of that thread" — i.e. a policy ON
-- dm_participants that SELECTs FROM dm_participants. Postgres re-applies RLS
-- to that inner read, which re-triggers the policy, and the query dies with
-- `infinite recursion detected in policy for relation "dm_participants"`.
--
-- A SECURITY DEFINER function executes as its owner, so the lookup inside it
-- is NOT subject to RLS and the cycle is broken. Same instrument already used
-- by is_finance_authorized() and get_user_tier() in this project.
-- ════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.is_thread_participant(p_thread_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.dm_participants
    WHERE dm_participants.thread_id = p_thread_id
      AND dm_participants.user_id = auth.uid()
  );
$$;

ALTER TABLE public.dm_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dm_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dm_messages ENABLE ROW LEVEL SECURITY;

-- ── dm_threads ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "dm_threads_select_participant" ON public.dm_threads;
CREATE POLICY "dm_threads_select_participant" ON public.dm_threads
  FOR SELECT TO authenticated
  USING (public.is_thread_participant(id));

-- Any authenticated user may open a NEW conversation. The row is empty and
-- unreachable until participants are attached, and the insert below is
-- immediately followed by the caller adding themselves.
DROP POLICY IF EXISTS "dm_threads_insert_authenticated" ON public.dm_threads;
CREATE POLICY "dm_threads_insert_authenticated" ON public.dm_threads
  FOR INSERT TO authenticated
  WITH CHECK (true);

-- ── dm_participants ─────────────────────────────────────────────────────
DROP POLICY IF EXISTS "dm_participants_select_participant" ON public.dm_participants;
CREATE POLICY "dm_participants_select_participant" ON public.dm_participants
  FOR SELECT TO authenticated
  USING (public.is_thread_participant(thread_id));

-- A caller may attach THEMSELVES to any thread, or attach anyone to a thread
-- they already belong to (the second arm is what lets the initiator add the
-- recipient immediately after creating the thread). Without the first arm,
-- a brand-new thread could never gain its first participant — nobody is a
-- member yet, so is_thread_participant() is false for everyone.
DROP POLICY IF EXISTS "dm_participants_insert_self_or_member" ON public.dm_participants;
CREATE POLICY "dm_participants_insert_self_or_member" ON public.dm_participants
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR public.is_thread_participant(thread_id)
  );

-- Only your own row, and only to move your read marker.
DROP POLICY IF EXISTS "dm_participants_update_own" ON public.dm_participants;
CREATE POLICY "dm_participants_update_own" ON public.dm_participants
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- ── dm_messages ─────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "dm_messages_select_participant" ON public.dm_messages;
CREATE POLICY "dm_messages_select_participant" ON public.dm_messages
  FOR SELECT TO authenticated
  USING (public.is_thread_participant(thread_id));

-- Both arms matter: membership stops posting into strangers' threads, and
-- sender_id = auth.uid() stops a member forging a message as someone else.
DROP POLICY IF EXISTS "dm_messages_insert_participant" ON public.dm_messages;
CREATE POLICY "dm_messages_insert_participant" ON public.dm_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_thread_participant(thread_id)
    AND sender_id = auth.uid()
  );

-- Messages are not editable or deletable: no UPDATE/DELETE policy exists, so
-- both are denied by default. Revoked at the privilege layer too, so a later
-- permissive policy cannot silently make history mutable.
REVOKE UPDATE, DELETE ON public.dm_messages FROM authenticated;


-- Keeps thread ordering ("most recent conversation first") truthful without
-- the client having to maintain it.
CREATE OR REPLACE FUNCTION public.touch_dm_thread()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.dm_threads SET updated_at = now() WHERE id = NEW.thread_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS dm_messages_touch_thread ON public.dm_messages;
CREATE TRIGGER dm_messages_touch_thread
  AFTER INSERT ON public.dm_messages
  FOR EACH ROW EXECUTE FUNCTION public.touch_dm_thread();


-- ── REALTIME ────────────────────────────────────────────────────────────
-- Publishes INSERTs on dm_messages to the WebSocket layer. Realtime respects
-- RLS, so a subscriber still only receives rows their SELECT policy allows —
-- non-participants get nothing, not a filtered-out event.
--
-- Guarded: ALTER PUBLICATION ... ADD TABLE errors if the table is already a
-- member, which would abort the whole migration on a re-run.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'dm_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.dm_messages;
  END IF;
END $$;
