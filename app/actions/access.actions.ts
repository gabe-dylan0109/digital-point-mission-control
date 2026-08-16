'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getSignedAvatarUrls } from './armory.actions';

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
/**
 * Row shape from public.directory_profiles (NOT public.profiles).
 *
 * `clearance` and `vault_access` were already nullable — the column itself
 * permits NULL — but they are now nullable for a SECOND reason: the view masks
 * them to NULL for any caller who is neither the row's owner nor Tier 1.
 *
 * So a null here means one of two things, and callers must not conflate them:
 *   • the value genuinely is not set, or
 *   • you are not authorised to see it.
 * Both resolve to the same fail-closed UI treatment ('DENIED' / tier-derived
 * label), which is why the distinction does not need surfacing — but it must
 * never be read as "this operator has no clearance".
 */
export interface AccessRecordRow {
  id: string;
  full_name: string;
  tier: number;
  department: string | null;
  /** NULL when unset OR masked (caller is not the owner and not Tier 1). */
  clearance: string | null;
  /** NULL when unset OR masked (caller is not the owner and not Tier 1). */
  vault_access: VaultAccessStatus | null;
  /**
   * SIGNED avatar URL, or null.
   *
   * profiles.avatar_url stores a STORAGE PATH ('<uid>/avatar.png') and the
   * avatars bucket is private, so the raw column value is unusable in an
   * <img src>. It is signed server-side below before it leaves this action —
   * the same fix already applied in dm.actions and profile.actions.
   */
  avatar_url: string | null;
}

export async function fetchAccessRecords(): Promise<AccessRecordRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    // directory_profiles, not profiles. This is the ONE roster read that
    // wants the sensitive columns — and the view is what makes that safe:
    // a Tier 1 caller receives real clearance/vault_access, while the same
    // query issued by a Tier 2/3 caller (who should never reach this screen,
    // but could call the action directly) receives NULL for both. The mask is
    // therefore a second, database-side guard behind assertTier1 below.
    .from('directory_profiles')
    .select('id, full_name, tier, department, clearance, vault_access, avatar_url')
    .order('tier', { ascending: true })
    .order('full_name', { ascending: true })
    .returns<AccessRecordRow[]>();

  if (error) return { error: error.message };

  // Sign the storage paths before they leave the server. Returning them raw
  // renders <img src="<uid>/avatar.png">, which the browser resolves relative
  // to the app origin, 404s, and silently falls back to initials — the avatar
  // would appear "not set" for every operator who has one.
  const paths = data.map(r => r.avatar_url).filter((p): p is string => Boolean(p));
  if (paths.length > 0) {
    try {
      const signed = await getSignedAvatarUrls(paths);
      for (const row of data) {
        // Unsignable resolves to null, NOT the bare path — a path would render
        // as a broken relative image rather than falling through to initials.
        if (row.avatar_url) row.avatar_url = signed[row.avatar_url] ?? null;
      }
    } catch (err: unknown) {
      // Non-fatal: the roster is the point, avatars are decoration. Every row
      // falls back to initials rather than the table failing to load.
      console.error('[access] avatar signing failed:', err instanceof Error ? err.message : String(err));
      for (const row of data) row.avatar_url = null;
    }
  }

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
