'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { ClientDeal, ClientStage } from '../../lib/types';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup. Mirrors the client-construction pattern used by
// task.actions.ts, finance.actions.ts and profile.actions.ts.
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

const VALID_STAGES: ClientStage[] = ['NEGOTIATION', 'PENDING', 'CLOSED'];

/** Raw row shape from public.client_deals — snake_case, as PostgREST returns it. */
export interface ClientDealRow {
  id: string;
  client: string;
  deal: string;
  last_contacted: string;
  next_action: string;
  stage: ClientStage;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Read-path mapper. Every field comes from the row — no static fallbacks are
 * injected over live data. The `?? ''` guards are type narrowing for columns
 * that are NOT NULL DEFAULT '' at the database (so they cannot actually be
 * null), not substitutes for missing values.
 */
function mapRowToClientDeal(row: ClientDealRow): ClientDeal {
  return {
    id: row.id,
    client: row.client ?? '',
    deal: row.deal ?? '',
    lastContacted: row.last_contacted ?? '',
    nextAction: row.next_action ?? '',
    stage: row.stage,
    ownerId: row.owner_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function fetchClientDeals(): Promise<ClientDeal[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // No manual tier filtering — RLS (get_user_tier() = 1) is the sole
  // enforcement point for row visibility, matching this project's
  // established fetchTasks()/fetchFinancialOverview() convention.
  const { data, error } = await supabase
    .from('client_deals')
    .select('*')
    .order('created_at', { ascending: true })
    .returns<ClientDealRow[]>();

  if (error) return { error: error.message };
  return data.map(mapRowToClientDeal);
}

/**
 * Creates a blank deal row. The Executive Vault's "+ Add deal" affordance
 * appends an empty row that is then filled in via inline editing, so this
 * intentionally takes no payload — every column is NOT NULL DEFAULT '' at
 * the database precisely to make that first insert succeed.
 *
 * owner_id defaults to the creating user so a new row is never orphaned.
 */
export async function createClientDeal(): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase
    .from('client_deals')
    .insert({ owner_id: user.id });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

export interface UpdateClientDealInput {
  client?: string;
  deal?: string;
  lastContacted?: string;
  nextAction?: string;
  stage?: string;
  ownerId?: string | null;
}

/**
 * Partial update. Only keys explicitly present on the patch are written, so
 * editing one cell can never null out the others — the camelCase → snake_case
 * translation happens here, in one place, rather than at each call site
 * where a mismatched key would be silently dropped by PostgREST.
 */
export async function updateClientDeal(
  id: string,
  patch: UpdateClientDealInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  if (patch.stage !== undefined && !VALID_STAGES.includes(patch.stage as ClientStage)) {
    return { error: 'Invalid deal stage.' };
  }

  const payload: Record<string, string | null> = {};
  if ('client' in patch) payload.client = patch.client ?? '';
  if ('deal' in patch) payload.deal = patch.deal ?? '';
  if ('lastContacted' in patch) payload.last_contacted = patch.lastContacted ?? '';
  if ('nextAction' in patch) payload.next_action = patch.nextAction ?? '';
  if ('stage' in patch && patch.stage) payload.stage = patch.stage;
  // Empty string coerced to null: '' is not a valid uuid and would be
  // rejected by the owner_id foreign key.
  if ('ownerId' in patch) payload.owner_id = patch.ownerId || null;

  // PostgREST rejects an UPDATE with an empty body; returning early is
  // correct rather than issuing a no-op request.
  if (Object.keys(payload).length === 0) {
    return { success: true };
  }

  const { error } = await supabase
    .from('client_deals')
    .update(payload)
    .eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

export async function deleteClientDeal(
  id: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase.from('client_deals').delete().eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}
