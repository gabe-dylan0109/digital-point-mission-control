'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies, headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { AuditLogEntry, AuditLogType } from '../../lib/types';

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

const VALID_TYPES: AuditLogType[] = [
  'STATUS_UPDATE', 'ACCESS_DENIED', 'COMMENT_ADDED', 'TASK_ASSIGNED', 'MENTION',
];

/** Raw row from public.audit_logs — snake_case, as PostgREST returns it. */
export interface AuditLogRow {
  id: string;
  type: AuditLogType;
  message: string;
  task_id: string | null;
  actor_id: string | null;
  mentioned_user_id: string | null;
  created_at: string;
}

/**
 * Read-path mapper. Every field comes from the row — no static fallbacks.
 * `null` is normalised to `undefined` for taskId/mentionedUserId because
 * AuditLogEntry declares them optional and every consumer
 * (selectNotifications) tests them with a truthy check.
 */
function mapRowToAuditLogEntry(row: AuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    type: row.type,
    message: row.message,
    taskId: row.task_id ?? undefined,
    mentionedUserId: row.mentioned_user_id ?? undefined,
    actorId: row.actor_id,
    // created_at IS the timestamp; the column is named for the DB convention,
    // the field for the app's.
    timestamp: row.created_at,
  };
}

export interface LogSystemActionInput {
  type: AuditLogType;
  message: string;
  taskId?: string | null;
  mentionedUserId?: string | null;
}

/**
 * Appends one entry to the immutable ledger.
 *
 * Takes an object rather than the positional (action, target, actorId)
 * signature the brief suggested: this entity's real fields are
 * type/message/taskId/mentionedUserId, and `actorId` is deliberately NOT a
 * parameter — it is resolved server-side from the session below. Accepting an
 * actor from the client would let a caller attribute an action to somebody
 * else, which is the one thing an audit log must never permit.
 */
export async function logSystemAction(
  input: LogSystemActionInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  if (!VALID_TYPES.includes(input.type)) {
    return { error: 'Invalid audit log type.' };
  }
  if (!input.message.trim()) {
    return { error: 'Audit log message is required.' };
  }

  const { error } = await supabase.from('audit_logs').insert({
    type: input.type,
    message: input.message.trim(),
    task_id: input.taskId || null,
    mentioned_user_id: input.mentionedUserId || null,
    // Server-resolved. Never taken from the caller.
    actor_id: user.id,
  });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

/**
 * Reads the ledger newest-first.
 *
 * RLS restricts SELECT to Tier 1, so a Tier 2/3 caller receives an empty
 * array rather than an error — the notification panel renders empty instead
 * of breaking. That is a deliberate consequence of the ledger's read policy;
 * see the migration for the optional policy that would let users see
 * mentions addressed to them.
 */
function resolveClientIp(): string | null {
  const headerStore = headers();
  const forwarded = headerStore.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return headerStore.get('x-real-ip') ?? null;
}

/**
 * Immutable forensic ledger for Tier 1 financial mutations.
 *
 * Writes to public.system_audit_logs (operator_id, action_type, payload,
 * ip_address). Failures are swallowed — a logging outage must never roll back
 * a successful payroll or ledger mutation.
 */
export async function logForensicAuditAction(input: {
  actionType: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  try {
    const actionType = input.actionType.trim();
    if (!actionType) return;

    const supabase = getSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { error } = await supabase.from('system_audit_logs').insert({
      operator_id: user.id,
      action_type: actionType,
      payload: input.payload,
      ip_address: resolveClientIp(),
    });

    if (error) {
      console.error('[audit] forensic log insert failed:', error);
    }
  } catch (err) {
    console.error('[audit] forensic log unexpected failure:', err);
  }
}

export async function fetchAuditLogs(): Promise<AuditLogEntry[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .returns<AuditLogRow[]>();

  if (error) return { error: error.message };
  return data.map(mapRowToAuditLogEntry);
}
