import { cookies } from 'next/headers';
import { Suspense } from 'react';
import { createServerClient } from '@supabase/ssr';
import { redirect } from 'next/navigation';
import { loadDashboardSession } from '../../lib/load-dashboard';
import DashboardShell from '../../components/DashboardShell';
import { ModuleSkeleton } from '../../components/skeletons';
import { THEME_STORAGE_KEY } from '../../lib/theme';

/**
 * ⚠ ALREADY DYNAMIC BEFORE THIS LINE — declared for explicitness, not effect.
 *
 * This layout reads cookies() through createServerClient, and any dynamic
 * function opts a route out of static rendering automatically. `next build`
 * has reported the dashboard as `ƒ /  (Dynamic) server-rendered on demand`.
 *
 * Stated anyway so the guarantee survives a refactor: if the Supabase client
 * were ever swapped for one that does not touch cookies, this route would
 * silently become static and start serving a cached task list. This makes that
 * regression impossible rather than merely unlikely.
 */
export const dynamic = 'force-dynamic';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await loadDashboardSession();
  const initialDark = cookies().get(THEME_STORAGE_KEY)?.value !== 'light';

  if (session.status === 'no-profile') {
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

  return (
    <Suspense fallback={<ModuleSkeleton variant="pane" />}>
      <DashboardShell currentUser={session.currentUser} tasks={session.tasks} initialDark={initialDark}>
        {children}
      </DashboardShell>
    </Suspense>
  );
}
