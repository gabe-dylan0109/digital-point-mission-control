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
  tier: number
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('UNAUTHORIZED');
  }

  const { data: callerProfile } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', user.id)
    .single<{ tier: number }>();

  if (!callerProfile || callerProfile.tier !== 1) {
    throw new Error('UNAUTHORIZED');
  }

  // Defense-in-depth input validation — the calling UI already constrains
  // department/tier to these same sets, but this function is a real network
  // endpoint regardless of what actually called it; it cannot assume the
  // request originated from that UI.
  if (!email || !email.includes('@')) {
    return { error: 'A valid email address is required.' };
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
  const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email);

  if (inviteError || !inviteData.user) {
    return { error: inviteError?.message ?? 'Failed to send invitation.' };
  }

  const newUserId = inviteData.user.id;
  const fullName = email.split('@')[0];

  // upsert, not insert: if a database trigger auto-creates a profiles row
  // on new auth.users signup (provisioning a default tier), this still
  // correctly overwrites it with the tier/department this caller assigned,
  // rather than failing on a duplicate-key conflict.
  const { error: profileError } = await admin
    .from('profiles')
    .upsert({
      id: newUserId,
      full_name: fullName,
      department,
      tier,
    });

  if (profileError) {
    return { error: profileError.message };
  }

  revalidatePath('/');
  return { success: true };
}
