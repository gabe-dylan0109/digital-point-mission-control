'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup, not an action of its own. Mirrors the exact
// client-construction pattern already used in task.actions.ts,
// finance.actions.ts, and admin.actions.ts.
//
// PRINCIPLE OF LEAST PRIVILEGE: this builds the STANDARD server client
// (anon key + the caller's own cookie-backed session), never the
// service-role admin client. SUPABASE_SERVICE_ROLE_KEY is not imported,
// referenced, or reachable anywhere in this file — a user editing their own
// profile must go through RLS as themselves, not through an RLS bypass.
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

export interface UpdateProfileInput {
  fullName: string;
  /** Public Storage URL from the `avatars` bucket, or null to clear. */
  avatarUrl?: string | null;
  emergencyContact?: string | null;
}

/**
 * Updates the caller's own row on public.profiles.
 *
 * Takes a single object rather than positional args: `avatarUrl` and
 * `emergencyContact` are both `string | null` and adjacent, which as
 * positional parameters would silently accept being passed in the wrong
 * order — the compiler cannot catch a swap between two identically-typed
 * arguments. Named fields make that class of bug impossible.
 *
 * DEPENDS ON migration 20260806124838_profile_avatar_contact.sql. Until
 * that runs, public.profiles has neither avatar_url nor emergency_contact,
 * and PostgREST rejects the entire payload (PGRST204) — the display-name
 * save included. That failure is detected below and converted into an
 * actionable message rather than surfacing raw.
 *
 * The row is scoped two ways: .eq('id', user.id) here, and RLS on
 * public.profiles at the database. The caller's identity comes from
 * auth.getUser() (server-resolved from the session cookie), never from a
 * client-supplied id.
 */
export async function updateProfile(
  input: UpdateProfileInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const trimmed = input.fullName.trim();
  if (!trimmed) {
    return { error: 'Display name cannot be empty.' };
  }
  if (trimmed.length > 120) {
    return { error: 'Display name must be 120 characters or fewer.' };
  }

  const emergencyContact = input.emergencyContact?.trim() ?? null;
  if (emergencyContact && emergencyContact.length > 120) {
    return { error: 'Emergency contact must be 120 characters or fewer.' };
  }

  // Only ever persists a URL pointing at this project's own public Storage
  // endpoint. avatarUrl arrives from the browser (the upload handler reads
  // it from getPublicUrl), and a Server Action is a real network endpoint
  // regardless of what actually called it — without this check an arbitrary
  // attacker-chosen URL could be written into a field the app renders and
  // next/image fetches server-side.
  const avatarUrl = input.avatarUrl?.trim() || null;
  if (avatarUrl) {
    const expectedPrefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/`;
    if (!avatarUrl.startsWith(expectedPrefix)) {
      return { error: 'Invalid avatar URL.' };
    }
  }

  const { error } = await supabase
    .from('profiles')
    .update({
      full_name: trimmed,
      avatar_url: avatarUrl,
      emergency_contact: emergencyContact,
    })
    .eq('id', user.id);

  if (error) {
    // PGRST204 = "Could not find the '<col>' column ... in the schema cache".
    // Almost always means the migration hasn't been applied yet; the raw
    // message is opaque about what to actually do next.
    if (error.code === 'PGRST204') {
      return {
        error: 'Database migration required — run supabase/migrations/20260806124838_profile_avatar_contact.sql, then retry.',
      };
    }
    return { error: error.message };
  }

  revalidatePath('/');
  return { success: true };
}
