'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { emitDMNotification } from './notification.actions';
import { getSignedAvatarUrls } from './armory.actions';
import type { DMMessage, DMThread, DMThreadParticipant, DMProfile } from '../../lib/types';
import { isOwnedScopedPath } from '../../lib/storage-upload';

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
  /** Local override until 20260830053747 is applied remotely. */
  attachment_url?: string | null;
}

const ATTACHMENT_SIGNED_TTL_SECONDS = 3600;

async function signMessageAttachmentPaths(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  paths: string[]
): Promise<Record<string, string>> {
  const unique: string[] = [];
  for (const p of paths) {
    if (p && !/^https?:\/\//i.test(p) && !unique.includes(p)) unique.push(p);
  }
  if (unique.length === 0) return {};
  const { data: signed, error } = await supabase.storage
    .from('message_attachments')
    .createSignedUrls(unique, ATTACHMENT_SIGNED_TTL_SECONDS);
  if (error || !signed) return {};
  const out: Record<string, string> = {};
  for (const entry of signed) {
    if (entry.path && entry.signedUrl && !entry.error) out[entry.path] = entry.signedUrl;
  }
  return out;
}

async function hydrateMessageAttachments(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  messages: DMMessage[]
): Promise<DMMessage[]> {
  const paths = messages
    .map(m => m.attachmentPath)
    .filter((p): p is string => typeof p === 'string' && p.length > 0);
  if (paths.length === 0) return messages;
  const signed = await signMessageAttachmentPaths(supabase, paths);
  return messages.map(m => ({
    ...m,
    attachmentUrl: m.attachmentPath ? (signed[m.attachmentPath] ?? null) : null,
  }));
}

interface DMParticipantRow {
  thread_id: string;
  user_id: string;
  last_read_at: string | null;
}

const MESSAGE_PAGE_SIZE = 50;

function mapMessageRow(row: DMMessageRow): DMMessage {
  return {
    id: row.id,
    threadId: row.thread_id,
    authorId: row.sender_id,
    body: row.content,
    createdAt: row.created_at,
    attachmentPath: row.attachment_url ?? null,
  };
}

// NOTE: the snake_case -> camelCase row mapping is duplicated inline in
// MessagesView.tsx for the Realtime path. It is deliberately NOT exported
// from here: every export in a 'use server' file becomes a Server Action, so
// calling a shared mapper from the WebSocket handler would fire a network
// round trip per incoming message — the opposite of what Realtime is for.

/**
 * Returns every thread the caller participates in, with participants and
 * the 50 most recent messages attached, newest-active thread first.
 *
 * Full history is loaded on demand via fetchOlderMessages as the operator
 * scrolls up. Rendering an unbounded transcript freezes the tab.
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

  if (myError) {
    console.error('[dm] fetchThreads participant lookup failed:', myError);
    return { error: 'Conversations could not be loaded.' };
  }
  if (!myRows.length) return [];

  const threadIds = myRows.map(r => r.thread_id);
  const lastReadByThread = new Map(myRows.map(r => [r.thread_id, r.last_read_at]));

  const [participantsResult, threadsResult, ...messageResults] = await Promise.all([
    supabase.from('dm_participants').select('thread_id, user_id, last_read_at')
      .in('thread_id', threadIds).returns<DMParticipantRow[]>(),
    supabase.from('dm_threads').select('id, updated_at, name')
      .in('id', threadIds).order('updated_at', { ascending: false })
      .returns<{ id: string; updated_at: string; name: string | null }[]>(),
    ...threadIds.map(id =>
      supabase.from('dm_messages').select('*')
        .eq('thread_id', id)
        .order('created_at', { ascending: false })
        .limit(MESSAGE_PAGE_SIZE)
        .returns<DMMessageRow[]>()
    ),
  ]);

  if (participantsResult.error) {
    console.error('[dm] fetchThreads participants failed:', participantsResult.error);
    return { error: 'Conversations could not be loaded.' };
  }
  if (threadsResult.error) {
    console.error('[dm] fetchThreads threads failed:', threadsResult.error);
    return { error: 'Conversations could not be loaded.' };
  }
  if (messageResults.some(r => r.error)) {
    console.error('[dm] fetchThreads messages failed:', messageResults.find(r => r.error)?.error);
    return { error: 'Conversations could not be loaded.' };
  }

  const participantsByThread = new Map<string, DMThreadParticipant[]>();
  for (const row of participantsResult.data) {
    const list = participantsByThread.get(row.thread_id) ?? [];
    list.push({ userId: row.user_id, lastReadAt: row.last_read_at });
    participantsByThread.set(row.thread_id, list);
  }

  const messagesByThread = new Map<string, { messages: DMMessage[]; hasMoreHistory: boolean }>();
  const allMessages: DMMessage[] = [];
  threadIds.forEach((id, i) => {
    const rows = messageResults[i].data ?? [];
    const mapped = [...rows].reverse().map(mapMessageRow);
    allMessages.push(...mapped);
    messagesByThread.set(id, {
      messages: mapped,
      hasMoreHistory: rows.length === MESSAGE_PAGE_SIZE,
    });
  });

  const signedByPath = await signMessageAttachmentPaths(
    supabase,
    allMessages.map(m => m.attachmentPath).filter((p): p is string => !!p)
  );
  messagesByThread.forEach(packed => {
    packed.messages = packed.messages.map(m => ({
      ...m,
      attachmentUrl: m.attachmentPath ? (signedByPath[m.attachmentPath] ?? null) : null,
    }));
  });

  return threadsResult.data.map(t => {
    const packed = messagesByThread.get(t.id) ?? { messages: [], hasMoreHistory: false };
    const lastRead = lastReadByThread.get(t.id) ?? null;
    const participants = participantsByThread.get(t.id) ?? [];
    return {
      threadId: t.id,
      participants,
      participantIds: participants.map(p => p.userId),
      isGroup: participants.length > 2,
      name: t.name ?? null,
      messages: packed.messages,
      hasMoreHistory: packed.hasMoreHistory,
      unread: packed.messages.filter(m =>
        m.authorId !== user.id && (!lastRead || m.createdAt > lastRead)
      ).length,
    };
  });
}

export async function fetchMessages(threadId: string): Promise<DMMessage[] | { error: string }> {
  const page = await fetchRecentMessages(threadId);
  if ('error' in page) return page;
  return page.messages;
}

export async function fetchRecentMessages(
  threadId: string,
  limit = MESSAGE_PAGE_SIZE
): Promise<{ messages: DMMessage[]; hasMore: boolean } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('dm_messages')
    .select('*')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: false })
    .limit(limit)
    .returns<DMMessageRow[]>();

  if (error) {
    console.error('[dm] fetchRecentMessages failed:', error);
    return { error: 'Messages could not be loaded.' };
  }

  return {
    messages: await hydrateMessageAttachments(supabase, [...data].reverse().map(mapMessageRow)),
    hasMore: data.length === limit,
  };
}

/** Older than `beforeCreatedAt`, newest-of-the-old-batch first then reversed to chrono. */
export async function fetchOlderMessages(
  threadId: string,
  beforeCreatedAt: string,
  limit = MESSAGE_PAGE_SIZE
): Promise<{ messages: DMMessage[]; hasMore: boolean } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  if (!threadId || !beforeCreatedAt) {
    return { error: 'Messages could not be loaded.' };
  }

  const { data, error } = await supabase
    .from('dm_messages')
    .select('*')
    .eq('thread_id', threadId)
    .lt('created_at', beforeCreatedAt)
    .order('created_at', { ascending: false })
    .limit(limit)
    .returns<DMMessageRow[]>();

  if (error) {
    console.error('[dm] fetchOlderMessages failed:', error);
    return { error: 'Messages could not be loaded.' };
  }

  return {
    messages: await hydrateMessageAttachments(supabase, [...data].reverse().map(mapMessageRow)),
    hasMore: data.length === limit,
  };
}

export async function sendDM(
  threadId: string,
  content: string,
  attachmentPath?: string | null
): Promise<{ success: true; message?: DMMessage } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const body = content.trim();
  const path = attachmentPath?.trim() || null;
  if (!body && !path) return { error: 'Message cannot be empty.' };
  if (!threadId) return { error: 'No conversation selected.' };

  if (path && !isOwnedScopedPath(user.id, threadId, path)) {
    return { error: 'Invalid attachment reference.' };
  }

  // sender_id is server-resolved, never taken from the client — and the RLS
  // policy independently re-asserts sender_id = auth.uid().
  // .select() returns the inserted row so the sender can reconcile the
  // optimistic bubble without waiting on Realtime (which the sender may
  // not receive for their own INSERT).
  const { data, error } = await supabase
    .from('dm_messages')
    .insert({
      thread_id: threadId,
      sender_id: user.id,
      content: body,
      attachment_url: path,
    })
    .select('id, thread_id, sender_id, content, created_at, attachment_url')
    .maybeSingle<DMMessageRow>();

  if (error) {
    // RLS refusal here reads `new row violates row-level security policy for
    // table "dm_messages"` — a schema disclosure, and useless to the operator.
    console.error('[dm] sendDM insert failed:', error);
    return { error: 'The message could not be sent. Please try again.' };
  }

  // ── NOTIFY THE OTHER PARTICIPANTS ────────────────────────────────────────
  //
  // Placed strictly AFTER the insert's error branch returns, so a refused
  // message can never produce a ghost notification for a message nobody has.
  // Everything below is best-effort: it must not fail a message that has
  // already been delivered.
  await notifyThreadParticipants(supabase, threadId, user.id, body || 'Sent an attachment');

  revalidatePath('/', 'layout');
  const mapped = data ? mapMessageRow(data) : undefined;
  const hydrated = mapped
    ? (await hydrateMessageAttachments(supabase, [mapped]))[0]
    : undefined;
  return {
    success: true,
    message: hydrated,
  };
}

/**
 * Fans a DM notification out to every participant except the sender.
 *
 * Not exported — a 'use server' module may only export async functions, and
 * this is internal fan-out, not a callable endpoint.
 *
 * THREE INDEPENDENT LAYERS EXCLUDE THE SENDER, and all three are deliberate:
 *   1. the `.neq('user_id', senderId)` below, so the row never leaves the DB
 *   2. the `id !== senderId` filter, covering a duplicate participant row
 *   3. notify() itself returns early when p_user_id = auth.uid()
 * Layer 3 is the real guarantee; 1 and 2 avoid pointless round trips. The
 * binding contract is "do not notify the sender", and one belt is not enough
 * when the failure is silent and only the recipient would notice.
 *
 * Reads dm_participants under the CALLER'S session, so dm_participants' own
 * RLS decides what is visible — a caller who cannot read the thread's roster
 * gets an empty list and notifies nobody, rather than leaking membership.
 */
async function notifyThreadParticipants(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  threadId: string,
  senderId: string,
  body: string
): Promise<void> {
  try {
    const { data: participants, error: participantsError } = await supabase
      .from('dm_participants')
      .select('user_id')
      .eq('thread_id', threadId)
      .neq('user_id', senderId)
      .returns<{ user_id: string }[]>();

    if (participantsError) {
      console.error('[dm] participant lookup for notification failed:', participantsError);
      return;
    }
    if (!participants || participants.length === 0) return;

    // The sender's display name, for "New message from …". Falls back to
    // 'A teammate' rather than an email or a raw uuid — DP-FIND-85 established
    // that raw identifiers must never surface in operator-facing text.
    const { data: senderProfile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', senderId)
      .maybeSingle<{ full_name: string }>();

    const senderName = senderProfile?.full_name?.trim() || 'A teammate';

    // Truncated preview. The notify() RPC also caps body at 500 chars, but
    // trimming here keeps the tray readable rather than merely valid.
    const preview = body.length > 140 ? `${body.slice(0, 140)}…` : body;

    // Deduped: a malformed roster with a repeated user_id would otherwise
    // deliver the same notification twice.
    const recipients = Array.from(
      new Set(participants.map(p => p.user_id).filter(id => id && id !== senderId))
    );

    // Sequential rather than Promise.all: these run inside a Server Action on
    // a pooled connection, and a group thread firing N concurrent RPCs is how
    // a chatty conversation exhausts the pool. Threads here are small.
    for (const recipientId of recipients) {
      await emitDMNotification(recipientId, threadId, senderName, preview);
    }
  } catch (err: unknown) {
    // Swallowed on purpose — the message is already sent and committed.
    console.error('[dm] notifyThreadParticipants threw:', err instanceof Error ? err.message : String(err));
  }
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

  if (mineError) {
    console.error('[dm] openOrCreateThread participant lookup failed:', mineError);
    return { error: 'The server rejected this request. Please try again.' };
  }

  if (mine.length) {
    // Of those, any the target is also in — the intersection is the existing
    // 1:1 conversation.
    const { data: shared, error: sharedError } = await supabase
      .from('dm_participants')
      .select('thread_id')
      .eq('user_id', targetUserId)
      .in('thread_id', mine.map(r => r.thread_id))
      .returns<{ thread_id: string }[]>();

    if (sharedError) {
      console.error('[dm] openOrCreateThread shared-thread lookup failed:', sharedError);
      return { error: 'The server rejected this request. Please try again.' };
    }
    // ── 1-ON-1 HIJACK FIX ────────────────────────────────────────────────
    //
    // `shared` is every thread BOTH people are in — which includes any GROUP
    // they happen to share. Returning shared[0] therefore opened an existing
    // group conversation when the operator asked for a private one, dropping
    // a "direct" message into a room with an audience. Worse, which thread got
    // hijacked depended on row order, so the behaviour looked intermittent.
    //
    // A 1:1 thread is defined by its participant set being EXACTLY {caller,
    // target} — size 2, no one else. That cannot be established from the two
    // membership rows above; it requires counting every participant of each
    // candidate thread, which is what this does.
    if (shared.length) {
      const candidateIds = shared.map(r => r.thread_id);

      const { data: allParticipants, error: countError } = await supabase
        .from('dm_participants')
        .select('thread_id, user_id')
        .in('thread_id', candidateIds)
        .returns<{ thread_id: string; user_id: string }[]>();

      if (countError) {
        console.error('[dm] openOrCreateThread participant count failed:', countError);
        return { error: 'The server rejected this request. Please try again.' };
      }

      const membersByThread = new Map<string, Set<string>>();
      for (const row of allParticipants) {
        const set = membersByThread.get(row.thread_id) ?? new Set<string>();
        set.add(row.user_id);
        membersByThread.set(row.thread_id, set);
      }

      // Exact-set match, not just size 2: a thread of size 2 containing the
      // caller and someone ELSE could otherwise slip through if the candidate
      // list were ever built less strictly than it is above.
      const exact = candidateIds.find(id => {
        const members = membersByThread.get(id);
        return members?.size === 2 && members.has(user.id) && members.has(targetUserId);
      });

      if (exact) return { threadId: exact };
      // Falls through to create a genuine 1:1 thread. A shared GROUP is not a
      // substitute for one, so its existence must not short-circuit creation.
    }
  }

  // ── REGRESSION FIX — this path was still bypassing the RPC ──────────────
  //
  // Wave 1 (DP-FIND-80) converted createGroupThread() to the atomic
  // create_dm_thread RPC, but openOrCreateThread() carried an IDENTICAL
  // three-step insert pattern in a separate function and was left untouched.
  // Since "+ New Chat" resolves to THIS function, the fix never reached the
  // path operators actually use — the group modal worked, one-to-one chat
  // still hit the RLS bootstrap trap and surfaced
  // `new row violates row-level security policy for table "dm_threads"`.
  //
  // Same RPC, same atomicity guarantee: thread and both participants commit
  // or roll back together, so a failure can no longer strand an orphaned
  // thread that RLS then hides from everyone including its creator.
  try {
    // The caller is included deliberately — create_dm_thread REQUIRES
    // auth.uid() among participant_ids and refuses otherwise.
    const { data, error } = await supabase
      // No thread_name: a 1:1 conversation is identified by its counterpart,
      // and the RPC discards names on two-person threads anyway.
      .rpc('create_dm_thread', { participant_ids: [user.id, targetUserId], thread_name: null });

    // Scalar uuid return; .returns<>() is for row/array shapes.
    const threadId = typeof data === 'string' ? data : null;

    if (error) {
      console.error('[dm] create_dm_thread (1:1) failed:', error);
      return { error: 'The server rejected this request. Please try again.' };
    }
    if (!threadId) {
      console.error('[dm] create_dm_thread (1:1) returned no id');
      return { error: 'The server rejected this request. Please try again.' };
    }

    revalidatePath('/');
    return { threadId };
  } catch (err) {
    console.error('[dm] openOrCreateThread threw:', err);
    return { error: 'The server rejected this request. Please try again.' };
  }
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
    // Reads the MASKING VIEW, not public.profiles. The base table is now
    // own-row only, so querying it here would return a single row (yourself).
    // directory_profiles is the sanctioned global surface.
    .from('directory_profiles')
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
  userIds: string[],
  /** Optional operator-supplied title. Trimmed and length-checked in the RPC. */
  groupName?: string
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
      .rpc('create_dm_thread', {
        participant_ids: members,
        thread_name: groupName?.trim() || null,
      });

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

  if (!threadId) {
    return { error: 'No conversation selected.' };
  }

  const readAt = new Date().toISOString();

  // Scoped to the caller's participant row. RLS dm_participants_update_own
  // also requires user_id = auth.uid(); the filter is belt-and-braces so a
  // missing policy cannot stamp every participant's last_read_at.
  const { error } = await supabase
    .from('dm_participants')
    .update({ last_read_at: readAt })
    .eq('thread_id', threadId)
    .eq('user_id', user.id);

  if (error) {
    console.error('[dm] markThreadRead failed:', error);
    return { error: 'The read marker could not be updated.' };
  }

  // Viewing the thread must also clear THIS user's unread dm_message
  // tray rows for that chat. notifications_update_own + user_id filter
  // keep the write off every other operator's rows.
  const { error: notifyError } = await supabase
    .from('notifications')
    .update({ read_at: readAt })
    .eq('user_id', user.id)
    .eq('kind', 'dm_message')
    .is('read_at', null)
    .like('url', `%chatId=${threadId}%`);

  if (notifyError) {
    console.error('[dm] markThreadRead notification clear failed:', notifyError);
  }

  return { success: true };
}
