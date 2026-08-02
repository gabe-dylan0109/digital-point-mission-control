'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup, not an action of its own. Mirrors the exact
// client-construction pattern already used in middleware.ts and
// app/actions/auth.actions.ts (cookies() is synchronous in this project's
// pinned Next.js 14, so no `await` on it).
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

interface CreateTaskInput {
  title: string;
  department: string;
  priority: string;
}

/**
 * Row shape returned from public.tasks. Declared locally (no generated
 * Supabase Database type exists in this project) so query results are
 * explicitly typed instead of `.select('*')`'s implicit `any` — this
 * project's constitution forbids implicit `any`. Column names/defaults
 * (display_id auto-generated, status defaulting to 'OPEN') are taken
 * directly from this task's own directives; none of this — including
 * whether public.tasks, its RLS policies, or these exact columns actually
 * exist yet — could be verified against the real Supabase project from
 * this codebase alone (no schema/migration files exist in this repo, and
 * this session has no database introspection access).
 */
export interface TaskRow {
  id: string;
  display_id: string;
  title: string;
  department: string;
  priority: string;
  status: string;
  created_by: string;
  created_at: string;
}

export async function createTask(
  data: CreateTaskInput
): Promise<{ success: true; task: CreateTaskInput } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // display_id and status are intentionally omitted — per this task's own
  // directive, the database auto-generates/defaults them; assigning them
  // here would fight whatever trigger/default currently owns those columns.
  const { error } = await supabase.from('tasks').insert({
    title: data.title,
    department: data.department,
    priority: data.priority,
    created_by: user.id,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath('/');
  return { success: true, task: data };
}

export async function updateTaskStatus(
  displayId: string,
  newStatus: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // Matched on display_id (the human-readable id the UI is built around,
  // e.g. "DP-001"), not the DB uuid — the frontend's Task.id already *is*
  // display_id per lib/data.ts's mapTaskRowToTask, so callers pass that
  // straight through. RLS on public.tasks is the sole enforcement point
  // for whether this particular user is allowed to update this particular
  // row — no manual ownership/department check is added here.
  const { error } = await supabase
    .from('tasks')
    .update({ status: newStatus })
    .eq('display_id', displayId);

  if (error) {
    return { error: error.message };
  }

  revalidatePath('/');
  return { success: true };
}

export async function fetchTasks(): Promise<TaskRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // CRITICAL: no .eq('department', ...) / tier-based filtering here — RLS
  // policies on public.tasks are the sole enforcement point for row
  // visibility. Adding application-tier filtering on top would be
  // redundant at best and a silent bypass risk at worst (masking a
  // misconfigured policy instead of surfacing it).
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .order('created_at', { ascending: false })
    .returns<TaskRow[]>();

  if (error) {
    return { error: error.message };
  }

  return data;
}

/**
 * Row shape returned from public.profiles for the assignee picker. Column
 * names (name/role/department, tier as an integer) match app/page.tsx's own
 * ProfileRow — the one place in this codebase that already reads this table
 * successfully for the logged-in user — except `tier` is typed here as a
 * plain `number`, matching what supabase/migrations/20260801140000_
 * financial_ledger.sql's is_finance_authorized() verifiably checks
 * (`profiles.tier IN (1, 2)`, integers) rather than app/page.tsx's own
 * `string | null` guess for that column, which that file's comment already
 * flags as unverified.
 */
export interface AssignableProfileRow {
  id: string;
  name: string | null;
  role: string | null;
  department: string | null;
}

/**
 * Replaces lib/data.ts's mock-USERS-backed selectAssignableUsers() with a
 * live public.profiles read. `taskDepartment` is the task's current
 * department (draftTask.department in TaskPanel.tsx, which can change
 * client-side as an executive edits it) — the caller's own tier is looked
 * up here from their own authenticated row, never trusted from the client,
 * since which rows a Tier 2 department head may see is a real access
 * boundary (matching selectAssignableUsers' original "hard exclusion, not
 * a UI-level disabled state" contract) and must be enforced against the
 * verified caller identity, not a client-supplied flag.
 */
export async function fetchAssignableProfiles(
  taskDepartment: string
): Promise<AssignableProfileRow[] | { error: string }> {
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

  const isCallerExecutive = callerProfile?.tier === 1;

  let query = supabase
    .from('profiles')
    .select('id, name, role, department')
    .order('name', { ascending: true });

  if (!isCallerExecutive) {
    query = query.eq('department', taskDepartment);
  }

  const { data, error } = await query.returns<AssignableProfileRow[]>();

  if (error) {
    return { error: error.message };
  }

  return data;
}
