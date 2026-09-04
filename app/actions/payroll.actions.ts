'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { TRANSACTION_TYPE } from '../../lib/finance.constants';
import { DEFAULT_PAYROLL_HISTORY_LIMIT } from '../../lib/payroll.constants';
import { logForensicAuditAction } from './audit.actions';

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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RETENTION_RATE = 0.2;
const PAYROLL_LEDGER_CATEGORY = 'Payroll';

export interface PayrollAllocationInput {
  profileId: string;
  amount: number | string;
}

export interface ExecuteDistributionRunInput {
  title: string;
  totalPool: number | string;
  corporateRetention?: number | string;
  allocations: PayrollAllocationInput[];
}

export interface PayrollRunRow {
  id: string;
  title: string;
  total_distributable_pool: string;
  corporate_retention: string;
  status: 'DRAFT' | 'EXECUTED';
  created_at: string;
}

export interface PayrollHistoryLine {
  id: string;
  profileId: string;
  operatorName: string;
  amount: string;
}

export interface PayrollHistoryRun {
  id: string;
  title: string;
  totalDistributablePool: string;
  corporateRetention: string;
  status: 'DRAFT' | 'EXECUTED';
  createdAt: string;
  distributions: PayrollHistoryLine[];
  /** Optimistic ghost row — not yet confirmed by the server. */
  isPending?: boolean;
}

export interface PayrollHistoryPage {
  runs: PayrollHistoryRun[];
  hasMore: boolean;
}

export interface FetchPayrollHistoryOptions {
  limit?: number;
  offset?: number;
}

function toCents(raw: number | string | null | undefined): number | null {
  const text = typeof raw === 'number' && Number.isFinite(raw)
    ? raw.toFixed(2)
    : String(raw ?? '').trim().replace(/,/g, '').replace(/GH₵/gi, '').replace(/₵/g, '');
  if (!text) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

function centsToCanonical(cents: number): string {
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${cents < 0 ? '-' : ''}${whole}.${frac}`;
}

function todayCalendarDay(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function flattenProfileName(
  embed: { full_name: string | null } | { full_name: string | null }[] | null | undefined
): string {
  const row = Array.isArray(embed) ? embed[0] ?? null : embed ?? null;
  return row?.full_name?.trim() || 'Unknown operator';
}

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
 * Executes a Distribution Run. TIER 1 ONLY.
 *
 * Writes payroll_runs + payroll_distributions, then a settled payable on
 * public.financials for corporate_retention + actual allocations only.
 * Unallocated pool balance stays in the War Chest as retained earnings.
 * If the ledger insert fails the payroll header is deleted (CASCADE).
 */
export async function executeDistributionRun(
  data: ExecuteDistributionRunInput
): Promise<{ success: true; run: PayrollRunRow } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const tier = await getCallerTier(supabase, user.id);
  if (tier !== 1) {
    return { error: 'Only Tier 1 operators may execute a distribution run.' };
  }

  const title = data.title?.trim() ?? '';
  if (!title) return { error: 'Run title is required.' };
  if (title.length > 120) return { error: 'Run title is too long (120 characters maximum).' };

  const poolCents = toCents(data.totalPool);
  if (poolCents === null || poolCents <= 0) {
    return { error: 'Distributable pool must be a positive amount.' };
  }

  const retentionCents = Math.round(poolCents * RETENTION_RATE);
  const availableCents = poolCents - retentionCents;

  if (data.corporateRetention !== undefined && data.corporateRetention !== null && data.corporateRetention !== '') {
    const claimed = toCents(data.corporateRetention);
    if (claimed === null || claimed !== retentionCents) {
      return { error: 'Corporate retention must be exactly 20% of the pool.' };
    }
  }

  const allocations = Array.isArray(data.allocations) ? data.allocations : [];
  const seen = new Set<string>();
  let allocatedCents = 0;
  const lines: { profile_id: string; amount: string }[] = [];

  for (const row of allocations) {
    if (!row || !UUID_RE.test(row.profileId ?? '')) {
      return { error: 'Each allocation must name a valid operator.' };
    }
    if (seen.has(row.profileId)) {
      return { error: 'An operator cannot appear twice in the same run.' };
    }
    seen.add(row.profileId);

    const amountCents = toCents(row.amount);
    if (amountCents === null || amountCents < 0) {
      return { error: 'Allocation amounts must be valid non-negative numbers.' };
    }
    allocatedCents += amountCents;
    if (amountCents > 0) {
      lines.push({ profile_id: row.profileId, amount: centsToCanonical(amountCents) });
    }
  }

  if (allocatedCents > availableCents) {
    return {
      error: `Allocations cannot exceed ${centsToCanonical(availableCents)} (80% of the pool).`,
    };
  }
  if (allocatedCents <= 0 || lines.length === 0) {
    return { error: 'At least one operator must receive an allocation.' };
  }

  const ledgerOutflowCents = retentionCents + allocatedCents;

  const { data: inserted, error: runError } = await supabase
    .from('payroll_runs')
    .insert({
      title,
      total_distributable_pool: centsToCanonical(poolCents),
      corporate_retention: centsToCanonical(retentionCents),
      status: 'EXECUTED',
    })
    .select('id, title, total_distributable_pool, corporate_retention, status, created_at')
    .single<PayrollRunRow>();

  if (runError || !inserted) {
    console.error('[payroll] executeDistributionRun insert run failed:', runError);
    return { error: 'The server rejected this distribution run.' };
  }

  const { error: lineError } = await supabase
    .from('payroll_distributions')
    .insert(lines.map(line => ({ ...line, run_id: inserted.id })));

  if (lineError) {
    console.error('[payroll] executeDistributionRun insert lines failed:', lineError);
    await supabase.from('payroll_runs').delete().eq('id', inserted.id);
    return { error: 'The server rejected this distribution run.' };
  }

  const today = todayCalendarDay();
  const { error: ledgerError } = await supabase.from('financials').insert({
    transaction_type: TRANSACTION_TYPE.payable,
    entity_name: `Payroll Run: ${title}`,
    category: PAYROLL_LEDGER_CATEGORY,
    amount: centsToCanonical(ledgerOutflowCents),
    status: 'Paid',
    due_date: today,
    payment_due_date: today,
    department: null,
  });

  if (ledgerError) {
    console.error('[payroll] executeDistributionRun ledger insert failed:', ledgerError);
    await supabase.from('payroll_runs').delete().eq('id', inserted.id);
    return { error: 'The run was not recorded on the financial ledger and was rolled back.' };
  }

  void logForensicAuditAction({
    actionType: 'PAYROLL_DISTRIBUTION_EXECUTE',
    payload: {
      run_id: inserted.id,
      title,
      total_distributable_pool: centsToCanonical(poolCents),
      corporate_retention: centsToCanonical(retentionCents),
      ledger_outflow: centsToCanonical(ledgerOutflowCents),
      allocations: lines,
    },
  });

  revalidatePath('/', 'layout');
  return { success: true, run: inserted };
}

interface PayrollDistributionEmbed {
  id: string;
  amount: string | number;
  notes: string | null;
  profile_id: string;
  created_at?: string;
  profiles?: { full_name: string | null } | { full_name: string | null }[] | null;
}

interface PayrollRunEmbed extends PayrollRunRow {
  payroll_distributions?: PayrollDistributionEmbed[] | null;
}

function mapPayrollHistoryRuns(data: PayrollRunEmbed[] | null | undefined): PayrollHistoryRun[] {
  return (data ?? []).map(run => {
    const lines = Array.isArray(run.payroll_distributions) ? run.payroll_distributions : [];
    return {
      id: run.id,
      title: run.title,
      totalDistributablePool: centsToCanonical(toCents(run.total_distributable_pool) ?? 0),
      corporateRetention: centsToCanonical(toCents(run.corporate_retention) ?? 0),
      status: run.status,
      createdAt: run.created_at,
      distributions: lines.map(line => ({
        id: line.id,
        profileId: line.profile_id,
        operatorName: flattenProfileName(line.profiles),
        amount: centsToCanonical(toCents(line.amount) ?? 0),
      })),
    };
  });
}

/**
 * Historical Distribution Runs. TIER 1 ONLY.
 *
 * Paginated via limit/offset so the browser does not load the full ledger as
 * the agency scales. Default page size is DEFAULT_PAYROLL_HISTORY_LIMIT.
 */
export async function fetchPayrollHistory(
  options: FetchPayrollHistoryOptions = {}
): Promise<PayrollHistoryPage | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const tier = await getCallerTier(supabase, user.id);
  if (tier !== 1) {
    return { error: 'Only Tier 1 operators may view payroll history.' };
  }

  const limit = Math.min(Math.max(options.limit ?? DEFAULT_PAYROLL_HISTORY_LIMIT, 1), 100);
  const offset = Math.max(options.offset ?? 0, 0);

  const { data, error, count } = await supabase
    .from('payroll_runs')
    .select(`
      id,
      title,
      total_distributable_pool,
      corporate_retention,
      status,
      created_at,
      payroll_distributions (
        id,
        amount,
        notes,
        profile_id,
        created_at,
        profiles ( full_name )
      )
    `, { count: 'exact' })
    .eq('status', 'EXECUTED')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)
    .returns<PayrollRunEmbed[]>();

  if (error) {
    console.error('[payroll] fetchPayrollHistory failed:', error);
    return { error: 'Payroll history could not be loaded.' };
  }

  const runs = mapPayrollHistoryRuns(data);
  const total = count ?? runs.length;
  return {
    runs,
    hasMore: offset + runs.length < total,
  };
}
