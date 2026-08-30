'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

// Not exported — a 'use server' file may only export async functions. Mirrors
// the client-construction pattern used across every other action module.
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

export type ProjectStatus = 'ACTIVE' | 'ON_HOLD' | 'COMPLETE' | 'ARCHIVED';

/** Row shape from public.projects, snake_case as PostgREST returns it. */
export interface ProjectRow {
  id: string;
  display_key: string;
  title: string;
  department: string;
  owner_id?: string | null;
  /** NULL = no budget agreed. Distinct from 0, which is a real zero allocation. */
  total_budget: number | null;
  status: ProjectStatus;
  due_date: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CreateProjectInput {
  title: string;
  department: string;
  /** Optional. Omitted/blank persists as NULL, not 0. */
  totalBudget?: number | null;
  dueDate?: string | null;
  status?: ProjectStatus;
}

const VALID_STATUS: ProjectStatus[] = ['ACTIVE', 'ON_HOLD', 'COMPLETE', 'ARCHIVED'];

/**
 * Reads the caller's tier from their OWN profile row.
 *
 * Never accepted as an argument — a tier supplied by the client would make
 * every gate below decorative. Returns null when the profile is unreadable,
 * which every caller treats as denial.
 */
async function getCallerTier(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  userId: string
): Promise<number | null> {
  const { data } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', userId)
    .maybeSingle<{ tier: number }>();
  return data?.tier ?? null;
}

/**
 * Lists projects visible to the caller.
 *
 * No manual tier/department filter: projects_select_scoped already returns
 * Tier 1 everything, and Tier 2/3 their own department plus the 'Global'
 * default. Re-filtering here would duplicate the rule and let the two drift.
 */
export async function fetchProjects(): Promise<ProjectRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('projects')
    .select('id, display_key, title, department, total_budget, status, due_date')
    .order('created_at', { ascending: true })
    .returns<ProjectRow[]>();

  if (error) {
    console.error('[projects] fetchProjects failed:', error);
    return { error: 'Projects could not be loaded.' };
  }

  return data;
}

/**
 * Creates a project. TIER 1 ONLY.
 *
 * Two independent gates, both required:
 *   • this application check, which produces a readable refusal, and
 *   • projects_insert_tier1 in the database, which is the actual boundary.
 *
 * The app check exists so a Tier 2 caller gets "only Tier 1 may authorise
 * projects" instead of an opaque RLS rejection. It is NOT the security
 * control — removing it would change the error message, not the outcome.
 */
export async function createProject(
  data: CreateProjectInput
): Promise<{ success: true; project: ProjectRow } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // Fails CLOSED: an unreadable profile yields null, which is not 1.
  const tier = await getCallerTier(supabase, user.id);
  if (tier !== 1) {
    return { error: 'Only Tier 1 operators may authorise new projects.' };
  }

  const title = data.title?.trim() ?? '';
  if (!title) return { error: 'Project title is required.' };
  if (title.length > 120) return { error: 'Project title is too long (120 characters maximum).' };

  const department = data.department?.trim() ?? '';
  if (!department) return { error: 'Department is required.' };

  const status = data.status ?? 'ACTIVE';
  if (!VALID_STATUS.includes(status)) return { error: 'Invalid project status.' };

  // Budget: absent/blank -> NULL, never 0. Coercing an unspecified budget to
  // zero would render as GH₵0.00 and read as a deliberate nil allocation.
  let totalBudget: number | null = null;
  if (data.totalBudget !== undefined && data.totalBudget !== null) {
    const n = Number(data.totalBudget);
    if (!Number.isFinite(n) || n < 0) return { error: 'Budget must be a positive amount.' };
    totalBudget = n;
  }

  const dueDate = data.dueDate?.trim() || null;
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return { error: 'Due date must be a valid calendar date (YYYY-MM-DD).' };
  }

  try {
    // display_key is NOT supplied — the column DEFAULT draws from an atomic
    // sequence. Computing it here would reintroduce the read-then-increment
    // race that tasks.display_id still has.
    const { data: inserted, error } = await supabase
      .from('projects')
      .insert({
        title,
        department,
        owner_id: user.id,
        total_budget: totalBudget,
        status,
        due_date: dueDate,
      })
      .select('*')
      .single<ProjectRow>();

    if (error) {
      console.error('[projects] createProject insert failed:', error);
      return { error: 'The server rejected this request.' };
    }

    revalidatePath('/');
    return { success: true, project: inserted };
  } catch (err) {
    console.error('[projects] createProject threw:', err);
    return { error: 'The server rejected this request.' };
  }
}
