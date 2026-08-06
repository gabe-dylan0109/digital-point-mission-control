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
  /**
   * BUG FIX (due_date lifecycle): this field did not exist, so the New Task
   * form's collected due date was not merely dropped at the call site — it
   * was impossible to pass at all without a type error. public.tasks.due_date
   * is a `date` column (verified live), so the expected wire format is
   * 'YYYY-MM-DD', exactly what <input type="date"> produces.
   */
  dueDate?: string;
  /**
   * Real FK into public.profiles(id). Null/omitted means genuinely
   * unassigned — the New Task form previously collected this and discarded
   * it, exactly as it did with dueDate.
   */
  assigneeId?: string | null;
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
  /**
   * BUG FIX (due_date lifecycle): omitting this from the row type was the
   * READ-side half of the disappearing-date bug. fetchTasks() does
   * `.select('*')`, so the column was always present in the raw response —
   * it was this interface (and mapTaskRowToTask's hardcoded `undefined`)
   * that discarded it before it could reach the UI.
   */
  due_date: string | null;
  assignee_id: string | null;
}

/**
 * display_id is NOT NULL with no DB-side default/trigger generating it (the
 * prior assumption that the database auto-generated it was wrong — that's
 * what was producing the null-constraint failure on every createTask()
 * call), so it has to be computed here before insert. 'EX-' for Executive
 * Ops, 'DP-' for everything else, sequential per prefix, 3-digit
 * zero-padded (e.g. 'DP-001', 'EX-042').
 *
 * Race condition, accepted as-is: this is a read-then-increment over two
 * separate round trips, not an atomic DB sequence — two createTask() calls
 * landing concurrently with the same prefix could both read the same "last"
 * row and compute the same next number. Low-probability for this app's
 * actual write volume (single-user-at-a-time local UAT), but a real gap;
 * a Postgres sequence or trigger would close it properly and is out of
 * this task's file scope (no migration file listed).
 *
 * Ordering by display_id descending is lexicographic, not numeric — only
 * correct as long as every existing id for a prefix stays 3 digits (e.g.
 * 'DP-999' would sort before 'DP-1000' lexicographically). Matches this
 * task's own specified algorithm; not widened beyond what was asked.
 */
async function generateDisplayId(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  department: string
): Promise<string> {
  const prefix = department === 'Executive Ops' ? 'EX-' : 'DP-';

  const { data } = await supabase
    .from('tasks')
    .select('display_id')
    .ilike('display_id', `${prefix}%`)
    .order('display_id', { ascending: false })
    .limit(1)
    .returns<{ display_id: string }[]>();

  const lastId = data?.[0]?.display_id;
  const lastNumber = lastId ? parseInt(lastId.slice(prefix.length), 10) : 0;
  const nextNumber = Number.isFinite(lastNumber) ? lastNumber + 1 : 1;

  return `${prefix}${String(nextNumber).padStart(3, '0')}`;
}

export async function createTask(
  data: CreateTaskInput
): Promise<{ success: true; task: CreateTaskInput } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const displayId = await generateDisplayId(supabase, data.department);

  // status is still omitted — the column defaults to 'backlog' server-side
  // (verified directly, Schema Truth Pass 2026-08-04 — DP-DIR-004 removed
  // the TASK_ROW_STATUS_MAP translation layer that used to assume an
  // uppercase 'OPEN' default here), unlike display_id.
  const { error } = await supabase.from('tasks').insert({
    display_id: displayId,
    title: data.title,
    department: data.department,
    priority: data.priority,
    created_by: user.id,
    // Empty string coerced to null: Postgres rejects '' for a `date` column
    // with 22007 (invalid input syntax), so an untouched date picker would
    // otherwise fail the whole insert rather than simply leaving it unset.
    due_date: data.dueDate || null,
    // Empty string coerced to null for the same reason as due_date: '' is
    // not a valid uuid and would fail the FK/type check outright.
    assignee_id: data.assigneeId || null,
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

/**
 * Persists a reassignment. This action did not exist before: TaskPanel's
 * assignee dropdown wrote only to local React state via onUpdate(), so a
 * reassignment looked successful and then silently vanished on refresh —
 * the same class of phantom-write bug as the dropped due_date.
 *
 * Matched on display_id (the human-readable id the UI is built around),
 * consistent with updateTaskStatus. RLS on public.tasks remains the
 * enforcement point for whether this caller may modify this row; the
 * client-side tier checks in TaskPanel are UX, not security.
 */
export async function updateTaskAssignee(
  displayId: string,
  assigneeId: string | null
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase
    .from('tasks')
    .update({ assignee_id: assigneeId || null })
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
 * Row shape returned from public.profiles for the assignee picker. Verified
 * directly against the live schema (GET /rest/v1/ PostgREST OpenAPI
 * introspection via the service-role key, a read-only call — not another
 * guess): public.profiles has exactly five columns — id (uuid, PK),
 * full_name (text, NOT NULL), tier (int32, NOT NULL), department (text),
 * created_at (timestamptz). There is no `name` column (the earlier
 * assumption that produced "column profiles.name does not exist") and,
 * just as importantly, no `role` column at all — a second, previously
 * unnoticed mismatch that renaming name -> full_name alone would not have
 * caught, since the original select list also asked for `role`.
 */
export interface AssignableProfileRow {
  id: string;
  full_name: string;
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
    .select('id, full_name, department')
    .order('full_name', { ascending: true });

  if (!isCallerExecutive) {
    query = query.eq('department', taskDepartment);
  }

  const { data, error } = await query.returns<AssignableProfileRow[]>();

  if (error) {
    return { error: error.message };
  }

  return data;
}
