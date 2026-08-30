'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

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

export type NotificationKind = 'task_assigned' | 'task_comment' | 'task_status' | 'mention' | 'dm_message';

export interface NotificationRow {
  id: string;
  user_id: string;
  actor_id: string | null;
  kind: NotificationKind;
  title: string;
  body: string | null;
  /** In-app deep link, e.g. '/?taskId=DP-002'. */
  url: string | null;
  read_at: string | null;
  created_at: string;
}

/**
 * Builds the deep link for a task.
 *
 * ⚠ NOT '/mission-board?taskId=…' as the directive specifies. That route does
 * not exist — verified against the build manifest, which registers exactly
 * three routes: '/', '/login', '/update-password'. The Mission Board is a
 * client-side view inside '/', switched by DashboardShell's `currentView`
 * state, so a link to /mission-board would 404.
 *
 * The taskId carried is the DISPLAY key ('DP-002'), not the UUID — it is what
 * the board renders and what an operator can recognise in a URL, and
 * DP-FIND-81 established that Task.id IS the display key throughout the UI.
 */
function taskDeepLink(displayId: string): string {
  return `/?taskId=${encodeURIComponent(displayId)}`;
}

/**
 * Builds the deep link for a DM thread.
 *
 * ⚠ NOT '/messages?chatId=…'. Same reason as taskDeepLink: the build manifest
 * registers only '/', '/login' and '/update-password'. Messages is a
 * client-side view (ViewId 'messages') inside '/', so /messages would 404.
 *
 * `chatId` is the thread UUID rather than a display key — dm_threads has no
 * human-readable identifier, and MessagesView keys `activeThreadId` off the
 * uuid directly.
 */
function chatDeepLink(threadId: string): string {
  return `/?chatId=${encodeURIComponent(threadId)}`;
}

/**
 * Emits a notification. Never throws — see below.
 *
 * FAILURE IS SWALLOWED BY DESIGN. This is called AFTER the mutation it
 * describes has already committed. If the notify RPC fails (recipient deleted
 * mid-request, transient network fault), the correct outcome is a missing
 * tray entry, NOT a failed comment that the operator has to retype. The error
 * is logged so it is diagnosable rather than invisible.
 *
 * Not exported directly to the client — it is called from other Server
 * Actions. Exported only because a 'use server' module requires it.
 */
export async function emitNotification(
  recipientId: string | null,
  kind: NotificationKind,
  title: string,
  body: string | null,
  taskDisplayId: string | null
): Promise<void> {
  if (!recipientId) return;

  try {
    const supabase = getSupabaseServerClient();
    const { error } = await supabase.rpc('notify', {
      p_user_id: recipientId,
      p_kind: kind,
      p_title: title,
      p_body: body,
      p_url: taskDisplayId ? taskDeepLink(taskDisplayId) : null,
    });
    if (error) console.error('[notifications] notify RPC failed:', error);
  } catch (err: unknown) {
    console.error('[notifications] emitNotification threw:', err instanceof Error ? err.message : String(err));
  }
}

/**
 * Emits a DM notification. Never throws — same contract as emitNotification.
 *
 * Separate from emitNotification rather than an extra parameter on it: the two
 * take DIFFERENT identifier kinds (task display key vs thread uuid) that build
 * DIFFERENT deep links. One function accepting "an id whose meaning depends on
 * the kind argument" is exactly how a notification ends up pointing at the
 * wrong view, and the compiler could not catch it.
 */
export async function emitDMNotification(
  recipientId: string,
  threadId: string,
  senderName: string,
  preview: string
): Promise<void> {
  if (!recipientId || !threadId) return;

  try {
    const supabase = getSupabaseServerClient();
    const { error } = await supabase.rpc('notify', {
      p_user_id: recipientId,
      p_kind: 'dm_message',
      p_title: `New message from ${senderName}`,
      p_body: preview,
      p_url: chatDeepLink(threadId),
    });
    if (error) console.error('[notifications] DM notify RPC failed:', error);
  } catch (err: unknown) {
    console.error('[notifications] emitDMNotification threw:', err instanceof Error ? err.message : String(err));
  }
}

/**
 * The caller's own notifications, newest first.
 *
 * No .eq('user_id', …) filter: notifications_select_own already restricts the
 * result to auth.uid(). Re-filtering here would duplicate the rule and let the
 * two drift — the same reasoning applied to fetchTasks and fetchProjects.
 */
export async function fetchNotifications(limit = 50): Promise<NotificationRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 200))
    .returns<NotificationRow[]>();

  if (error) {
    console.error('[notifications] fetchNotifications failed:', error);
    return { error: 'Notifications could not be loaded.' };
  }

  return data;
}

/**
 * Marks one notification read. `notifications_update_own` refuses a row the
 * caller does not own, so no ownership check is duplicated here.
 */
export async function markNotificationRead(id: string): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id)
    // Idempotent: re-marking an already-read row would otherwise overwrite the
    // original timestamp with a later one, losing when it was actually read.
    .is('read_at', null);

  if (error) {
    console.error('[notifications] markNotificationRead failed:', error);
    return { error: 'The notification could not be updated.' };
  }

  revalidatePath('/', 'layout');
  return { success: true };
}

/** Marks every unread notification read. RLS scopes the UPDATE to the caller. */
export async function markAllNotificationsRead(): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', user.id)
    .is('read_at', null);

  if (error) {
    console.error('[notifications] markAllNotificationsRead failed:', error);
    return { error: 'Notifications could not be updated.' };
  }

  revalidatePath('/', 'layout');
  return { success: true };
}
