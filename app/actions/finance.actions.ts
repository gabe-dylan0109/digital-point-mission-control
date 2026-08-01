'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup, not an action of its own. Mirrors the exact
// client-construction pattern already used in middleware.ts,
// app/actions/auth.actions.ts, and app/actions/task.actions.ts (cookies() is
// synchronous in this project's pinned Next.js 14, so no `await` on it).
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

type LedgerStatus = 'Paid' | 'Pending' | 'Overdue';

/**
 * Row shapes mirror supabase/migrations/20260801140000_financial_ledger.sql
 * column-for-column. Declared locally (no generated Supabase Database type
 * exists in this project) so query results are explicitly typed instead of
 * `.select('*')`'s implicit `any` — this project's constitution forbids
 * implicit `any`, same rationale as task.actions.ts's TaskRow.
 */
export interface InvoiceRow {
  id: string;
  description: string;
  client: string;
  amount: number;
  status: LedgerStatus;
  due_date: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ExpenseRow {
  id: string;
  item: string;
  vendor: string;
  amount: number;
  status: LedgerStatus;
  expense_date: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ProjectBudgetRow {
  id: string;
  project_name: string;
  total_budget: number;
  amount_spent: number;
  created_by: string | null;
  created_at: string;
}

export interface FinancialOverview {
  invoices: InvoiceRow[];
  expenses: ExpenseRow[];
  projectBudgets: ProjectBudgetRow[];
}

export interface CreateInvoiceInput {
  description: string;
  client: string;
  amount: number;
  status: LedgerStatus;
  dueDate?: string;
}

export interface CreateExpenseInput {
  item: string;
  vendor: string;
  amount: number;
  status: LedgerStatus;
  expenseDate?: string;
}

/**
 * App-level gate on top of (not instead of) the migration's RLS policies —
 * the migration's `is_finance_authorized()` already restricts SELECT/
 * INSERT/UPDATE/DELETE on these three tables to profiles.tier IN (1, 2), so
 * a rejected insert would fail at the database regardless. This check exists
 * so an unauthorized write fails fast with a clear "Unauthorized" message
 * instead of surfacing whatever raw Postgres RLS-denial error bubbles up,
 * per this task's explicit directive that both the UI and the Server
 * Actions must restrict finance writes to Tier 1/Tier 2. Unlike
 * fetchFinancialOverview's read path (which deliberately adds no
 * tier/department filtering beyond RLS, matching fetchTasks' established
 * "RLS is the sole enforcement point" convention), this is a binary
 * allow/deny gate on the action itself, not row-level filtering — the two
 * are not in tension.
 */
async function assertFinanceAuthorized(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  userId: string
): Promise<void> {
  const { data: profile } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', userId)
    .single<{ tier: number }>();

  if (!profile || (profile.tier !== 1 && profile.tier !== 2)) {
    throw new Error('Unauthorized');
  }
}

/**
 * Fires all three table reads concurrently via Promise.all rather than
 * sequential awaits — none of the three queries depends on another's
 * result, so there's no reason to pay their round-trip latencies serially.
 */
export async function fetchFinancialOverview(): Promise<FinancialOverview | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const [invoicesResult, expensesResult, budgetsResult] = await Promise.all([
    supabase.from('invoices').select('*').order('created_at', { ascending: false }).returns<InvoiceRow[]>(),
    supabase.from('expenses').select('*').order('created_at', { ascending: false }).returns<ExpenseRow[]>(),
    supabase.from('project_budgets').select('*').order('created_at', { ascending: false }).returns<ProjectBudgetRow[]>(),
  ]);

  if (invoicesResult.error) return { error: invoicesResult.error.message };
  if (expensesResult.error) return { error: expensesResult.error.message };
  if (budgetsResult.error) return { error: budgetsResult.error.message };

  return {
    invoices: invoicesResult.data,
    expenses: expensesResult.data,
    projectBudgets: budgetsResult.data,
  };
}

export async function createInvoice(
  data: CreateInvoiceInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  await assertFinanceAuthorized(supabase, user.id);

  const { error } = await supabase.from('invoices').insert({
    description: data.description,
    client: data.client,
    amount: data.amount,
    status: data.status,
    due_date: data.dueDate ?? null,
    created_by: user.id,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath('/');
  return { success: true };
}

export async function createExpense(
  data: CreateExpenseInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  await assertFinanceAuthorized(supabase, user.id);

  const { error } = await supabase.from('expenses').insert({
    item: data.item,
    vendor: data.vendor,
    amount: data.amount,
    status: data.status,
    expense_date: data.expenseDate ?? null,
    created_by: user.id,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath('/');
  return { success: true };
}
