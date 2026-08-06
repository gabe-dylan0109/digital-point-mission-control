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

export type VaultAccessStatus = 'GRANTED' | 'DENIED';

/**
 * One personnel row for the Access Control panel. `role` is absent because
 * public.profiles has no role column (verified against the live schema) —
 * the UI derives a display role from tier + department, exactly as
 * app/page.tsx does for the current user.
 */
export interface AccessRecordRow {
  id: string;
  full_name: string;
  tier: number;
  department: string | null;
  clearance: string | null;
  vault_access: VaultAccessStatus | null;
}

export async function fetchAccessRecords(): Promise<AccessRecordRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, tier, department, clearance, vault_access')
    .order('tier', { ascending: true })
    .order('full_name', { ascending: true })
    .returns<AccessRecordRow[]>();

  if (error) return { error: error.message };
  return data;
}

export interface UpdateUserAccessPatch {
  clearance?: string;
  vaultAccess?: VaultAccessStatus;
}

/**
 * Persists a clearance / vault-access change for ANOTHER user.
 *
 * ── SECURITY PREAMBLE ──────────────────────────────────────────────────
 * This is the most privileged mutation in the application: it edits the
 * access-control metadata of arbitrary personnel. It is defended twice,
 * independently:
 *
 *   1. HERE — the caller's own tier is re-read from public.profiles using
 *      the server-resolved auth.uid(). Nothing about the caller's identity
 *      or rank is taken from the client. A non-Tier-1 caller is rejected
 *      before any write is attempted.
 *
 *   2. IN THE DATABASE — admin_update_user_access() is SECURITY DEFINER and
 *      repeats the identical tier check internally. Even if this action were
 *      called directly (a Server Action is a real network endpoint) or the
 *      check here were removed by mistake, the database still refuses.
 *
 * The RPC is used rather than a direct .update() because public.profiles has
 * column-level GRANTs that deliberately withhold UPDATE on clearance and
 * vault_access from `authenticated` — see the migration for why granting
 * them would open a self-escalation path.
 */
export async function updateUserAccess(
  targetUserId: string,
  patch: UpdateUserAccessPatch
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data: callerProfile } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', user.id)
    .single<{ tier: number }>();

  if (!callerProfile || callerProfile.tier !== 1) {
    return { error: 'Unauthorized — Tier 1 clearance required.' };
  }

  if (!targetUserId) {
    return { error: 'Target user is required.' };
  }
  if (patch.vaultAccess !== undefined && !['GRANTED', 'DENIED'].includes(patch.vaultAccess)) {
    return { error: 'Invalid vault access value.' };
  }

  // NULL for an omitted field — the function COALESCEs, so an unspecified
  // column is left untouched rather than blanked.
  const { error } = await supabase.rpc('admin_update_user_access', {
    target_user_id: targetUserId,
    new_clearance: patch.clearance ?? null,
    new_vault_access: patch.vaultAccess ?? null,
  });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}
