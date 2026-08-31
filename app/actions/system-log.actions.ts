'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { SystemLogEntry } from '../../lib/types';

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

/** Raw row from public.system_logs — snake_case, as PostgREST returns it. */
export interface SystemLogRow {
  id: string;
  created_at: string;
  actor_id: string | null;
  action: string;
  entity_id: string | null;
  metadata: Record<string, unknown> | null;
}

function asMetadata(value: unknown): Record<string, unknown> | null {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function mapRowToEntry(row: SystemLogRow, actorName: string | null): SystemLogEntry {
  return {
    id: row.id,
    createdAt: row.created_at,
    actorId: row.actor_id,
    actorName,
    action: row.action,
    entityId: row.entity_id,
    metadata: asMetadata(row.metadata),
  };
}

export interface LogSystemEventInput {
  action: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Appends one Flight Recorder event. `actor_id` is resolved from the
 * session — never accepted from the caller — so a client cannot attribute
 * an action to somebody else. INSERT is open to every authenticated operator;
 * SELECT is Tier 1 only via RLS (`get_user_tier() = 1`).
 */
export async function logSystemEvent(
  input: LogSystemEventInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const action = input.action.trim();
  if (!action) {
    return { error: 'Action is required.' };
  }

  const { error } = await supabase.from('system_logs').insert({
    action,
    entity_id: input.entityId || null,
    metadata: input.metadata ?? {},
    actor_id: user.id,
  });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

/**
 * Reads the Flight Recorder newest-first.
 *
 * RLS restricts SELECT to Tier 1 (`get_user_tier() = 1`). A Tier 2/3
 * caller receives an empty array rather than an error — the UI already
 * never mounts this module for those tiers; this is the database half of
 * the same fail-closed rule.
 */
export async function fetchSystemLogs(): Promise<SystemLogEntry[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('system_logs')
    .select('id, created_at, actor_id, action, entity_id, metadata')
    .order('created_at', { ascending: false })
    .returns<SystemLogRow[]>();

  if (error) return { error: error.message };

  const rows = data ?? [];
  const actorIds = Array.from(
    new Set(rows.map(row => row.actor_id).filter((id): id is string => Boolean(id)))
  );

  const namesById = new Map<string, string>();
  if (actorIds.length > 0) {
    // directory_profiles, not public.profiles.
    //
    // system_logs.actor_id references auth.users(id), so PostgREST cannot
    // embed `profiles!actor_id(full_name)` — there is no FK onto profiles.
    // A second query is required, and it must not hit the base table:
    // profiles_select_own is own-row only, which is why the current user
    // resolved and every other actor rendered as "Unknown operator".
    // directory_profiles is the sanctioned company-wide roster (definer-
    // rights view); full_name is unmasked for every caller.
    const { data: profiles, error: nameError } = await supabase
      .from('directory_profiles')
      .select('id, full_name')
      .in('id', actorIds)
      .returns<{ id: string; full_name: string }[]>();

    if (nameError) {
      console.error('[system-logs] actor name lookup failed:', nameError);
    }

    for (const profile of profiles ?? []) {
      if (profile.id && typeof profile.full_name === 'string' && profile.full_name.trim()) {
        namesById.set(profile.id, profile.full_name);
      }
    }
  }

  return rows.map(row => mapRowToEntry(row, row.actor_id ? namesById.get(row.actor_id) ?? null : null));
}
