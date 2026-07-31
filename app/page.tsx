import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { redirect } from 'next/navigation';
import type { User, Task } from '../lib/types';
import { mapTaskRowToTask } from '../lib/data';
import { fetchTasks } from './actions/task.actions';
import DashboardShell from '../components/DashboardShell';

/**
 * Expected shape of a `profiles` table row. Declared locally (no generated
 * Supabase Database type exists in this project yet) so `.single<ProfileRow>()`
 * below gives real field types instead of `.select('*')`'s implicit `any` —
 * this project's constitution strictly forbids implicit `any`. Column names
 * assumed snake_case per standard Postgres/Supabase convention; couldn't be
 * verified against the actual provisioned schema from this codebase alone,
 * since no migration/schema file exists here either.
 */
interface ProfileRow {
  id: string;
  name?: string | null;
  role?: string | null;
  tier?: string | null;
  department?: string | null;
  color?: string | null;
  is_dept_head?: boolean | null;
  avatar_url?: string | null;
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

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single<ProfileRow>();

  // No profiles row for this authenticated user (e.g. the table doesn't
  // exist yet, or this account was never provisioned with one) — can't
  // construct a valid RBAC-bearing currentUser without a tier/department,
  // so this is treated the same as "not authenticated" rather than
  // rendering a dashboard with guessed-at clearance.
  if (!profile) {
    redirect('/login');
  }

  const name = profile.name ?? user.email ?? 'Unknown User';

  const currentUser: User = {
    id: user.id,
    name,
    role: profile.role ?? 'Team Member',
    initials: deriveInitials(name),
    department: profile.department ?? 'Unassigned',
    tier: profile.tier ?? 'Tier 3 — Employee',
    color: profile.color ?? 'bg-zinc-500',
    email: user.email ?? '',
    isDeptHead: profile.is_dept_head ?? false,
    avatarUrl: profile.avatar_url ?? undefined,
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
