'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { TRANSACTION_TYPE } from '../../lib/finance.constants';
import { toDepartmentSlug } from '../../lib/data';
import { logSystemEvent } from './system-log.actions';
import {
  PROJECT_STATUS,
  PROJECT_CLAWBACK_CATEGORY,
  isCancellableProjectStatus,
  type ProjectStatus,
} from '../../lib/project.constants';

export type { ProjectStatus };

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

/** Creatable on insert. CANCELLED / COMPLETED are mutation outcomes, not create inputs. */
const CREATABLE_STATUS: ProjectStatus[] = [
  PROJECT_STATUS.ACTIVE,
  PROJECT_STATUS.ON_HOLD,
  PROJECT_STATUS.COMPLETE,
  PROJECT_STATUS.ARCHIVED,
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Matches financials_department_check — 'global' is not a legal ledger slug. */
const LEDGER_DEPARTMENT_SLUGS = ['software', 'design', 'data', 'comms', 'executive-ops', 'unassigned'] as const;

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

  const status = data.status ?? PROJECT_STATUS.ACTIVE;
  if (!CREATABLE_STATUS.includes(status)) return { error: 'Invalid project status.' };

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

    revalidatePath('/', 'layout');
    return { success: true, project: inserted };
  } catch (err) {
    console.error('[projects] createProject threw:', err);
    return { error: 'The server rejected this request.' };
  }
}

/**
 * Maps projects.department onto a value financials_department_check accepts.
 * 'Global' / 'global' is a project sentinel, not a ledger slug — NULL means
 * company-wide and is Tier 1 only, which is correct for a clawback.
 */
function toLedgerDepartment(projectDepartment: string): string | null {
  const slug = toDepartmentSlug(projectDepartment);
  if (slug === 'global') return null;
  return (LEDGER_DEPARTMENT_SLUGS as readonly string[]).includes(slug) ? slug : 'unassigned';
}

function todayCalendarDay(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Flight Recorder write. Isolated so a log failure never fails a cancel
 * that already committed. Same pattern as task.actions recordFlightEvent.
 */
async function recordProjectFlightEvent(
  action: 'CANCELLED_PROJECT' | 'UPDATED_PROJECT_STATUS',
  entityId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  try {
    const result = await logSystemEvent({ action, entityId, metadata });
    if ('error' in result) {
      console.error('[projects] Flight Recorder write failed:', result.error);
    }
  } catch (err) {
    console.error('[projects] Flight Recorder write failed:', err);
  }
}

/**
 * Soft-cancels a project. TIER 1 ONLY.
 *
 * Never DELETEs. Status becomes CANCELLED; tasks stay on the FK; the
 * financial ledger is adjusted only by an immutable reversing entry
 * (clawback) for any unspent budget.
 *
 * Three independent gates, all required:
 *   • this application check (readable refusal),
 *   • projects_update_tier1,
 *   • financials_write_tier1 for the clawback insert.
 *
 * public.financials has no project_id column (verified). Spent is the sum
 * of payable rows whose entity_name equals the project title — the only
 * confirmed descriptive join. Unattributable expenses do not reduce the
 * clawback.
 */
export async function cancelProject(
  projectId: string
): Promise<{ success: true; clawbackAmount: number } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const tier = await getCallerTier(supabase, user.id);
  if (tier !== 1) {
    return { error: 'Only Tier 1 operators may cancel projects.' };
  }

  if (!UUID_RE.test(projectId)) {
    return { error: 'Invalid project reference.' };
  }

  const { data: project, error: readError } = await supabase
    .from('projects')
    .select('id, display_key, title, department, total_budget, status')
    .eq('id', projectId)
    .maybeSingle<{
      id: string;
      display_key: string;
      title: string;
      department: string;
      total_budget: number | null;
      status: string;
    }>();

  if (readError) {
    console.error('[projects] cancelProject read failed:', readError);
    return { error: 'The server rejected this request.' };
  }
  if (!project) {
    return { error: 'Project not found.' };
  }

  if (project.status !== PROJECT_STATUS.CANCELLED && !isCancellableProjectStatus(project.status)) {
    return { error: 'Only active or held projects can be cancelled.' };
  }

  if (project.status !== PROJECT_STATUS.CANCELLED) {
    const { error: updateError } = await supabase
      .from('projects')
      .update({ status: PROJECT_STATUS.CANCELLED })
      .eq('id', project.id);

    if (updateError) {
      console.error('[projects] cancelProject status update failed:', updateError);
      return { error: 'The server rejected this request.' };
    }
  }

  const totalBudget = project.total_budget === null || project.total_budget === undefined
    ? 0
    : Number(project.total_budget);
  const safeBudget = Number.isFinite(totalBudget) && totalBudget > 0 ? totalBudget : 0;

  let spent = 0;
  if (safeBudget > 0) {
    const { data: payables, error: payableError } = await supabase
      .from('financials')
      .select('amount, entity_name, category, transaction_type')
      .eq('transaction_type', TRANSACTION_TYPE.payable)
      .returns<{ amount: number; entity_name: string; category: string | null; transaction_type: string }[]>();

    if (payableError) {
      console.error('[projects] cancelProject expense sum failed:', payableError);
      return { error: 'The project was cancelled but unspent funds could not be calculated.' };
    }

    spent = (payables ?? []).reduce((sum, row) => {
      if (row.entity_name.trim() !== project.title.trim()) return sum;
      const amount = Number(row.amount);
      return sum + (Number.isFinite(amount) ? amount : 0);
    }, 0);
  }

  const unspent = Math.max(0, Math.round((safeBudget - spent) * 100) / 100);
  let clawbackAmount = 0;

  if (unspent > 0) {
    const { data: existingClawback, error: clawbackReadError } = await supabase
      .from('financials')
      .select('id')
      .eq('category', PROJECT_CLAWBACK_CATEGORY)
      .eq('entity_name', project.title)
      .limit(1)
      .maybeSingle<{ id: string }>();

    if (clawbackReadError) {
      console.error('[projects] cancelProject clawback lookup failed:', clawbackReadError);
      return { error: 'The project was cancelled but the clawback could not be verified.' };
    }

    if (!existingClawback) {
      const today = todayCalendarDay();
      const { error: insertError } = await supabase.from('financials').insert({
        transaction_type: TRANSACTION_TYPE.receivable,
        entity_name: project.title,
        category: PROJECT_CLAWBACK_CATEGORY,
        amount: unspent,
        status: 'Paid',
        due_date: today,
        payment_due_date: today,
        department: toLedgerDepartment(project.department),
      });

      if (insertError) {
        console.error('[projects] cancelProject clawback insert failed:', insertError);
        return { error: 'The project was cancelled but the unspent-funds clawback could not be recorded.' };
      }
    }

    clawbackAmount = unspent;
  }

  await recordProjectFlightEvent('CANCELLED_PROJECT', project.id, {
    title: project.title,
    display_key: project.display_key,
    clawbackAmount,
  });

  revalidatePath('/', 'layout');
  return { success: true, clawbackAmount };
}

export type NonFinancialProjectStatus = 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';

const NON_FINANCIAL_STATUS: readonly NonFinancialProjectStatus[] = [
  PROJECT_STATUS.ACTIVE,
  PROJECT_STATUS.COMPLETED,
  PROJECT_STATUS.ARCHIVED,
];

/**
 * Non-financial lifecycle transition. TIER 1 ONLY.
 *
 * ACTIVE / COMPLETED / ARCHIVED only. CANCELLED is refused here so a
 * caller cannot skip the clawback path in cancelProject. This action
 * never writes public.financials.
 *
 * Gates: this tier check (readable refusal) and projects_update_tier1.
 */
export async function updateProjectStatus(
  projectId: string,
  status: NonFinancialProjectStatus
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const tier = await getCallerTier(supabase, user.id);
  if (tier !== 1) {
    return { error: 'Only Tier 1 operators may change project status.' };
  }

  if (!UUID_RE.test(projectId)) {
    return { error: 'Invalid project reference.' };
  }

  if (!(NON_FINANCIAL_STATUS as readonly string[]).includes(status)) {
    return { error: 'Invalid project status. Cancelled must use the clawback action.' };
  }

  const { data: project, error: readError } = await supabase
    .from('projects')
    .select('id, display_key, title, status')
    .eq('id', projectId)
    .maybeSingle<{ id: string; display_key: string; title: string; status: string }>();

  if (readError) {
    console.error('[projects] updateProjectStatus read failed:', readError);
    return { error: 'The server rejected this request.' };
  }
  if (!project) {
    return { error: 'Project not found.' };
  }

  const { error: updateError } = await supabase
    .from('projects')
    .update({ status })
    .eq('id', project.id);

  if (updateError) {
    console.error('[projects] updateProjectStatus update failed:', updateError);
    return { error: 'The server rejected this request.' };
  }

  await recordProjectFlightEvent('UPDATED_PROJECT_STATUS', project.id, {
    title: project.title,
    display_key: project.display_key,
    old_status: project.status,
    new_status: status,
  });

  revalidatePath('/', 'layout');
  return { success: true };
}
