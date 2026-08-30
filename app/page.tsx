/**
 * ⚠ ALREADY DYNAMIC BEFORE THIS LINE — declared for explicitness, not effect.
 *
 * This route reads cookies() through createServerClient, and any dynamic
 * function opts a route out of static rendering automatically. `next build`
 * has reported it as `ƒ /  (Dynamic) server-rendered on demand` throughout.
 *
 * Stated anyway so the guarantee survives a refactor: if the Supabase client
 * were ever swapped for one that does not touch cookies, this route would
 * silently become static and start serving a cached task list. This makes that
 * regression impossible rather than merely unlikely.
 */
export const dynamic = 'force-dynamic';

import { cookies } from 'next/headers';
import { Suspense } from 'react';
import { createServerClient } from '@supabase/ssr';
import { redirect } from 'next/navigation';
import type { User, Task } from '../lib/types';
import { mapTaskRowToTask } from '../lib/data';
import { fetchTasks } from './actions/task.actions';
import { getSignedAvatarUrls } from './actions/armory.actions';
import DashboardShell from '../components/DashboardShell';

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

// Strict async Server Component — no 'use client', no hooks. Validates the
// real Supabase session, resolves the RBAC-bearing currentUser from the
// profiles table, and hands off to DashboardShell (the client boundary) for
// everything interactive. Replaces the old mock `loggedIn` state + <LoginPage
// onLogin={...} /> gate entirely — that was a second, disconnected auth
// system fighting the real one enforced by middleware.ts, causing a
// double-login trap where a user who'd already authenticated at /login
// would land back on this page only to be shown ANOTHER, fake login screen.
export default async function Page() {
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
  // This is NOT the fix for the empty result — the fix is the SELECT policy
  // in supabase/migrations/20260807120000_profiles_select_rls.sql. Without
  // that migration applied, this still yields no profile; it just reports
  // the condition honestly instead of throwing.
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle<ProfileRow>();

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

  // No profiles row for this authenticated user (e.g. a schema reset wiped
  // public.profiles while auth.users — a separate schema — was untouched,
  // leaving a perfectly valid session with nothing to back it in the app's
  // own tables). This used to redirect('/login') here, which created a
  // structural loop with middleware.ts: middleware unconditionally sends
  // any valid session away from /login (middleware.ts's `user &&
  // pathname.startsWith('/login')` branch), with no awareness of whether a
  // profile exists — so a redirect to /login from here just bounced
  // straight back to /, forever, as an HTTP 307 loop. Rendering a
  // same-route fallback instead of redirecting means middleware never sees
  // a /login request to bounce, breaking the cycle entirely. The only way
  // out is the explicit sign-out action below, which actually invalidates
  // the session before sending the user to /login — at that point
  // middleware's redirect is correct, since there's no longer a session to
  // conflict with it.
  if (!profile) {
    // `const` + arrow function, not a `function` declaration — TypeScript
    // rejects block-scoped function declarations in strict mode (all ES
    // modules are strict by default), and this block-scoped `if` counts.
    // Next.js's inline Server Action convention (the 'use server' directive
    // as the function body's first statement) works identically either way.
    const clearStaleSession = async () => {
      'use server';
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
      await supabase.auth.signOut();
      redirect('/login');
    };

    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-4 text-center">
        <div className="max-w-md w-full border border-zinc-800 bg-zinc-900 p-8">
          <p className="text-[10px] tracking-[0.3em] uppercase text-red-500 font-bold mb-3">System Fault</p>
          <h1 className="text-2xl font-bold text-white mb-4 uppercase tracking-tight">Identity Sync Failure</h1>
          <p className="text-sm text-zinc-400 mb-8 leading-relaxed">
            Your session is authenticated, but the database returned no personnel record for it.
            Either the record is not readable under current row-level security policy, or it does
            not exist. A permission denial and a missing row look identical from here — check the
            server console, which distinguishes them. Clearing your session will not help if the
            cause is policy; that requires a database fix.
          </p>
          <form action={clearStaleSession}>
            <button
              type="submit"
              className="w-full bg-red-600 hover:bg-red-500 text-white font-bold uppercase tracking-wide py-3 text-sm transition-colors"
            >
              Clear Session
            </button>
          </form>
        </div>
      </div>
    );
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

  // User (lib/types.ts) is shared with lib/data.ts's mock USERS roster,
  // which does carry real, authored role/color/avatarUrl/isDeptHead values
  // — those fields stay on the User interface for that roster's sake, so
  // they aren't removed here either. For this one live-DB-backed
  // currentUser specifically, there's simply no column to source role,
  // color, or avatarUrl from, so each is either derived from a column that
  // does exist (role, isDeptHead) or given the same neutral fallback every
  // user already got before this fix (color, avatarUrl) — not a visible
  // regression, since those fields were always undefined pre-fix too.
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
  const tasksResult = await fetchTasks();
  const tasks: Task[] = Array.isArray(tasksResult)
    ? tasksResult.map(mapTaskRowToTask)
    : [];

  return (
    <Suspense fallback={null}>
      <DashboardShell currentUser={currentUser} tasks={tasks} />
    </Suspense>
  );
}
