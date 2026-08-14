'use server';

import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup, not an action of its own. Mirrors the exact
// client-construction pattern already used in task.actions.ts and
// finance.actions.ts.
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

// Matches lib/data.ts's DEPARTMENT_LABELS values exactly (excluding
// 'Unassigned') — not the department names this task's own directive
// suggested ("Software Engineering", "Design Architecture", "Data
// Analysis", "Executive Operations"). Those don't match any entry
// toDepartmentSlug() recognizes, so a profile provisioned with one of them
// would normalize to the 'unassigned' department slug — and
// selectVisibleTasks() explicitly hides unassigned-department tasks from
// Tier 2, meaning every Tier 2 operator provisioned with those labels
// would see zero tasks, permanently, with no visible error anywhere.
// Verified against lib/data.ts's actual DEPARTMENT_LABELS export before
// using it here, not assumed from the directive's wording.
const VALID_DEPARTMENTS = ['Software', 'Design', 'Data', 'Comms & PR', 'Executive Ops'];
const VALID_TIERS = [1, 2, 3];

/**
 * Provisions a new operator: invites them via Supabase Auth (admin API)
 * and seeds their public.profiles row with the department/tier a Tier 1
 * caller assigns. This is a real, callable Server Action the moment it's
 * deployed — the tier verification below runs against the caller's own
 * authenticated session and public.profiles row, entirely independent of
 * anything the client submits, and completes *before* the service-role
 * admin client is ever constructed. If that check fails, the admin client
 * is never instantiated at all in this request.
 */
export async function provisionOperator(
  email: string,
  department: string,
  tier: number,
  /**
   * DP-FIND-85 — the operator's real name, supplied by the executive.
   *
   * Previously not a parameter at all: full_name was derived as
   * `email.split('@')[0]`, which wrote 'gabrieldylan0109+rodney' into the
   * roster. The raw identifier the UI was rendering had been persisted at
   * provisioning time — this is where that leak originated.
   */
  displayName: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    return { error: `Session error: ${userError?.message || 'No active user session detected on server.'}` };
  }

  const { data: callerProfile, error: profileErrorQuery } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', user.id)
    .single<{ tier: number }>();

  if (profileErrorQuery || !callerProfile || callerProfile.tier !== 1) {
    return { error: `Authorization failed: ${profileErrorQuery?.message || 'Caller is not a Tier 1 executive.'}` };
  }

  // Defense-in-depth input validation — the calling UI already constrains
  // department/tier to these same sets, but this function is a real network
  // endpoint regardless of what actually called it; it cannot assume the
  // request originated from that UI.
  if (!email || !email.includes('@')) {
    return { error: 'A valid email address is required.' };
  }
  const cleanName = displayName?.trim() ?? '';
  if (!cleanName) {
    return { error: 'A display name is required.' };
  }
  // Refuse an email pasted into the name field — the exact input that created
  // DP-FIND-85. The RPC re-checks this server-side; both layers are kept.
  if (cleanName.includes('@')) {
    return { error: 'Display name must be a name, not an email address.' };
  }
  if (!VALID_DEPARTMENTS.includes(department)) {
    return { error: 'Invalid department.' };
  }
  if (!VALID_TIERS.includes(tier)) {
    return { error: 'Invalid tier.' };
  }

  // ── Only reachable past the Tier 1 gate above ──────────────────────────
  // autoRefreshToken/persistSession: false — this client is constructed
  // fresh per-request in a server context with no browser session to
  // persist or refresh; leaving Supabase's browser-oriented defaults on
  // here is a common footgun for server-side admin clients.
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  // The admin-privileged invite method lives at .auth.admin.inviteUserByEmail
  // on a service-role client — not .auth.inviteUserByEmail, which doesn't
  // exist on the Supabase JS SDK.
  // Pass the clean display name in metadata so database triggers 
  // satisfy the profiles_full_name_not_email constraint immediately.
  const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: cleanName },
  });
  
  if (inviteError || !inviteData.user) {
    return { error: inviteError?.message ?? 'Failed to send invitation.' };
  }

  const newUserId = inviteData.user.id;

  // DP-FIND-87 — the profile write now goes through provision_operator(),
  // which validates and tier-gates INSIDE the database. The previous
  // `admin.from('profiles').upsert(...)` ran on a service-role client, so it
  // bypassed RLS entirely and trusted the tier/department it was handed, with
  // only this file's own check standing in the way.
  //
  // Called on `supabase` (the caller's cookie-scoped client), NOT `admin`:
  // the RPC reads auth.uid() to assert Tier 1, and a service-role client has
  // no auth.uid(), so invoking it as admin would fail its own guard.
  const { error: profileError } = await supabase.rpc('provision_operator', {
    p_user_id: newUserId,
    p_display_name: cleanName,
    p_department: department,
    p_tier: tier,
  });

  if (profileError) {
    // ORPHAN CLEANUP — the honest limit of atomicity here.
    //
    // The auth user and the profile row live in two systems that cannot share
    // a transaction (auth.users belongs to GoTrue). If the profile write
    // fails, the invited auth user already exists and would otherwise linger
    // as an account with no profile — which app/page.tsx renders as the
    // "Identity Sync Failure" screen, and which blocks re-inviting the same
    // address. Rolling it back by hand is the closest achievable equivalent
    // to atomicity across the boundary.
    console.error('[admin] provision_operator failed, rolling back auth user:', profileError);
    const { error: cleanupError } = await admin.auth.admin.deleteUser(newUserId);
    if (cleanupError) {
      console.error('[admin] orphan auth user could not be removed:', newUserId, cleanupError);
      return {
        error: 'The operator could not be provisioned, and a partial account may remain. Contact an administrator.',
      };
    }
    return { error: 'The operator could not be provisioned. Please try again.' };
  }

  revalidatePath('/');
  return { success: true };
}
