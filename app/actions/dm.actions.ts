'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getSignedAvatarUrls } from './armory.actions';
import type { DMMessage, DMThread, DMThreadParticipant, DMProfile } from '../../lib/types';

// Not exported — a 'use server' file may only export async functions.
function getSupabaseServerClient() {
  const cookieStore = cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        },
      },
    }
  );
}

interface DMMessageRow {
  id: string;
  thread_id: string;
  sender_id: string;
  content: string;
  created_at: string;
}

interface DMParticipantRow {
  thread_id: string;
  user_id: string;
  last_read_at: string | null;
}

// NOTE: the snake_case -> camelCase row mapping is duplicated inline in
// MessagesView.tsx for the Realtime path. It is deliberately NOT exported
// from here: every export in a 'use server' file becomes a Server Action, so
// calling a shared mapper from the WebSocket handler would fire a network
// round trip per incoming message — the opposite of what Realtime is for.

/**
 * Returns every thread the caller participates in, with participants and
 * full message history attached, newest-active thread first.
 *
 * RLS does the access control: dm_participants/dm_threads/dm_messages are all
 * gated on is_thread_participant(), so no manual filtering is applied here
 * beyond the participant lookup needed to know WHICH threads to load.
 */
export async function fetchThreads(): Promise<DMThread[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data: myRows, error: myError } = await supabase
    .from('dm_participants')
    .select('thread_id, user_id, last_read_at')
    .eq('user_id', user.id)
    .returns<DMParticipantRow[]>();

  if (myError) return { error: myError.message };
  if (!myRows.length) return [];

  const threadIds = myRows.map(r => r.thread_id);
  const lastReadByThread = new Map(myRows.map(r => [r.thread_id, r.last_read_at]));

  const [participantsResult, messagesResult, threadsResult] = await Promise.all([
    supabase.from('dm_participants').select('thread_id, user_id, last_read_at')
      .in('thread_id', threadIds).returns<DMParticipantRow[]>(),
    supabase.from('dm_messages').select('*')
      .in('thread_id', threadIds).order('created_at', { ascending: true })
      .returns<DMMessageRow[]>(),
    supabase.from('dm_threads').select('id, updated_at')
      .in('id', threadIds).order('updated_at', { ascending: false })
      .returns<{ id: string; updated_at: string }[]>(),
  ]);

  if (participantsResult.error) return { error: participantsResult.error.message };
  if (messagesResult.error) return { error: messagesResult.error.message };
  if (threadsResult.error) return { error: threadsResult.error.message };

  // last_read_at is carried for EVERY participant, not just the caller.
  // Previously only the caller's marker survived this mapping, which made
  // read receipts unrenderable — the data existed in the row and was
  // discarded here.
  const participantsByThread = new Map<string, DMThreadParticipant[]>();
  for (const row of participantsResult.data) {
    const list = participantsByThread.get(row.thread_id) ?? [];
    list.push({ userId: row.user_id, lastReadAt: row.last_read_at });
    participantsByThread.set(row.thread_id, list);
  }

  const messagesByThread = new Map<string, DMMessage[]>();
  for (const row of messagesResult.data) {
    const list = messagesByThread.get(row.thread_id) ?? [];
    list.push({
      id: row.id,
      threadId: row.thread_id,
      authorId: row.sender_id,
      body: row.content,
      createdAt: row.created_at,
    });
    messagesByThread.set(row.thread_id, list);
  }

  // Ordered by dm_threads.updated_at (maintained by the touch trigger), so
  // the most recently active conversation surfaces first.
  return threadsResult.data.map(t => {
    const messages = messagesByThread.get(t.id) ?? [];
    const lastRead = lastReadByThread.get(t.id) ?? null;
    const participants = participantsByThread.get(t.id) ?? [];
    return {
      threadId: t.id,
      participants,
      participantIds: participants.map(p => p.userId),
      isGroup: participants.length > 2,
      messages,
      // Unread = inbound messages newer than this viewer's read marker. Own
      // messages never count. A null marker means nothing has been read yet.
      unread: messages.filter(m =>
        m.authorId !== user.id && (!lastRead || m.createdAt > lastRead)
      ).length,
    };
  });
}

export async function fetchMessages(threadId: string): Promise<DMMessage[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('dm_messages')
    .select('*')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: true })
    .returns<DMMessageRow[]>();

  if (error) return { error: error.message };

  return data.map(row => ({
    id: row.id,
    threadId: row.thread_id,
    authorId: row.sender_id,
    body: row.content,
    createdAt: row.created_at,
  }));
}

export async function sendDM(
  threadId: string,
  content: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const body = content.trim();
  if (!body) return { error: 'Message cannot be empty.' };
  if (!threadId) return { error: 'No conversation selected.' };

  // sender_id is server-resolved, never taken from the client — and the RLS
  // policy independently re-asserts sender_id = auth.uid().
  const { error } = await supabase.from('dm_messages').insert({
    thread_id: threadId,
    sender_id: user.id,
    content: body,
  });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

/**
 * Finds the existing 1:1 thread with `targetUserId`, or creates one.
 *
 * The old client-side makeThreadId() derived a deterministic key by sorting
 * two ids, which made "does this conversation exist" a pure string
 * computation. With uuid threads that identity must be resolved against the
 * database instead — this is that lookup.
 */
export async function openOrCreateThread(
  targetUserId: string
): Promise<{ threadId: string } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  if (!targetUserId) return { error: 'No recipient selected.' };
  if (targetUserId === user.id) return { error: 'Cannot start a conversation with yourself.' };

  // Threads the caller is in (RLS already limits this to exactly those).
  const { data: mine, error: mineError } = await supabase
    .from('dm_participants')
    .select('thread_id')
    .eq('user_id', user.id)
    .returns<{ thread_id: string }[]>();

  if (mineError) return { error: mineError.message };

  if (mine.length) {
    // Of those, any the target is also in — the intersection is the existing
    // 1:1 conversation.
    const { data: shared, error: sharedError } = await supabase
      .from('dm_participants')
      .select('thread_id')
      .eq('user_id', targetUserId)
      .in('thread_id', mine.map(r => r.thread_id))
      .returns<{ thread_id: string }[]>();

    if (sharedError) return { error: sharedError.message };
    if (shared.length) return { threadId: shared[0].thread_id };
  }

  const { data: created, error: createError } = await supabase
    .from('dm_threads')
    .insert({})
    .select('id')
    .single<{ id: string }>();

  if (createError || !created) {
    return { error: createError?.message ?? 'Failed to create conversation.' };
  }

  // Caller first: the participants INSERT policy admits `user_id = auth.uid()`
  // on any thread, which is what bootstraps membership on a brand-new row.
  // Only then does is_thread_participant() become true, permitting the
  // second insert.
  const { error: selfError } = await supabase
    .from('dm_participants')
    .insert({ thread_id: created.id, user_id: user.id });
  if (selfError) return { error: selfError.message };

  const { error: targetError } = await supabase
    .from('dm_participants')
    .insert({ thread_id: created.id, user_id: targetUserId });
  if (targetError) return { error: targetError.message };

  revalidatePath('/');
  return { threadId: created.id };
}

/**
 * Every profile except the caller — the roster for starting conversations
 * and for resolving participant identities.
 *
 * This replaces lib/data.ts's selectMessageableUsers(), which returned a
 * hardcoded empty array after the mock roster was purged. The consequence was
 * not cosmetic: MessagesView bails with `if (!partner) return null` when an
 * identity cannot be resolved, so with an empty roster EVERY thread row
 * rendered as nothing and the compose list was permanently blank.
 */
export async function fetchMessageableProfiles(): Promise<DMProfile[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, department, avatar_url')
    .neq('id', user.id)
    .order('full_name', { ascending: true })
    .returns<{ id: string; full_name: string; department: string | null; avatar_url: string | null }[]>();

  if (error) {
    console.error('[dm] fetchMessageableProfiles:', error);
    return { error: 'Personnel could not be loaded. Please try again.' };
  }

  // BREAK FOUND AND FIXED — avatar pipeline audit.
  //
  // This previously returned `avatarUrl: row.avatar_url`, i.e. the RAW
  // STORAGE PATH ('<uid>/avatar.png'). Since Wave 1 made the bucket private,
  // that column no longer holds a URL — so MessagesView rendered
  // <img src="<uid>/avatar.png">, which the browser resolves RELATIVE to the
  // app origin, 404s, and falls back to initials. Every DM avatar was
  // silently broken: degraded rather than crashed, which is exactly why it
  // survived the wave.
  //
  // Signed here, server-side, in ONE batched call for the whole roster
  // rather than per row.
  const paths = data.map(r => r.avatar_url).filter((p): p is string => Boolean(p));
  let signed: Record<string, string> = {};
  if (paths.length > 0) {
    try {
      signed = await getSignedAvatarUrls(paths);
    } catch (err) {
      // An avatar is decorative. A signing failure must degrade to initials,
      // never take down the messageable-profiles list.
      console.error('[dm] avatar signing failed:', err);
    }
  }

  return data.map(row => ({
    id: row.id,
    name: row.full_name || 'Unnamed',
    // profiles has no initials column — derived, matching app/page.tsx.
    initials: (row.full_name || '??').trim().split(/\s+/).slice(0, 2)
      .map(part => part[0]?.toUpperCase() ?? '').join('') || '??',
    department: row.department ?? 'Unassigned',
    // Unsignable resolves to null, not the bare path — a path would render as
    // a broken relative <img> exactly as before.
    avatarUrl: row.avatar_url ? (signed[row.avatar_url] ?? null) : null,
  }));
}

/**
 * Creates a group thread with the caller plus every supplied user id.
 *
 * Distinct from openOrCreateThread(), which resolves-or-reuses a 1:1
 * conversation. Group threads are never deduplicated: two different groups
 * may legitimately contain the same people, so "find an existing one" would
 * be wrong here.
 */
export async function createGroupThread(
  userIds: string[]
): Promise<{ threadId: string } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // De-duplicate and drop the caller if the UI included them — the caller is
  // added unconditionally below, and a duplicate row would violate the
  // (thread_id, user_id) composite primary key.
  // De-duplicate. The caller is included deliberately — create_dm_thread
  // REQUIRES auth.uid() to be present in the array and refuses otherwise, so
  // stripping the caller here (as the previous implementation did) would make
  // every call fail its own authorisation check.
  const members = Array.from(new Set([user.id, ...userIds.filter(Boolean)]));
  if (members.length < 3) {
    return { error: 'Select at least two people for a group conversation.' };
  }

  try {
    // DP-FIND-80 — ONE atomic RPC replaces three sequential round trips.
    //
    // The old flow inserted the thread, then the caller, then the members. It
    // was non-atomic: a failure after step 1 left an orphaned dm_threads row
    // that RLS then hid from EVERYONE, including its creator — unreadable and
    // undeletable. A function body is a single transaction, so the thread and
    // its participants now commit or roll back together.
    // No .returns<>() — create_dm_thread returns a SCALAR uuid, and that
    // helper is for row/array shapes. Narrowed explicitly below instead.
    const { data, error } = await supabase
      .rpc('create_dm_thread', { participant_ids: members });

    const threadId = typeof data === 'string' ? data : null;

    if (error) {
      // Logged in full for observability, returned opaque. A raw Postgres
      // message here can carry table, column and constraint names.
      console.error('[dm] create_dm_thread RPC failed:', error);
      return { error: 'The server rejected this request.' };
    }
    if (!threadId) {
      console.error('[dm] create_dm_thread returned no id');
      return { error: 'The server rejected this request.' };
    }

    revalidatePath('/');
    return { threadId };
  } catch (err) {
    console.error('[dm] createGroupThread threw:', err);
    return { error: 'The server rejected this request.' };
  }
}

/** Moves the caller's read marker to now, clearing their unread count. */
export async function markThreadRead(
  threadId: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase
    .from('dm_participants')
    .update({ last_read_at: new Date().toISOString() })
    .eq('thread_id', threadId)
    .eq('user_id', user.id);

  if (error) return { error: error.message };
  return { success: true };
}
