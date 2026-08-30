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

type ParseAmountResult =
  | { ok: true; canonical: string }
  | { ok: false; error: string };

/**
 * Parses the UI's amount into a canonical numeric(12,2) DECIMAL STRING.
 *
 * Must never run through a JS Number: binary float is what dropped `.10` /
 * `.00` and is what the financial-integrity doctrine forbids. Historical
 * values carried a currency symbol and thousands separators ('₵6,120' /
 * 'GH₵1,250.50'); those are stripped, but the fractional digits are kept
 * as text and padded to exactly two places.
 *
 * More than two decimal places is REJECTED, not rounded — rounding would
 * hide a precision problem. Negatives are rejected: a statutory obligation
 * cannot be a credit.
 */
function parseAmount(raw: string | number): ParseAmountResult {
  const text = typeof raw === 'string'
    ? raw
    : (typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : '');
  const stripped = text
    .trim()
    .replace(/,/g, '')
    .replace(/GH₵/gi, '')
    .replace(/₵/g, '')
    .replace(/[^0-9.-]/g, '');
  if (!stripped || stripped === '.' || stripped === '-') {
    return { ok: false, error: 'Amount must be a valid number.' };
  }
  if (stripped.includes('-')) {
    return { ok: false, error: 'Amount cannot be negative.' };
  }
  if ((stripped.match(/\./g) ?? []).length > 1) {
    return { ok: false, error: 'Amount must be a valid number.' };
  }
  const [wholeRaw, fracRaw] = stripped.split('.');
  if (fracRaw !== undefined && fracRaw.length > 2) {
    return { ok: false, error: 'Amount must have at most two decimal places.' };
  }
  if (!/^\d*$/.test(wholeRaw) || (fracRaw !== undefined && !/^\d{0,2}$/.test(fracRaw))) {
    return { ok: false, error: 'Amount must be a valid number.' };
  }
  const whole = (wholeRaw.replace(/^0+(?=\d)/, '') || '0');
  // numeric(12,2) → 10 digits left of the decimal.
  if (whole.length > 10) {
    return { ok: false, error: 'Amount is too large.' };
  }
  const frac = (fracRaw ?? '').padEnd(2, '0');
  return { ok: true, canonical: `${whole}.${frac}` };
}

/**
 * Read-path mapper. Every field comes from the row — no static fallbacks are
 * injected over live data.
 *
 * PostgREST serialises NUMERIC as a STRING. That string is the source of
 * truth: it is canonicalised to two decimal places as text. Coercing with
 * `Number(row.amount) || 0` was the UAT-023 defect — it turned '0.10' into
 * 0.1 and '0.00' into 0, then `String(amount)` displayed those lost digits.
 */
function mapRowToComplianceRecord(row: ComplianceRecordRow): ComplianceRecord {
  const parsed = parseAmount(row.amount);
  return {
    id: row.id,
    obligation: row.obligation ?? '',
    authority: row.authority ?? '',
    due: row.due ?? '',
    amount: parsed.ok ? parsed.canonical : '0.00',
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
    if (!parsed.ok) {
      return { error: parsed.error };
    }
    // Persist the canonical decimal STRING. PostgREST accepts it for
    // numeric(12,2); a JS number would reintroduce binary float.
    payload.amount = parsed.canonical;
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
