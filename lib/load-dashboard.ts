import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { redirect } from 'next/navigation';
import type { User, Task } from './types';
import { mapTaskRowToTask } from './data';
import { fetchTasks } from '../app/actions/task.actions';
import { getSignedAvatarUrls } from '../app/actions/armory.actions';

/**
 * Shape of a `profiles` table row. Verified directly against the live
 * schema (GET /rest/v1/ PostgREST OpenAPI introspection via the
 * service-role key — a read-only call, not an assumption): public.profiles
 * has exactly five columns — id (uuid), full_name (text, NOT NULL), tier
 * (int32, NOT NULL), department (text, nullable), created_at (timestamptz).
 * The previous `name`/`role`/`color`/`is_dept_head`/`avatar_url` fields
 * never existed on this table; every one of them silently evaluated to
 * `undefined` on every request below, which is why currentUser.name always
 * fell back to the raw email address and role/color/isDeptHead/avatarUrl
 * always fell back to their hardcoded defaults regardless of who was
 * actually logged in.
 */
interface ProfileRow {
  id: string;
  full_name: string;
  tier: number;
  department: string | null;
  created_at: string;
  /**
   * DP-FIND-46: holds the STORAGE PATH ('<uid>/avatar.png'), not a URL. The
   * avatars bucket is private, so a short-lived signed URL is minted per
   * render below. The column was already selected by `select('*')` but never
   * declared here, which is why every avatar resolved to `undefined`.
   */
  avatar_url: string | null;
  emergency_contact: string | null;
}

function deriveInitials(name: string): string {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');
  return initials || '??';
}

export type DashboardSession =
  | { status: 'no-profile' }
  | { status: 'ready'; currentUser: User; tasks: Task[] };

/**
 * Session + profile + task corpus for the dashboard layout.
 *
 * Auth order is unchanged: getUser() first, then the profiles row. The
 * independent `fetchTasks()` call runs concurrently with the profile read
 * (Promise.all) so the two database round-trips no longer waterfall.
 * Avatar signing still depends on the profile path and stays after it.
 *
 * RLS, session checks, and the no-profile same-route fallback are preserved
 * exactly — this is a fetch-scheduling change only.
 */
export async function loadDashboardSession(): Promise<DashboardSession> {
  const cookieStore = cookies();
  const supabase = createServerClient(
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

  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  // .maybeSingle(), not .single(). Both return the row when exactly one is
  // visible, but they disagree on the empty case: .single() raises PGRST116
  // ("The result contains 0 rows") as a hard error, while .maybeSingle()
  // returns `data: null, error: null`. The !profile branch below is already
  // a designed, handled state — so .single() was converting a state this
  // page knows how to render into an exception-shaped error, which is what
  // made an RLS filter look like a driver fault.
  //
  // Profile and the task list do not depend on each other. Running them
  // together cuts the layout's server wait by one full database RTT.
  const [profileQuery, tasksResult] = await Promise.all([
    supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle<ProfileRow>(),
    fetchTasks(),
  ]);

  const { data: profile, error } = profileQuery;

  if (error) console.error('🚨 SUPABASE PROFILE FETCH ERROR:', error);
  if (!profile && !error) {
    // Distinguishing the two causes matters: RLS filtering and a genuinely
    // absent row are indistinguishable in the response (both are simply an
    // empty set — a policy denial is never reported as an error), and
    // assuming the latter is exactly what sent the previous investigation
    // after a "missing" row that was present the whole time.
    console.warn(
      `⚠️ No profiles row visible for ${user.id}. The session is valid, so this is ` +
      'either (a) RLS on public.profiles filtering the row out — confirm a SELECT ' +
      'policy exists, see migration 20260807120000_profiles_select_rls.sql — or ' +
      '(b) the row genuinely does not exist. Check with service_role to tell them apart: ' +
      'if service_role sees the row and this query does not, it is RLS.'
    );
  }

  if (!profile) {
    return { status: 'no-profile' };
  }

  // DP-FIND-85 — the email fallback is GONE.
  //
  // This seeded User.name for the ENTIRE app, so an empty full_name surfaced
  // the operator's raw email in the Sidebar, the profile header, assignee
  // dropdowns and every avatar tooltip. profiles.full_name is NOT NULL and,
  // as of 20260810180000, CHECK-constrained against '' and '%@%' — so the
  // fallback is unreachable for conforming rows. It is kept only as a
  // last-resort label, and it must never be an identifier.
  const name = profile.full_name?.trim() || 'Unnamed Operator';

  // DP-FIND-46 — mint the avatar's signed URL server-side, once per render.
  // Wrapped in try/catch and defaulting to undefined: an avatar is decorative,
  // and a Storage hiccup must never take down the whole authenticated page.
  let signedAvatar: string | undefined;
  if (profile.avatar_url) {
    try {
      const signed = await getSignedAvatarUrls([profile.avatar_url]);
      signedAvatar = signed[profile.avatar_url];
    } catch {
      signedAvatar = undefined;
    }
  }

  const currentUser: User = {
    id: user.id,
    name,
    role: `Tier ${profile.tier} · ${profile.department ?? 'Unassigned'}`,
    initials: deriveInitials(name),
    department: profile.department ?? 'Unassigned',
    tier: profile.tier,
    color: 'bg-zinc-500',
    email: user.email ?? '',
    // Tier 2 = Department Head per this app's established tier model (see
    // supabase/migrations/20260801140000_financial_ledger.sql's comment
    // and every tierAsString() call site) — derived from the verified
    // `tier` column instead of a phantom is_dept_head one, so this now
    // actually reflects reality instead of being permanently false.
    isDeptHead: profile.tier === 2,
    // Signed at render, never persisted. avatar_url holds a storage path; the
    // bucket is private (DP-FIND-46), so the URL is minted here with a 1-hour
    // TTL. An unsignable path yields undefined and the UI falls back to
    // initials rather than rendering a broken image.
    avatarUrl: signedAvatar,
    emergencyContact: profile.emergency_contact ?? undefined,
  };

  // fetchTasks() throws only on missing auth (already handled above via the
  // redirects); a query-level failure comes back as { error } rather than a
  // thrown exception. Treated as "no tasks" rather than crashing the whole
  // dashboard — surfacing a query error to the user isn't this task's
  // concern, and DashboardShell has no error-display path for it yet.
  const tasks: Task[] = Array.isArray(tasksResult)
    ? tasksResult.map(mapTaskRowToTask)
    : [];

  return { status: 'ready', currentUser, tasks };
}
