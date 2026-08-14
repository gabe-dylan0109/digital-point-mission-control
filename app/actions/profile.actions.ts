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

  // ── AVATAR PATH VALIDATION — regression fix ─────────────────────────────
  //
  // This previously required the value to start with
  //   `${SUPABASE_URL}/storage/v1/object/public/avatars/`
  // which was correct when the bucket was PUBLIC and the client sent a
  // getPublicUrl() result.
  //
  // Wave 1 (DP-FIND-46) made the bucket private and switched the client to
  // sending the raw STORAGE PATH ('<uid>/avatar.png'). The check was not
  // updated, so it rejected every legitimate save with "Invalid avatar URL."
  // — the client and server were validating two different formats. That is
  // the reported bug, and it originated in my own Wave 1 change.
  //
  // The replacement validates the PATH shape, and does something the old
  // prefix check could not: it binds the path to the CALLER. Storage RLS
  // already restricts writes to `<uid>/…`, but nothing stopped a caller
  // POSTing another operator's path into their own profiles row and
  // displaying someone else's photo as their own.
  const avatarUrl = input.avatarUrl?.trim() || null;
  if (avatarUrl) {
    // Reject absolute URLs outright. A path is what belongs in this column;
    // an http(s) value here means either stale client code or an attempt to
    // point the app at an external image it would then fetch server-side.
    if (/^[a-z][a-z0-9+.-]*:/i.test(avatarUrl) || avatarUrl.startsWith('//')) {
      return { error: 'Invalid avatar reference.' };
    }
    // Must live under the caller's own folder — the same predicate the
    // storage policy enforces, re-asserted here for the profiles write.
    // Traversal is blocked by rejecting '..' rather than by normalising,
    // because a normaliser that gets it slightly wrong fails open.
    const expectedPrefix = `${user.id}/`;
    if (!avatarUrl.startsWith(expectedPrefix) || avatarUrl.includes('..')) {
      return { error: 'Invalid avatar reference.' };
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
  /**
   * Denormalised from auth.users by the 20260815120000 migration. Still
   * nullable: auth.users.email is itself nullable (phone-only / some OAuth
   * identities), so a row can legitimately have none and the UI renders '—'.
   */
  email: string | null;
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
 * NOTE ON EMAIL: public.profiles now carries a denormalised `email`,
 * backfilled from auth.users by migration 20260815120000 and kept current by
 * an AFTER UPDATE trigger on auth.users. This is what lets the directory show
 * addresses WITHOUT widening this action to a service-role client — auth.users
 * stays unreachable from the caller's session, exactly as before. A row whose
 * auth identity has no address still resolves to null, and the UI renders an
 * em-dash rather than inventing one.
 *
 * ⚠ Requires that migration. The column is selected from directory_profiles
 * (the view), which the migration rebuilds — without it this select fails with
 * PGRST204 and the whole directory goes dark.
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
    // directory_profiles is the sanctioned global surface.
    .from('directory_profiles')
    .select('id, full_name, department, tier, avatar_url, email')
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
