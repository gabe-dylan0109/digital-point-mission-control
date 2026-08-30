'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { ArmoryAsset, ArmoryIcon } from '../../lib/types';
import { validateExternalUrl } from '../../lib/safe-url';

/** Avatar signed-URL lifetime, seconds (DP-FIND-46). */
const AVATAR_SIGNED_URL_TTL_SECONDS = 3600;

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
  /**
   * Who the document is ADDRESSED TO — orthogonal to minimum_tier, which is
   * the clearance needed to READ it. Added by 20260812140000.
   * Optional so the type still describes rows fetched before that migration.
   */
  audience?: 'global' | 'departmental';
  created_at: string;
  updated_at: string;
}

export async function fetchArmoryDocuments(): Promise<ArmoryDocumentRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // DP-FIND-49 — defence in depth. RLS (get_user_tier() <= minimum_tier) is
  // still the authority, but the same predicate is now ALSO applied in the
  // query so restricted rows are excluded by the database on two independent
  // grounds. If the RLS policy were ever dropped, disabled, or widened by a
  // careless migration, this .gte() still prevents Tier 2/3 documents from
  // reaching client memory.
  //
  // CEILING MODEL — the direction is counter-intuitive and worth stating:
  // LOWER tier numbers are MORE privileged, and minimum_tier is the LEAST
  // privileged tier allowed to read the row. A Tier 3 caller may see only
  // minimum_tier >= 3; Tier 1 sees everything. Hence .gte(), not .lte().
  //
  // The tier is read SERVER-SIDE from the caller's own profile row — never
  // accepted as an argument. A tier passed in by the client would make this
  // filter trivially bypassable and worse than useless.
  const { data: callerProfile, error: profileError } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', user.id)
    .maybeSingle<{ tier: number }>();

  if (profileError) return { error: profileError.message };

  // Fail CLOSED. No readable profile means the caller's clearance is unknown,
  // and an unknown clearance must not default to the most permissive value.
  if (!callerProfile) {
    return { error: 'Your clearance could not be verified, so documents were not loaded.' };
  }

  const { data, error } = await supabase
    .from('armory_documents')
    .select('*')
    .gte('minimum_tier', callerProfile.tier)
    .order('department', { ascending: true })
    .order('created_at', { ascending: false })
    .returns<ArmoryDocumentRow[]>();

  if (error) {
    return { error: error.message };
  }

  return data;
}

/**
 * Mints short-lived signed URLs for private `avatars` objects.
 *
 * DP-FIND-46: the avatars bucket is now private, so getPublicUrl() no longer
 * resolves. profiles.avatar_url stores the storage PATH ('<uid>/avatar.png'),
 * and a signed URL is minted per read — a URL cannot be persisted because it
 * expires, and a path does not.
 *
 * Batched: avatar lists (the directory, DM participants) would otherwise cost
 * one round trip per person. Values that already look like absolute http(s)
 * URLs are passed through untouched, so any legacy public URL still renders
 * rather than 404-ing through the signer.
 *
 * Returns a path -> URL map; an unsignable path is simply absent, and callers
 * fall back to initials rather than rendering a broken image.
 */
export async function getSignedAvatarUrls(
  paths: string[]
): Promise<Record<string, string>> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const out: Record<string, string> = {};
  const toSign: string[] = [];

  for (const p of paths) {
    if (!p) continue;
    if (/^https?:\/\//i.test(p)) out[p] = p;
    else if (!toSign.includes(p)) toSign.push(p);
  }

  if (toSign.length === 0) return out;

  const { data: signed, error } = await supabase.storage
    .from('avatars')
    .createSignedUrls(toSign, AVATAR_SIGNED_URL_TTL_SECONDS);

  // A signing failure degrades to initials. It must not throw and take down
  // the whole page render for a decorative element.
  if (error || !signed) return out;

  for (const entry of signed) {
    if (entry.path && entry.signedUrl && !entry.error) out[entry.path] = entry.signedUrl;
  }

  return out;
}

const SIGNABLE_BUCKETS = ['avatars', 'armory_assets', 'message_attachments', 'task_attachments'] as const;
type SignableBucket = (typeof SIGNABLE_BUCKETS)[number];

function isSignableBucket(bucket: string): bucket is SignableBucket {
  return (SIGNABLE_BUCKETS as readonly string[]).includes(bucket);
}

/**
 * Mints short-lived signed URLs for private storage objects.
 * Bucket is allow-listed so a caller cannot ask this action to sign an
 * arbitrary bucket. Unsignable paths are simply absent from the result.
 */
export async function getSignedStorageUrls(
  bucket: string,
  paths: string[]
): Promise<Record<string, string>> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  if (!isSignableBucket(bucket)) return {};

  const out: Record<string, string> = {};
  const toSign: string[] = [];

  for (const p of paths) {
    if (!p) continue;
    if (/^https?:\/\//i.test(p)) out[p] = p;
    else if (!toSign.includes(p)) toSign.push(p);
  }

  if (toSign.length === 0) return out;

  const { data: signed, error } = await supabase.storage
    .from(bucket)
    .createSignedUrls(toSign, AVATAR_SIGNED_URL_TTL_SECONDS);

  if (error || !signed) return out;

  for (const entry of signed) {
    if (entry.path && entry.signedUrl && !entry.error) out[entry.path] = entry.signedUrl;
  }

  return out;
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

  const assets = data.map(mapRowToArmoryAsset);

  // ── Signed-URL hydration ──────────────────────────────────────────────────
  // armory_assets.url holds one of two things, and they must be told apart:
  //   * an EXTERNAL link  ("https://figma.com/...") — passed through untouched
  //   * an INTERNAL path  ("<uid>/1234-brief.pdf")  — signed, 1-hour expiry
  //
  // The http(s) prefix is the discriminator. Signing an external link would
  // produce a signed URL for an object that does not exist; passing an
  // internal path through unsigned would render a dead href against a private
  // bucket. Note the check is on the ORIGINAL row value — signing happens
  // once, here, immediately before the rows cross to the client.
  // The storage path is captured alongside the asset rather than read back off
  // asset.url, because asset.url is overwritten with the signed URL below —
  // and it is typed `string | null`, so it cannot double as the non-null path.
  const internal: { asset: ArmoryAsset; path: string }[] = [];
  for (const asset of assets) {
    const raw = asset.url;
    if (typeof raw === 'string' && raw.length > 0 && !/^https?:\/\//i.test(raw)) {
      internal.push({ asset, path: raw });
    }
  }

  if (internal.length > 0) {
    // Batch call rather than one createSignedUrl() per row: this is a list
    // endpoint, and per-row signing would be a round trip per asset (N+1)
    // every time the Armory is opened. Same native Storage API, same 1-hour
    // expiry, one request.
    const { data: signed, error: signError } = await supabase.storage
      .from(ARMORY_BUCKET)
      .createSignedUrls(internal.map(entry => entry.path), ARMORY_SIGNED_URL_TTL_SECONDS);

    if (signError) return { error: `Could not sign asset URLs: ${signError.message}` };

    const byPath = new Map<string, string>();
    for (const entry of signed ?? []) {
      // Each entry carries its own per-object error; a single unsignable
      // object must not fail the whole listing.
      if (entry.path && entry.signedUrl && !entry.error) {
        byPath.set(entry.path, entry.signedUrl);
      }
    }

    for (const { asset, path } of internal) {
      // Unsignable (deleted object, revoked access) resolves to null, not to
      // the raw path. The card renders href="#" for null and degrades
      // honestly, whereas a bare path would render as a broken relative link.
      asset.url = byPath.get(path) ?? null;
    }
  }

  return assets;
}

// NOT exported. Every export from a 'use server' file becomes a
// network-callable Server Action, so Next.js rejects non-async exports
// outright — a bare `export const` here fails the build. The client mirrors
// this ceiling locally in components/Armory.tsx; both must match the bucket's
// file_size_limit in 20260807190000_provision_armory_bucket.sql.
/** Must match file_size_limit on the armory_assets bucket (25 MiB). */
const ARMORY_MAX_FILE_BYTES = 26214400;

/** Storage bucket holding Armory binaries. Private — see migration 20260807210000. */
const ARMORY_BUCKET = 'armory_assets';

/** Signed-URL lifetime, seconds. 1 hour, per the Zero-Trust doctrine. */
const ARMORY_SIGNED_URL_TTL_SECONDS = 3600;

/**
 * Must match allowed_mime_types on the armory_assets bucket
 * (migration 20260808120000_hardening_wave_1.sql). Application-layer check
 * so a stripped/empty Content-Type after the Server Action hop cannot slip
 * through as application/octet-stream (which the bucket would reject
 * opaquely) or omit a type entirely (which would bypass the allow-list).
 */
const ARMORY_ALLOWED_MIME: readonly string[] = [
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/csv',
  'application/zip', 'application/x-zip-compressed',
];

/** Extension fallback when File.type is empty after FormData serialization. */
const ARMORY_EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  zip: 'application/zip',
};

const ARMORY_MIME_REJECT =
  'That file type is not allowed. Upload a PDF, Office document, CSV, ZIP, or common image (PNG, JPEG, WebP, GIF).';

function resolveArmoryContentType(file: File, declaredMime: string): string | { error: string } {
  const fromFile = file.type.trim().toLowerCase();
  const fromClient = declaredMime.trim().toLowerCase();
  let mime = fromFile || fromClient;
  if (!mime) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    mime = ARMORY_EXT_TO_MIME[ext] ?? '';
  }
  if (!mime || !ARMORY_ALLOWED_MIME.includes(mime)) {
    return { error: ARMORY_MIME_REJECT };
  }
  return mime;
}

/**
 * createArmoryAsset — accepts FormData so a binary file can cross the Server
 * Action boundary. Next.js serializes File/Blob inside FormData natively; a
 * plain object argument cannot carry one.
 *
 * FormData contract (every key optional except `title`):
 *   title      string   required, the asset label
 *   subtitle   string   free-text metadata
 *   file       File     the binary to upload; omit for a link-only asset
 *   fileMime   string   browser MIME, used when File.type is stripped in transit
 *   url        string   used ONLY when no file is supplied
 *   department string
 *
 * TWO MODES, deliberately both retained:
 *   (a) file supplied  -> upload to Storage, store the storage PATH
 *   (b) no file        -> store the typed `url` as-is
 * Dropping mode (b) would remove the ability to register an asset that lives
 * in Figma or Notion and was never a file we host.
 */
export async function createArmoryAsset(
  formData: FormData
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  // Layer 1: identity is resolved server-side from the session cookie, never
  // from anything the client put in the payload.
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const title = (formData.get('title') as string | null)?.trim() ?? '';
  if (!title) return { error: 'Asset label is required.' };

  const subtitle = (formData.get('subtitle') as string | null)?.trim() ?? '';
  const typedUrl = (formData.get('url') as string | null)?.trim() ?? '';
  const department = (formData.get('department') as string | null)?.trim() || null;

  const iconRaw = (formData.get('icon') as string | null)?.trim() || 'pin';
  if (!VALID_ICONS.includes(iconRaw as ArmoryIcon)) {
    return { error: 'Invalid asset icon.' };
  }
  let icon = iconRaw;

  // `instanceof File` rather than a truthiness check: an empty file input
  // serializes to the STRING "" in FormData, which would otherwise pass a
  // truthy test and be handed to .upload() as a non-Blob.
  const fileEntry = formData.get('file');
  const file = fileEntry instanceof File && fileEntry.size > 0 ? fileEntry : null;

  // DP-FIND-57 — scheme allow-list on the write path. A refused URL fails
  // loudly rather than being coerced to null, so an attempt to store
  // 'javascript:…' is reported instead of silently discarded.
  const urlCheck = validateExternalUrl(typedUrl);
  if ('error' in urlCheck) return { error: urlCheck.error };

  let url: string | null = urlCheck.url;

  if (file) {
    // Checked here as well as by the bucket's file_size_limit so the operator
    // gets a readable message immediately, rather than an opaque 413 after
    // waiting for a large upload to finish streaming.
    if (file.size > ARMORY_MAX_FILE_BYTES) {
      return { error: 'File exceeds the 25 MB limit.' };
    }

    const declaredMime = (formData.get('fileMime') as string | null) ?? '';
    const mimeResult = resolveArmoryContentType(file, declaredMime);
    if (typeof mimeResult !== 'string') return mimeResult;

    // Path is namespaced per user and made unique per upload. The leading
    // folder is auth.uid() so Storage RLS can bind the object to the caller
    // (see proposed folder-scoped policies — the application layer already
    // constructs this prefix from the session, never from client input).
    // Original filename is sanitized — Storage keys are URL path segments,
    // so spaces and separators in a name like "Q3 report/final.pdf" would
    // otherwise create stray folders or an unreachable key.
    const safeName = file.name
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/_{2,}/g, '_')
      .slice(-120) || 'asset';
    const path = `${user.id}/${Date.now()}-${safeName}`;

    // Bytes, not the File object: Next.js Server Action FormData can yield a
    // File whose streaming body is already consumed or whose type is empty.
    // A Uint8Array plus an explicit Content-Type is what Storage RLS and the
    // bucket MIME allow-list actually evaluate.
    const bytes = new Uint8Array(await file.arrayBuffer());

    // upsert:false — paths are unique, and upsert:true is an UPDATE against
    // storage.objects. Combined with the current bucket-only (not folder-
    // scoped) UPDATE policy, upsert would let a colliding key overwrite
    // another operator's object. INSERT-only keeps isolation at this layer.
    const { data: uploaded, error: uploadError } = await supabase.storage
      .from(ARMORY_BUCKET)
      .upload(path, bytes, { upsert: false, contentType: mimeResult });

    if (uploadError) return { error: `Upload failed: ${uploadError.message}` };

    // The raw STORAGE PATH is persisted, not a URL. The armory_assets bucket
    // is private (migration 20260807210000), so getPublicUrl() would return a
    // link the CDN refuses to serve — storing it would bake a permanently
    // broken URL into the row. fetchArmoryAssets() mints a short-lived signed
    // URL from this path on every read instead.
    //
    // A path is also the durable representation: signed URLs expire, so
    // persisting one would rot after an hour. The path never does.
    const storedPath = uploaded?.path;
    if (!storedPath || !storedPath.startsWith(`${user.id}/`) || storedPath.includes('..')) {
      return { error: 'Upload failed: storage path was rejected.' };
    }
    url = storedPath;

    // A hosted file is a link out of the app, so it carries the 'external'
    // icon unless the caller explicitly chose another. NOTE: the file's MIME
    // type is deliberately NOT persisted — public.armory_assets has no
    // file_type column, and adding one is outside this task's "do not alter
    // the schema" constraint. The extension remains visible in the stored URL.
    if (iconRaw === 'pin') icon = 'external';
  }

  const { error } = await supabase.from('armory_assets').insert({
    title,
    subtitle,
    icon,
    // Empty string coerced to null so an untouched optional field is stored
    // as a real absence rather than as an empty link/department, which
    // selectVisibleArmoryAssets() would treat differently.
    url,
    department,
  });

  if (error) {
    // The binary is already in the bucket at this point. It is left in place
    // rather than deleted: a failed row insert is recoverable by retrying,
    // and deleting here would need a Tier 1 DELETE grant the uploader may not
    // have — the cleanup would fail silently and mask the real error.
    return { error: `Asset saved to storage but the record failed: ${error.message}` };
  }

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
  // DP-FIND-57 — the edit path is validated identically to create. Guarding
  // only the create path would leave an unvalidated write available to anyone
  // who calls this action directly.
  if ('url' in patch) {
    const urlCheck = validateExternalUrl(patch.url);
    if ('error' in urlCheck) return { error: urlCheck.error };
    payload.url = urlCheck.url;
  }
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
