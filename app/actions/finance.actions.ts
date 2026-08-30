'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { TRANSACTION_TYPE } from '../../lib/finance.constants';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup, not an action of its own.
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

/**
 * DP-FIND-09 — 'Overdue' REMOVED from the storable set.
 *
 * Lateness is a temporal FACT derived from (status = 'Pending' AND
 * payment_due_date < today), not a status someone selects. Keeping it here
 * would let a stale manual flag contradict the calendar in both directions:
 * an unpaid invoice reading 'Pending' three weeks late, or a paid one stuck
 * on 'Overdue' forever. The database CHECK added by 20260811120000 enforces
 * the same set.
 */
export type LedgerStatus = 'Paid' | 'Pending';

// isEntryOverdue() lives in lib/finance.constants.ts, NOT here.
// Every export from a 'use server' file becomes a network-callable Server
// Action, and Next.js rejects non-async exports outright — the same trap that
// broke TRANSACTION_TYPE. A pure predicate must not sit behind a round trip.


/**
 * transaction_type vocabulary for public.financials.
 *
 * The live column is plain `text` with no CHECK constraint and the table is
 * currently EMPTY (verified), so no existing data constrains these values —
 * they are established here as the canonical set. 'receivable' / 'payable'
 * is used rather than 'income' / 'expense' because it maps 1:1 onto the
 * Accounts Receivable / Accounts Payable sections the ledger UI already
 * renders. If a different vocabulary is preferred, change it here and add a
 * matching CHECK constraint — this constant is the single source of truth
 * for both the writes and the read-side split below.
 */
// MOVED to lib/finance.constants.ts and re-imported below.
//
// A 'use server' module turns EVERY export into a Server Action reference, so
// exporting this object handed client components an action proxy instead of
// the object — `TRANSACTION_TYPE.receivable` read as `undefined`, breaking the
// receivable/payable split without any error surfacing. Importing it back in
// is safe: the constraint is on what a 'use server' file EXPORTS, never on
// what it imports.
//
// The `type`/`interface` exports elsewhere in this file are legal and stay
// put — they are erased at compile time and never become actions.

/**
 * Row shapes mirror the LIVE schema, re-introspected immediately before this
 * rewrite. public.invoices and public.expenses NO LONGER EXIST — they have
 * been consolidated into public.financials, and public.project_budgets was
 * recreated with allocated_amount / spent_amount (previously total_budget /
 * amount_spent). Every field below is verified against the live table.
 */
export interface FinancialRow {
  id: string;
  transaction_type: string;
  category: string | null;
  entity_name: string;
  amount: number;
  status: LedgerStatus;
  due_date: string | null;
  /** DP-FIND-09 — settlement deadline. Drives the derived overdue state. */
  payment_due_date: string | null;
  created_at: string;
  /**
   * Canonical department slug. Required by CSV export (indirect consumer).
   * Not shown on the ledger row itself, but omitting it emptied the export
   * Department column.
   */
  department?: string | null;
}

export interface ProjectBudgetRow {
  id: string;
  project_name: string;
  allocated_amount: number;
  spent_amount: number;
  created_at: string;
}

export interface FinancialOverview {
  financials: FinancialRow[];
  projectBudgets: ProjectBudgetRow[];
}

export interface CreateFinancialEntryInput {
  transactionType: string;
  entityName: string;
  category?: string | null;
  amount: number;
  status: LedgerStatus;
  dueDate?: string;
  /** DP-FIND-09 — when settlement is due (YYYY-MM-DD). Distinct from dueDate. */
  paymentDueDate?: string;
  /**
   * DP-FIND-58 — canonical Department SLUG, or null/omitted for a
   * global entry. Drives the department-scoped SELECT policy: a NULL
   * department is Tier 1 only.
   */
  department?: string | null;
}

/** Canonical Department union — must match the CHECK constraint on the column. */
const VALID_DEPARTMENT_SLUGS = ['software', 'design', 'data', 'comms', 'executive-ops', 'unassigned'];

/**
 * App-level gate on top of (not instead of) RLS. Aligned to tier === 1 to
 * match the database policies on public.financials and
 * public.project_budgets exactly — an app gate that is LOOSER than the RLS
 * policy produces the worst failure mode: the UI accepts the action, then
 * the write silently returns zero affected rows.
 */
// Guards the id before it reaches PostgREST: a non-uuid otherwise surfaces as
// an opaque 22P02 driver error rather than an actionable message.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function assertFinanceAuthorized(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  userId: string
): Promise<void> {
  const { data: profile } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', userId)
    .single<{ tier: number }>();

  if (!profile || profile.tier !== 1) {
    throw new Error('Unauthorized');
  }
}

export async function fetchFinancialOverview(): Promise<FinancialOverview | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const financialsResult = await supabase
    .from('financials')
    .select('id, transaction_type, category, entity_name, amount, status, due_date, payment_due_date, created_at, department')
    .order('created_at', { ascending: false })
    .returns<FinancialRow[]>();

  // DP-FIND-63 — the raw PostgREST message is logged server-side and an
  // opaque message is returned. A driver error can carry table names, column
  // names, constraint names and fragments of the failing SQL; surfacing that
  // in a toast hands an attacker a free schema map and tells an operator
  // nothing they can act on.
  if (financialsResult.error) {
    console.error('[finance] fetchFinancialOverview financials:', financialsResult.error);
    return { error: 'Financial data could not be loaded. Please try again.' };
  }

  return {
    financials: financialsResult.data,
    // public.project_budgets is not consumed by any view (the ledger panel
    // reads public.projects via fetchProjects). Fetching it was a measured
    // extra round trip (~158ms on an empty table) with zero field consumers.
    projectBudgets: [],
  };
}

/**
 * Toggles a ledger entry between Pending and Paid. TIER 1 ONLY.
 *
 * assertFinanceAuthorized() THROWS on a non-Tier-1 caller — it is the same
 * gate createFinancialEntry uses, deliberately reused rather than
 * reimplemented so the read and write rules cannot drift apart. RLS on
 * public.financials is the actual boundary; this produces the readable
 * refusal.
 *
 * Only `status` is mutable here. Amounts, entities and dates are NOT
 * patchable through this path: a status flip is a routine operational act,
 * whereas changing a recorded amount is a financial correction that should
 * leave a deliberate trail, not ride along on a dropdown.
 */
export async function updateFinancialStatus(
  entryId: string,
  status: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  await assertFinanceAuthorized(supabase, user.id);

  // 'Overdue' is explicitly NOT accepted. It is DERIVED at render time from
  // status + payment_due_date (see isEntryOverdue) and has never been a
  // storable value — persisting it would freeze a computed state and the row
  // would stay "Overdue" after being paid.
  const VALID_STATUSES = ['Pending', 'Paid'];
  if (!VALID_STATUSES.includes(status)) {
    return { error: 'Invalid status. Only Pending or Paid may be recorded.' };
  }

  if (!UUID_RE.test(entryId)) {
    return { error: 'Invalid entry reference.' };
  }

  const { error } = await supabase
    .from('financials')
    .update({ status })
    .eq('id', entryId);

  if (error) {
    console.error('[finance] updateFinancialStatus failed:', error);
    return { error: 'The server rejected this request.' };
  }

  // 'layout' rather than the page segment alone, so no cached parent can
  // serve the pre-edit figure back to the ledger's totals.
  revalidatePath('/', 'layout');
  return { success: true };
}

/**
 * UAT-020 — corrects ONLY the descriptive text (`category`) on a ledger
 * entry. This is the invoice Description / expense Item shown as the row
 * title. It is the sole DESCRIPTIVE column on public.financials.
 *
 * ACCOUNTING-SENSITIVE columns are not accepted and cannot ride along:
 *   amount, transaction_type, entity_name, status, due_date,
 *   payment_due_date, department, id, created_at.
 *
 * `updated_at` is advanced by the existing BEFORE UPDATE trigger
 * `financials_set_updated_at`; this action never writes that column.
 *
 * assertFinanceAuthorized() is reused verbatim — the same Tier-1 gate
 * createFinancialEntry and updateFinancialStatus already use. RLS
 * `financials_write_tier1` already permits UPDATE for that tier; this
 * path does not widen it.
 */
export async function updateFinancialDescription(
  entryId: string,
  description: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  await assertFinanceAuthorized(supabase, user.id);

  if (!UUID_RE.test(entryId)) {
    return { error: 'Invalid entry reference.' };
  }

  // Safely extract ONLY the approved descriptive string. A non-string
  // (or extra properties smuggled on a boxed String) is ignored — this
  // action never spreads, never Object.assigns, and never forwards an
  // arbitrary payload to PostgREST.
  const category = typeof description === 'string' ? description.trim() : '';
  if (!category) {
    return { error: 'Description is required.' };
  }

  const DESCRIPTIVE_PATCH: { category: string } = { category };
  const { error } = await supabase
    .from('financials')
    .update(DESCRIPTIVE_PATCH)
    .eq('id', entryId);

  if (error) {
    console.error('[finance] updateFinancialDescription failed:', error);
    return { error: 'The server rejected this request.' };
  }

  revalidatePath('/', 'layout');
  return { success: true };
}

export async function createFinancialEntry(
  data: CreateFinancialEntryInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  await assertFinanceAuthorized(supabase, user.id);

  const validTypes: string[] = [TRANSACTION_TYPE.receivable, TRANSACTION_TYPE.payable];
  if (!validTypes.includes(data.transactionType)) {
    return { error: 'Invalid transaction type.' };
  }
  if (!data.entityName.trim()) {
    return { error: 'Entity name is required.' };
  }
  if (!Number.isFinite(data.amount) || data.amount <= 0) {
    return { error: 'Amount must be greater than 0.' };
  }

  // created_by is NOT set — public.financials has no such column (verified
  // against the live schema). Adding it would fail the whole insert with
  // PGRST204.
  // DP-FIND-58 — validated against the canonical union before the write.
  // The column carries a CHECK constraint, so an unrecognised slug would
  // surface as an opaque 23514 driver error rather than an actionable message.
  const department = data.department?.trim() || null;
  if (department !== null && !VALID_DEPARTMENT_SLUGS.includes(department)) {
    return { error: 'Invalid department.' };
  }

  const { error } = await supabase.from('financials').insert({
    transaction_type: data.transactionType,
    entity_name: data.entityName.trim(),
    category: data.category?.trim() || null,
    amount: data.amount,
    status: data.status,
    due_date: data.dueDate || null,
    payment_due_date: data.paymentDueDate || null,
    department,
  });

  if (error) {
    // DP-FIND-63 — logged in full, reported opaquely. The validation errors
    // above are DIFFERENT and stay verbatim: those describe the operator's own
    // input ("Amount must be greater than 0"), are actionable, and reveal
    // nothing about the schema. Only DATABASE rejections are masked.
    console.error('[finance] createFinancialEntry insert:', error);
    return { error: 'The server rejected this entry. Please check the values and try again.' };
  }

  revalidatePath('/');
  return { success: true };
}
