'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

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
