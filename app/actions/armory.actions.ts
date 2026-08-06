'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { ArmoryAsset, ArmoryIcon } from '../../lib/types';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup, not an action of its own. Mirrors the exact
// client-construction pattern already used in task.actions.ts and
// finance.actions.ts (cookies() is synchronous in this project's pinned
// Next.js 14, so no `await` on it).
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
 * Row shape from public.armory_documents. Declared locally (no generated
 * Supabase Database type exists in this project) so query results are
 * explicitly typed instead of `.select('*')`'s implicit `any` — this
 * project's constitution forbids implicit `any`. Matches
 * supabase/migrations/20260803145338_armory_assets.sql column-for-column —
 * note there is no `category` or `author`/`created_by` column, unlike the
 * mock SOP_DOCUMENTS shape this replaces; both were left out of this
 * table's deliberately "strict schema" spec.
 */
export interface ArmoryDocumentRow {
  id: string;
  title: string;
  department: string;
  content: string;
  minimum_tier: number;
  created_at: string;
  updated_at: string;
}

export async function fetchArmoryDocuments(): Promise<ArmoryDocumentRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // No manual tier/department filtering here — RLS (get_user_tier() <=
  // minimum_tier, see the migration) is the sole enforcement point for row
  // visibility, matching this project's established fetchTasks()/
  // fetchFinancialOverview() convention. A Tier 3 caller simply never
  // receives rows above their clearance; there is nothing to filter
  // client-side that RLS hasn't already excluded.
  const { data, error } = await supabase
    .from('armory_documents')
    .select('*')
    .order('department', { ascending: true })
    .order('created_at', { ascending: false })
    .returns<ArmoryDocumentRow[]>();

  if (error) {
    return { error: error.message };
  }

  return data;
}


// ═════════════════════════════════════════════════════════════════════════
// ARMORY ASSETS (public.armory_assets) — the shared asset register.
//
// Distinct from armory_documents above, which backs the Knowledge Vault SOP
// wiki. Same UI surface (The Armory has two tabs), two separate tables.
// ═════════════════════════════════════════════════════════════════════════

const VALID_ICONS: ArmoryIcon[] = ['pin', 'key', 'database', 'external'];

/** Raw row shape from public.armory_assets — snake_case, as PostgREST returns it. */
export interface ArmoryAssetRow {
  id: string;
  title: string;
  subtitle: string;
  icon: ArmoryIcon;
  url: string | null;
  pinned: boolean;
  department: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Read-path mapper. Every field comes from the row — no static fallbacks are
 * injected over live data. The `?? ''` guards narrow types on NOT NULL
 * DEFAULT '' columns that cannot actually be null; `url` and `department`
 * pass their real nulls through, because null is meaningful for both
 * (no link / Tier-1 exclusive respectively).
 */
function mapRowToArmoryAsset(row: ArmoryAssetRow): ArmoryAsset {
  return {
    id: row.id,
    title: row.title ?? '',
    subtitle: row.subtitle ?? '',
    icon: row.icon,
    url: row.url,
    pinned: row.pinned,
    department: row.department,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function fetchArmoryAssets(): Promise<ArmoryAsset[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // No manual department filtering here — RLS grants read to every
  // authenticated user, and the department silo is applied in the UI by
  // selectVisibleArmoryAssets(). Filtering here as well would mask a
  // misconfigured policy rather than surface it.
  const { data, error } = await supabase
    .from('armory_assets')
    .select('*')
    .order('pinned', { ascending: false })
    .order('created_at', { ascending: true })
    .returns<ArmoryAssetRow[]>();

  if (error) return { error: error.message };
  return data.map(mapRowToArmoryAsset);
}

export interface CreateArmoryAssetInput {
  title: string;
  subtitle?: string;
  icon?: string;
  url?: string | null;
  department?: string | null;
}

export async function createArmoryAsset(
  input: CreateArmoryAssetInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const title = input.title.trim();
  if (!title) return { error: 'Asset label is required.' };

  const icon = input.icon ?? 'pin';
  if (!VALID_ICONS.includes(icon as ArmoryIcon)) {
    return { error: 'Invalid asset icon.' };
  }

  const { error } = await supabase.from('armory_assets').insert({
    title,
    subtitle: input.subtitle?.trim() ?? '',
    icon,
    // Empty string coerced to null so an untouched optional field is stored
    // as a real absence rather than as an empty link/department, which
    // selectVisibleArmoryAssets() would treat differently.
    url: input.url?.trim() || null,
    department: input.department?.trim() || null,
  });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

export interface UpdateArmoryAssetInput {
  title?: string;
  subtitle?: string;
  icon?: string;
  url?: string | null;
  pinned?: boolean;
  department?: string | null;
}

/**
 * Partial update — only keys explicitly present on the patch are written, so
 * editing one field can never blank the others.
 */
export async function updateArmoryAsset(
  id: string,
  patch: UpdateArmoryAssetInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  if (patch.icon !== undefined && !VALID_ICONS.includes(patch.icon as ArmoryIcon)) {
    return { error: 'Invalid asset icon.' };
  }

  const payload: Record<string, string | boolean | null> = {};
  if ('title' in patch) payload.title = patch.title?.trim() ?? '';
  if ('subtitle' in patch) payload.subtitle = patch.subtitle?.trim() ?? '';
  if ('icon' in patch && patch.icon) payload.icon = patch.icon;
  if ('url' in patch) payload.url = patch.url?.trim() || null;
  if ('department' in patch) payload.department = patch.department?.trim() || null;
  if ('pinned' in patch && patch.pinned !== undefined) payload.pinned = patch.pinned;

  // PostgREST rejects an UPDATE with an empty body.
  if (Object.keys(payload).length === 0) {
    return { success: true };
  }

  const { error } = await supabase
    .from('armory_assets')
    .update(payload)
    .eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

export async function deleteArmoryAsset(
  id: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase.from('armory_assets').delete().eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}
