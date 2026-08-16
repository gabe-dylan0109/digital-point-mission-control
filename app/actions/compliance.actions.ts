'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { ComplianceRecord, ComplianceStatus } from '../../lib/types';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup. Mirrors the client-construction pattern used by
// task.actions.ts, finance.actions.ts, crm.actions.ts and profile.actions.ts.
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

const VALID_STATUSES: ComplianceStatus[] = ['UPCOMING', 'DUE SOON', 'COMPLIANT', 'OVERDUE'];

/** Raw row shape from public.compliance_records — snake_case, as PostgREST returns it. */
export interface ComplianceRecordRow {
  id: string;
  obligation: string;
  authority: string;
  due: string;
  amount: number | string;
  status: ComplianceStatus;
  created_at: string;
  updated_at: string;
}

/**
 * Parses the UI's free-text amount into a real number for a NUMERIC column.
 *
 * This is the single most drop-prone hop in this feature. The input is a
 * plain text field whose historical values carried a currency symbol and
 * thousands separators ('₵6,120'), and `Number('₵6,120')` is NaN — which
 * PostgREST would reject outright, failing the whole update. Everything
 * that is not a digit, minus sign or decimal point is stripped first.
 *
 * Returns null (rather than 0) when the result is not a finite number, so
 * the caller can distinguish "unparseable, reject it" from "legitimately
 * zero" instead of silently persisting a wrong figure on a financial record.
 */
function parseAmount(raw: string | number): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = raw.replace(/[^0-9.-]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Read-path mapper. Every field comes from the row — no static fallbacks are
 * injected over live data.
 *
 * `amount` is coerced with Number() because PostgREST serialises NUMERIC as
 * a STRING in JSON (to preserve arbitrary precision). Without this the UI
 * would receive '6120.00' where it expects a number, and arithmetic on it
 * would silently concatenate rather than add.
 */
function mapRowToComplianceRecord(row: ComplianceRecordRow): ComplianceRecord {
  return {
    id: row.id,
    obligation: row.obligation ?? '',
    authority: row.authority ?? '',
    due: row.due ?? '',
    amount: Number(row.amount) || 0,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function fetchComplianceRecords(): Promise<ComplianceRecord[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // No manual tier filtering — RLS (get_user_tier() = 1) is the sole
  // enforcement point for row visibility.
  const { data, error } = await supabase
    .from('compliance_records')
    .select('*')
    .order('created_at', { ascending: true })
    .returns<ComplianceRecordRow[]>();

  if (error) return { error: error.message };
  return data.map(mapRowToComplianceRecord);
}

/**
 * Creates a blank obligation row. The Vault's "+ Add obligation" affordance
 * appends an empty row filled in via inline editing, so this takes no
 * payload — every column defaults at the database precisely so this first
 * insert succeeds.
 */
export async function createComplianceRecord(): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase.from('compliance_records').insert({});

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

export interface UpdateComplianceRecordInput {
  obligation?: string;
  authority?: string;
  due?: string;
  amount?: string | number;
  status?: string;
}

/**
 * Partial update. Only keys explicitly present on the patch are written, so
 * editing one cell can never null out the others.
 */
export async function updateComplianceRecord(
  id: string,
  patch: UpdateComplianceRecordInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  if (patch.status !== undefined && !VALID_STATUSES.includes(patch.status as ComplianceStatus)) {
    return { error: 'Invalid compliance status.' };
  }

  const payload: Record<string, string | number | null> = {};
  if ('obligation' in patch) payload.obligation = patch.obligation ?? '';
  if ('authority' in patch) payload.authority = patch.authority ?? '';
  // NULL, not ''. compliance_records.due is a `date` column as of migration
  // 20260818120000, and Postgres rejects '' for a date with 22007 — so the
  // previous `?? ''` made clearing a deadline impossible. `|| null` also
  // catches a whitespace-only string, which would fail the same way.
  if ('due' in patch) payload.due = patch.due?.trim() || null;
  if ('status' in patch && patch.status) payload.status = patch.status;

  if ('amount' in patch && patch.amount !== undefined) {
    const parsed = parseAmount(patch.amount);
    if (parsed === null) {
      return { error: 'Amount must be a valid number.' };
    }
    payload.amount = parsed;
  }

  // PostgREST rejects an UPDATE with an empty body; return early rather than
  // issuing a no-op request.
  if (Object.keys(payload).length === 0) {
    return { success: true };
  }

  const { error } = await supabase
    .from('compliance_records')
    .update(payload)
    .eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

export async function deleteComplianceRecord(
  id: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase.from('compliance_records').delete().eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}
