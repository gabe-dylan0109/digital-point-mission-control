'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { getSignedAvatarUrls } from './armory.actions';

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


/** One row of the company directory. Shaped to what ProfileModal renders. */
export interface DirectoryRow {
  id: string;
  full_name: string;
  department: string | null;
  tier: number;
  avatar_url: string | null;
}

/**
 * DP-FIND-84 — the Company Directory was EMPTY because nothing fetched it.
 *
 * lib/data.ts's selectDirectory() was a stub: `isExecutive ? [] : null`. It
 * returned a literal empty array for every executive, so the tab rendered
 * "No directory entries yet." permanently regardless of how many operators
 * existed. There was no bug in the rendering — there was simply no data path.
 *
 * Rows come from public.profiles under the CALLER'S OWN session (anon key +
 * cookies), never a service-role client, so RLS decides what is visible:
 * profiles_select_roster grants Tier 1 the full roster and everyone else
 * their own department. The directory therefore cannot show more than the
 * viewer is already entitled to see.
 *
 * NOTE ON EMAIL: public.profiles has NO email column — addresses live in
 * auth.users, reachable only with service-role privileges. Rather than widen
 * this to an admin client to populate one field, the row omits it and the UI
 * renders an em-dash. Showing nothing is correct; inventing an address is not.
 */
export async function fetchDirectory(): Promise<DirectoryRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    // Reads the MASKING VIEW, not public.profiles. The base table is now
    // own-row only, so querying it here would return a single row (yourself).
    // directory_profiles is the sanctioned company-wide surface.
    .from('directory_profiles')
    .select('id, full_name, department, tier, avatar_url')
    .order('tier', { ascending: true })
    .order('full_name', { ascending: true })
    .returns<DirectoryRow[]>();

  if (error) {
    console.error('[profile] fetchDirectory failed:', error);
    return { error: 'The directory could not be loaded.' };
  }

  // AVATAR PROP-DRILLING FIX — sign the paths before they leave the server.
  //
  // profiles.avatar_url holds a STORAGE PATH ('<uid>/avatar.png'), not a URL,
  // and the avatars bucket is private. Returning it raw meant the directory
  // rendered <img src="<uid>/avatar.png">, which the browser resolves relative
  // to the app origin, 404s, and silently falls back to initials — the same
  // defect already fixed in dm.actions for DM avatars, reproduced here because
  // this fetch was written after that fix and did not inherit it.
  const paths = data.map(r => r.avatar_url).filter((p): p is string => Boolean(p));
  if (paths.length > 0) {
    try {
      const signed = await getSignedAvatarUrls(paths);
      for (const row of data) {
        // Unsignable resolves to null, not the bare path — a path would render
        // as a broken relative image exactly as before.
        if (row.avatar_url) row.avatar_url = signed[row.avatar_url] ?? null;
      }
    } catch (err) {
      // Avatars are decorative; a signing failure must not fail the directory.
      console.error('[profile] directory avatar signing failed:', err);
      for (const row of data) row.avatar_url = null;
    }
  }

  return data;
}
