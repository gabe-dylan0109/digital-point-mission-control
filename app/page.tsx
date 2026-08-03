import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { redirect } from 'next/navigation';
import type { User, Task } from '../lib/types';
import { mapTaskRowToTask } from '../lib/data';
import { fetchTasks } from './actions/task.actions';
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

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single<ProfileRow>();

  if (error) console.error("🚨 SUPABASE PROFILE FETCH ERROR:", error);
  if (!profile) console.log("⚠️ PROFILE IS NULL FOR USER ID:", user.id);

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
            Your session is authenticated, but no matching personnel record exists in the database.
            This typically follows a schema reset or an incomplete profile provisioning step. Clear
            your session and sign in again once the identity record has been restored.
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

  const name = profile.full_name || user.email || 'Unknown User';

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
    avatarUrl: undefined,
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

  return <DashboardShell currentUser={currentUser} tasks={tasks} />;
}
