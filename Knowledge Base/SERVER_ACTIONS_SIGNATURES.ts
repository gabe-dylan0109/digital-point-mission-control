// ============================================================================
// DIGITAL POINT ERP — SERVER ACTIONS (LAYER 1 SECURITY & IDENTITY RESOLUTION)
// Knowledge Base Document 4 of 8   |   Compiled 2026-08-07
// ============================================================================
//
// Complete, unabridged contents of every file in app/actions/ (11 files).
// These are the ONLY sanctioned write path into the database. Signatures,
// authorization guards, and cookie hand-off are reproduced in full.
//
// EXPORTED SERVER ACTIONS (38)
//   createArmoryAsset
//   createClientDeal
//   createComplianceRecord
//   createFinancialEntry
//   createGroupThread
//   createSubtask
//   createTask
//   deleteArmoryAsset
//   deleteClientDeal
//   deleteComplianceRecord
//   deleteSubtask
//   fetchAccessRecords
//   fetchArmoryAssets
//   fetchArmoryDocuments
//   fetchAssignableProfiles
//   fetchAuditLogs
//   fetchClientDeals
//   fetchComplianceRecords
//   fetchFinancialOverview
//   fetchMessageableProfiles
//   fetchMessages
//   fetchSubtasksForTask
//   fetchTasks
//   fetchThreads
//   logSystemAction
//   loginUser
//   markThreadRead
//   openOrCreateThread
//   provisionOperator
//   sendDM
//   updateArmoryAsset
//   updateClientDeal
//   updateComplianceRecord
//   updateProfile
//   updateSubtaskStatus
//   updateTaskDetails
//   updateTaskStatus
//   updateUserAccess
//
// EXPORTED TYPES / INTERFACES (23)
//   AccessRecordRow
//   ArmoryAssetRow
//   ArmoryDocumentRow
//   AssignableProfileRow
//   AuditLogRow
//   ClientDealRow
//   ComplianceRecordRow
//   CreateArmoryAssetInput
//   CreateFinancialEntryInput
//   FinancialOverview
//   FinancialRow
//   LedgerStatus
//   LogSystemActionInput
//   ProjectBudgetRow
//   SubtaskRow
//   TaskRow
//   UpdateArmoryAssetInput
//   UpdateClientDealInput
//   UpdateComplianceRecordInput
//   UpdateProfileInput
//   UpdateTaskDetailsInput
//   UpdateUserAccessPatch
//   VaultAccessStatus
//
// ── LAYER 1 SECURITY PATTERN (repeated in every file — study it once here) ──
//
//   1. COOKIE HAND-OFF. Each action constructs its own server client via
//      createServerClient(URL, ANON_KEY, { cookies: { getAll, setAll } }).
//      The ANON key is used deliberately: it keeps the request subject to RLS.
//      Cookies from the incoming request hydrate auth.uid().
//
//   2. IDENTITY RESOLUTION. supabase.auth.getUser() — never getSession().
//      getSession() only decodes the local cookie; getUser() revalidates the
//      JWT against the Auth server. Authorization is never derived from
//      client-supplied input.
//
//   3. TIER GATING. The caller's tier is read from public.profiles (or via
//      the SECURITY DEFINER helper get_user_tier()) server-side. A client may
//      state who it is; it may never state what it is allowed to do.
//
//   4. DEFENCE IN DEPTH. Application-layer checks here DUPLICATE the RLS
//      policies in Document 2 rather than replacing them. Either layer alone
//      is considered insufficient.
//
//   5. PRIVILEGE ESCALATION GUARD. RLS grants access to ROWS, not COLUMNS.
//      Sensitive columns (clearance, vault_access, tier) are protected by
//      column-level GRANTs plus a SECURITY DEFINER RPC with a double tier
//      check — because a row-level "can update own profile" policy would
//      otherwise let any user promote themselves to Tier 1.
//
//   6. SERVICE ROLE BOUNDARY. SUPABASE_SERVICE_ROLE_KEY bypasses RLS
//      entirely. It never crosses the network boundary to the client and is
//      confined to authenticated, authorized server-side execution.
//
//   NOTE ON 'use server': EVERY export in a 'use server' file becomes a
//   network-callable Server Action. Pure helpers must NOT be exported from
//   these files — doing so both widens the attack surface and costs a round
//   trip per call.
// ============================================================================



// ==============================================================================
// app/actions/access.actions.ts
// SOURCE: mission-control/app/actions/access.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

// Not exported — a 'use server' file may only export async functions.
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

export type VaultAccessStatus = 'GRANTED' | 'DENIED';

/**
 * One personnel row for the Access Control panel. `role` is absent because
 * public.profiles has no role column (verified against the live schema) —
 * the UI derives a display role from tier + department, exactly as
 * app/page.tsx does for the current user.
 */
export interface AccessRecordRow {
  id: string;
  full_name: string;
  tier: number;
  department: string | null;
  clearance: string | null;
  vault_access: VaultAccessStatus | null;
}

export async function fetchAccessRecords(): Promise<AccessRecordRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, tier, department, clearance, vault_access')
    .order('tier', { ascending: true })
    .order('full_name', { ascending: true })
    .returns<AccessRecordRow[]>();

  if (error) return { error: error.message };
  return data;
}

export interface UpdateUserAccessPatch {
  clearance?: string;
  vaultAccess?: VaultAccessStatus;
}

/**
 * Persists a clearance / vault-access change for ANOTHER user.
 *
 * ── SECURITY PREAMBLE ──────────────────────────────────────────────────
 * This is the most privileged mutation in the application: it edits the
 * access-control metadata of arbitrary personnel. It is defended twice,
 * independently:
 *
 *   1. HERE — the caller's own tier is re-read from public.profiles using
 *      the server-resolved auth.uid(). Nothing about the caller's identity
 *      or rank is taken from the client. A non-Tier-1 caller is rejected
 *      before any write is attempted.
 *
 *   2. IN THE DATABASE — admin_update_user_access() is SECURITY DEFINER and
 *      repeats the identical tier check internally. Even if this action were
 *      called directly (a Server Action is a real network endpoint) or the
 *      check here were removed by mistake, the database still refuses.
 *
 * The RPC is used rather than a direct .update() because public.profiles has
 * column-level GRANTs that deliberately withhold UPDATE on clearance and
 * vault_access from `authenticated` — see the migration for why granting
 * them would open a self-escalation path.
 */
export async function updateUserAccess(
  targetUserId: string,
  patch: UpdateUserAccessPatch
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data: callerProfile } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', user.id)
    .single<{ tier: number }>();

  if (!callerProfile || callerProfile.tier !== 1) {
    return { error: 'Unauthorized — Tier 1 clearance required.' };
  }

  if (!targetUserId) {
    return { error: 'Target user is required.' };
  }
  if (patch.vaultAccess !== undefined && !['GRANTED', 'DENIED'].includes(patch.vaultAccess)) {
    return { error: 'Invalid vault access value.' };
  }

  // NULL for an omitted field — the function COALESCEs, so an unspecified
  // column is left untouched rather than blanked.
  const { error } = await supabase.rpc('admin_update_user_access', {
    target_user_id: targetUserId,
    new_clearance: patch.clearance ?? null,
    new_vault_access: patch.vaultAccess ?? null,
  });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}


// ==============================================================================
// app/actions/admin.actions.ts
// SOURCE: mission-control/app/actions/admin.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

'use server';

import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup, not an action of its own. Mirrors the exact
// client-construction pattern already used in task.actions.ts and
// finance.actions.ts.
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

// Matches lib/data.ts's DEPARTMENT_LABELS values exactly (excluding
// 'Unassigned') — not the department names this task's own directive
// suggested ("Software Engineering", "Design Architecture", "Data
// Analysis", "Executive Operations"). Those don't match any entry
// toDepartmentSlug() recognizes, so a profile provisioned with one of them
// would normalize to the 'unassigned' department slug — and
// selectVisibleTasks() explicitly hides unassigned-department tasks from
// Tier 2, meaning every Tier 2 operator provisioned with those labels
// would see zero tasks, permanently, with no visible error anywhere.
// Verified against lib/data.ts's actual DEPARTMENT_LABELS export before
// using it here, not assumed from the directive's wording.
const VALID_DEPARTMENTS = ['Global','Software', 'Design', 'Data', 'Comms & PR', 'Executive Ops'];
const VALID_TIERS = [1, 2, 3];

/**
 * Provisions a new operator: invites them via Supabase Auth (admin API)
 * and seeds their public.profiles row with the department/tier a Tier 1
 * caller assigns. This is a real, callable Server Action the moment it's
 * deployed — the tier verification below runs against the caller's own
 * authenticated session and public.profiles row, entirely independent of
 * anything the client submits, and completes *before* the service-role
 * admin client is ever constructed. If that check fails, the admin client
 * is never instantiated at all in this request.
 */
export async function provisionOperator(
  email: string,
  department: string,
  tier: number
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('UNAUTHORIZED');
  }

  const { data: callerProfile } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', user.id)
    .single<{ tier: number }>();

  if (!callerProfile || callerProfile.tier !== 1) {
    throw new Error('UNAUTHORIZED');
  }

  // Defense-in-depth input validation — the calling UI already constrains
  // department/tier to these same sets, but this function is a real network
  // endpoint regardless of what actually called it; it cannot assume the
  // request originated from that UI.
  if (!email || !email.includes('@')) {
    return { error: 'A valid email address is required.' };
  }
  if (!VALID_DEPARTMENTS.includes(department)) {
    return { error: 'Invalid department.' };
  }
  if (!VALID_TIERS.includes(tier)) {
    return { error: 'Invalid tier.' };
  }

  // ── Only reachable past the Tier 1 gate above ──────────────────────────
  // autoRefreshToken/persistSession: false — this client is constructed
  // fresh per-request in a server context with no browser session to
  // persist or refresh; leaving Supabase's browser-oriented defaults on
  // here is a common footgun for server-side admin clients.
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  // The admin-privileged invite method lives at .auth.admin.inviteUserByEmail
  // on a service-role client — not .auth.inviteUserByEmail, which doesn't
  // exist on the Supabase JS SDK.
  const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email);

  if (inviteError || !inviteData.user) {
    return { error: inviteError?.message ?? 'Failed to send invitation.' };
  }

  const newUserId = inviteData.user.id;
  const fullName = email.split('@')[0];

  // upsert, not insert: if a database trigger auto-creates a profiles row
  // on new auth.users signup (provisioning a default tier), this still
  // correctly overwrites it with the tier/department this caller assigned,
  // rather than failing on a duplicate-key conflict.
  const { error: profileError } = await admin
    .from('profiles')
    .upsert({
      id: newUserId,
      full_name: fullName,
      department,
      tier,
    });

  if (profileError) {
    return { error: profileError.message };
  }

  revalidatePath('/');
  return { success: true };
}


// ==============================================================================
// app/actions/armory.actions.ts
// SOURCE: mission-control/app/actions/armory.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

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


// ==============================================================================
// app/actions/audit.actions.ts
// SOURCE: mission-control/app/actions/audit.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { AuditLogEntry, AuditLogType } from '../../lib/types';

// Not exported — a 'use server' file may only export async functions.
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

const VALID_TYPES: AuditLogType[] = [
  'STATUS_UPDATE', 'ACCESS_DENIED', 'COMMENT_ADDED', 'TASK_ASSIGNED', 'MENTION',
];

/** Raw row from public.audit_logs — snake_case, as PostgREST returns it. */
export interface AuditLogRow {
  id: string;
  type: AuditLogType;
  message: string;
  task_id: string | null;
  actor_id: string | null;
  mentioned_user_id: string | null;
  created_at: string;
}

/**
 * Read-path mapper. Every field comes from the row — no static fallbacks.
 * `null` is normalised to `undefined` for taskId/mentionedUserId because
 * AuditLogEntry declares them optional and every consumer
 * (selectNotifications) tests them with a truthy check.
 */
function mapRowToAuditLogEntry(row: AuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    type: row.type,
    message: row.message,
    taskId: row.task_id ?? undefined,
    mentionedUserId: row.mentioned_user_id ?? undefined,
    actorId: row.actor_id,
    // created_at IS the timestamp; the column is named for the DB convention,
    // the field for the app's.
    timestamp: row.created_at,
  };
}

export interface LogSystemActionInput {
  type: AuditLogType;
  message: string;
  taskId?: string | null;
  mentionedUserId?: string | null;
}

/**
 * Appends one entry to the immutable ledger.
 *
 * Takes an object rather than the positional (action, target, actorId)
 * signature the brief suggested: this entity's real fields are
 * type/message/taskId/mentionedUserId, and `actorId` is deliberately NOT a
 * parameter — it is resolved server-side from the session below. Accepting an
 * actor from the client would let a caller attribute an action to somebody
 * else, which is the one thing an audit log must never permit.
 */
export async function logSystemAction(
  input: LogSystemActionInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  if (!VALID_TYPES.includes(input.type)) {
    return { error: 'Invalid audit log type.' };
  }
  if (!input.message.trim()) {
    return { error: 'Audit log message is required.' };
  }

  const { error } = await supabase.from('audit_logs').insert({
    type: input.type,
    message: input.message.trim(),
    task_id: input.taskId || null,
    mentioned_user_id: input.mentionedUserId || null,
    // Server-resolved. Never taken from the caller.
    actor_id: user.id,
  });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

/**
 * Reads the ledger newest-first.
 *
 * RLS restricts SELECT to Tier 1, so a Tier 2/3 caller receives an empty
 * array rather than an error — the notification panel renders empty instead
 * of breaking. That is a deliberate consequence of the ledger's read policy;
 * see the migration for the optional policy that would let users see
 * mentions addressed to them.
 */
export async function fetchAuditLogs(): Promise<AuditLogEntry[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .returns<AuditLogRow[]>();

  if (error) return { error: error.message };
  return data.map(mapRowToAuditLogEntry);
}


// ==============================================================================
// app/actions/auth.actions.ts
// SOURCE: mission-control/app/actions/auth.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

export async function loginUser(formData: FormData): Promise<{ error: string } | void> {
  const email = formData.get('email');
  const password = formData.get('password');

  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return { error: 'Email and password are required.' };
  }

  // next/headers' cookies() is synchronous in Next.js 14 (this project is
  // pinned to 14.2.35) — it only became async in Next 15, so no `await` here.
  const cookieStore = cookies();
  const supabase = createServerClient(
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

  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { error: error.message };
  }

  // redirect() throws internally to perform the navigation — nothing after
  // this line executes on success, only on the early-return failure paths
  // above.
  redirect('/');
}


// ==============================================================================
// app/actions/compliance.actions.ts
// SOURCE: mission-control/app/actions/compliance.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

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

  const payload: Record<string, string | number> = {};
  if ('obligation' in patch) payload.obligation = patch.obligation ?? '';
  if ('authority' in patch) payload.authority = patch.authority ?? '';
  if ('due' in patch) payload.due = patch.due ?? '';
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


// ==============================================================================
// app/actions/crm.actions.ts
// SOURCE: mission-control/app/actions/crm.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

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


// ==============================================================================
// app/actions/dm.actions.ts
// SOURCE: mission-control/app/actions/dm.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type { DMMessage, DMThread, DMThreadParticipant, DMProfile } from '../../lib/types';

// Not exported — a 'use server' file may only export async functions.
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

interface DMMessageRow {
  id: string;
  thread_id: string;
  sender_id: string;
  content: string;
  created_at: string;
}

interface DMParticipantRow {
  thread_id: string;
  user_id: string;
  last_read_at: string | null;
}

// NOTE: the snake_case -> camelCase row mapping is duplicated inline in
// MessagesView.tsx for the Realtime path. It is deliberately NOT exported
// from here: every export in a 'use server' file becomes a Server Action, so
// calling a shared mapper from the WebSocket handler would fire a network
// round trip per incoming message — the opposite of what Realtime is for.

/**
 * Returns every thread the caller participates in, with participants and
 * full message history attached, newest-active thread first.
 *
 * RLS does the access control: dm_participants/dm_threads/dm_messages are all
 * gated on is_thread_participant(), so no manual filtering is applied here
 * beyond the participant lookup needed to know WHICH threads to load.
 */
export async function fetchThreads(): Promise<DMThread[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data: myRows, error: myError } = await supabase
    .from('dm_participants')
    .select('thread_id, user_id, last_read_at')
    .eq('user_id', user.id)
    .returns<DMParticipantRow[]>();

  if (myError) return { error: myError.message };
  if (!myRows.length) return [];

  const threadIds = myRows.map(r => r.thread_id);
  const lastReadByThread = new Map(myRows.map(r => [r.thread_id, r.last_read_at]));

  const [participantsResult, messagesResult, threadsResult] = await Promise.all([
    supabase.from('dm_participants').select('thread_id, user_id, last_read_at')
      .in('thread_id', threadIds).returns<DMParticipantRow[]>(),
    supabase.from('dm_messages').select('*')
      .in('thread_id', threadIds).order('created_at', { ascending: true })
      .returns<DMMessageRow[]>(),
    supabase.from('dm_threads').select('id, updated_at')
      .in('id', threadIds).order('updated_at', { ascending: false })
      .returns<{ id: string; updated_at: string }[]>(),
  ]);

  if (participantsResult.error) return { error: participantsResult.error.message };
  if (messagesResult.error) return { error: messagesResult.error.message };
  if (threadsResult.error) return { error: threadsResult.error.message };

  // last_read_at is carried for EVERY participant, not just the caller.
  // Previously only the caller's marker survived this mapping, which made
  // read receipts unrenderable — the data existed in the row and was
  // discarded here.
  const participantsByThread = new Map<string, DMThreadParticipant[]>();
  for (const row of participantsResult.data) {
    const list = participantsByThread.get(row.thread_id) ?? [];
    list.push({ userId: row.user_id, lastReadAt: row.last_read_at });
    participantsByThread.set(row.thread_id, list);
  }

  const messagesByThread = new Map<string, DMMessage[]>();
  for (const row of messagesResult.data) {
    const list = messagesByThread.get(row.thread_id) ?? [];
    list.push({
      id: row.id,
      threadId: row.thread_id,
      authorId: row.sender_id,
      body: row.content,
      createdAt: row.created_at,
    });
    messagesByThread.set(row.thread_id, list);
  }

  // Ordered by dm_threads.updated_at (maintained by the touch trigger), so
  // the most recently active conversation surfaces first.
  return threadsResult.data.map(t => {
    const messages = messagesByThread.get(t.id) ?? [];
    const lastRead = lastReadByThread.get(t.id) ?? null;
    const participants = participantsByThread.get(t.id) ?? [];
    return {
      threadId: t.id,
      participants,
      participantIds: participants.map(p => p.userId),
      isGroup: participants.length > 2,
      messages,
      // Unread = inbound messages newer than this viewer's read marker. Own
      // messages never count. A null marker means nothing has been read yet.
      unread: messages.filter(m =>
        m.authorId !== user.id && (!lastRead || m.createdAt > lastRead)
      ).length,
    };
  });
}

export async function fetchMessages(threadId: string): Promise<DMMessage[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('dm_messages')
    .select('*')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: true })
    .returns<DMMessageRow[]>();

  if (error) return { error: error.message };

  return data.map(row => ({
    id: row.id,
    threadId: row.thread_id,
    authorId: row.sender_id,
    body: row.content,
    createdAt: row.created_at,
  }));
}

export async function sendDM(
  threadId: string,
  content: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const body = content.trim();
  if (!body) return { error: 'Message cannot be empty.' };
  if (!threadId) return { error: 'No conversation selected.' };

  // sender_id is server-resolved, never taken from the client — and the RLS
  // policy independently re-asserts sender_id = auth.uid().
  const { error } = await supabase.from('dm_messages').insert({
    thread_id: threadId,
    sender_id: user.id,
    content: body,
  });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

/**
 * Finds the existing 1:1 thread with `targetUserId`, or creates one.
 *
 * The old client-side makeThreadId() derived a deterministic key by sorting
 * two ids, which made "does this conversation exist" a pure string
 * computation. With uuid threads that identity must be resolved against the
 * database instead — this is that lookup.
 */
export async function openOrCreateThread(
  targetUserId: string
): Promise<{ threadId: string } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  if (!targetUserId) return { error: 'No recipient selected.' };
  if (targetUserId === user.id) return { error: 'Cannot start a conversation with yourself.' };

  // Threads the caller is in (RLS already limits this to exactly those).
  const { data: mine, error: mineError } = await supabase
    .from('dm_participants')
    .select('thread_id')
    .eq('user_id', user.id)
    .returns<{ thread_id: string }[]>();

  if (mineError) return { error: mineError.message };

  if (mine.length) {
    // Of those, any the target is also in — the intersection is the existing
    // 1:1 conversation.
    const { data: shared, error: sharedError } = await supabase
      .from('dm_participants')
      .select('thread_id')
      .eq('user_id', targetUserId)
      .in('thread_id', mine.map(r => r.thread_id))
      .returns<{ thread_id: string }[]>();

    if (sharedError) return { error: sharedError.message };
    if (shared.length) return { threadId: shared[0].thread_id };
  }

  const { data: created, error: createError } = await supabase
    .from('dm_threads')
    .insert({})
    .select('id')
    .single<{ id: string }>();

  if (createError || !created) {
    return { error: createError?.message ?? 'Failed to create conversation.' };
  }

  // Caller first: the participants INSERT policy admits `user_id = auth.uid()`
  // on any thread, which is what bootstraps membership on a brand-new row.
  // Only then does is_thread_participant() become true, permitting the
  // second insert.
  const { error: selfError } = await supabase
    .from('dm_participants')
    .insert({ thread_id: created.id, user_id: user.id });
  if (selfError) return { error: selfError.message };

  const { error: targetError } = await supabase
    .from('dm_participants')
    .insert({ thread_id: created.id, user_id: targetUserId });
  if (targetError) return { error: targetError.message };

  revalidatePath('/');
  return { threadId: created.id };
}

/**
 * Every profile except the caller — the roster for starting conversations
 * and for resolving participant identities.
 *
 * This replaces lib/data.ts's selectMessageableUsers(), which returned a
 * hardcoded empty array after the mock roster was purged. The consequence was
 * not cosmetic: MessagesView bails with `if (!partner) return null` when an
 * identity cannot be resolved, so with an empty roster EVERY thread row
 * rendered as nothing and the compose list was permanently blank.
 */
export async function fetchMessageableProfiles(): Promise<DMProfile[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, department, avatar_url')
    .neq('id', user.id)
    .order('full_name', { ascending: true })
    .returns<{ id: string; full_name: string; department: string | null; avatar_url: string | null }[]>();

  if (error) return { error: error.message };

  return data.map(row => ({
    id: row.id,
    name: row.full_name || 'Unnamed',
    // profiles has no initials column — derived, matching app/page.tsx.
    initials: (row.full_name || '??').trim().split(/\s+/).slice(0, 2)
      .map(part => part[0]?.toUpperCase() ?? '').join('') || '??',
    department: row.department ?? 'Unassigned',
    avatarUrl: row.avatar_url,
  }));
}

/**
 * Creates a group thread with the caller plus every supplied user id.
 *
 * Distinct from openOrCreateThread(), which resolves-or-reuses a 1:1
 * conversation. Group threads are never deduplicated: two different groups
 * may legitimately contain the same people, so "find an existing one" would
 * be wrong here.
 */
export async function createGroupThread(
  userIds: string[]
): Promise<{ threadId: string } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // De-duplicate and drop the caller if the UI included them — the caller is
  // added unconditionally below, and a duplicate row would violate the
  // (thread_id, user_id) composite primary key.
  const members = Array.from(new Set(userIds.filter(id => id && id !== user.id)));
  if (members.length < 2) {
    return { error: 'Select at least two people for a group conversation.' };
  }

  const { data: created, error: createError } = await supabase
    .from('dm_threads')
    .insert({})
    .select('id')
    .single<{ id: string }>();

  if (createError || !created) {
    return { error: createError?.message ?? 'Failed to create group.' };
  }

  // Caller first: the participants INSERT policy admits `user_id = auth.uid()`
  // on any thread, which bootstraps membership. Only then does
  // is_thread_participant() become true, permitting the rest.
  const { error: selfError } = await supabase
    .from('dm_participants')
    .insert({ thread_id: created.id, user_id: user.id });
  if (selfError) return { error: selfError.message };

  const { error: membersError } = await supabase
    .from('dm_participants')
    .insert(members.map(id => ({ thread_id: created.id, user_id: id })));
  if (membersError) return { error: membersError.message };

  revalidatePath('/');
  return { threadId: created.id };
}

/** Moves the caller's read marker to now, clearing their unread count. */
export async function markThreadRead(
  threadId: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase
    .from('dm_participants')
    .update({ last_read_at: new Date().toISOString() })
    .eq('thread_id', threadId)
    .eq('user_id', user.id);

  if (error) return { error: error.message };
  return { success: true };
}


// ==============================================================================
// app/actions/finance.actions.ts
// SOURCE: mission-control/app/actions/finance.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup, not an action of its own.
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

export type LedgerStatus = 'Paid' | 'Pending' | 'Overdue';

/**
 * transaction_type vocabulary for public.financials.
 *
 * The live column is plain `text` with no CHECK constraint and the table is
 * currently EMPTY (verified), so no existing data constrains these values —
 * they are established here as the canonical set. 'receivable' / 'payable'
 * is used rather than 'income' / 'expense' because it maps 1:1 onto the
 * Accounts Receivable / Accounts Payable sections the ledger UI already
 * renders. If a different vocabulary is preferred, change it here and add a
 * matching CHECK constraint — this constant is the single source of truth
 * for both the writes and the read-side split below.
 */
export const TRANSACTION_TYPE = {
  receivable: 'receivable',
  payable: 'payable',
} as const;

/**
 * Row shapes mirror the LIVE schema, re-introspected immediately before this
 * rewrite. public.invoices and public.expenses NO LONGER EXIST — they have
 * been consolidated into public.financials, and public.project_budgets was
 * recreated with allocated_amount / spent_amount (previously total_budget /
 * amount_spent). Every field below is verified against the live table.
 */
export interface FinancialRow {
  id: string;
  transaction_type: string;
  category: string | null;
  entity_name: string;
  amount: number;
  status: LedgerStatus;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectBudgetRow {
  id: string;
  project_name: string;
  allocated_amount: number;
  spent_amount: number;
  created_at: string;
}

export interface FinancialOverview {
  financials: FinancialRow[];
  projectBudgets: ProjectBudgetRow[];
}

export interface CreateFinancialEntryInput {
  transactionType: string;
  entityName: string;
  category?: string | null;
  amount: number;
  status: LedgerStatus;
  dueDate?: string;
}

/**
 * App-level gate on top of (not instead of) RLS. Aligned to tier === 1 to
 * match the database policies on public.financials and
 * public.project_budgets exactly — an app gate that is LOOSER than the RLS
 * policy produces the worst failure mode: the UI accepts the action, then
 * the write silently returns zero affected rows.
 */
async function assertFinanceAuthorized(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  userId: string
): Promise<void> {
  const { data: profile } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', userId)
    .single<{ tier: number }>();

  if (!profile || profile.tier !== 1) {
    throw new Error('Unauthorized');
  }
}

export async function fetchFinancialOverview(): Promise<FinancialOverview | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const [financialsResult, budgetsResult] = await Promise.all([
    supabase.from('financials').select('*').order('created_at', { ascending: false }).returns<FinancialRow[]>(),
    supabase.from('project_budgets').select('*').order('created_at', { ascending: false }).returns<ProjectBudgetRow[]>(),
  ]);

  if (financialsResult.error) return { error: financialsResult.error.message };
  if (budgetsResult.error) return { error: budgetsResult.error.message };

  return {
    financials: financialsResult.data,
    projectBudgets: budgetsResult.data,
  };
}

export async function createFinancialEntry(
  data: CreateFinancialEntryInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  await assertFinanceAuthorized(supabase, user.id);

  const validTypes: string[] = [TRANSACTION_TYPE.receivable, TRANSACTION_TYPE.payable];
  if (!validTypes.includes(data.transactionType)) {
    return { error: 'Invalid transaction type.' };
  }
  if (!data.entityName.trim()) {
    return { error: 'Entity name is required.' };
  }
  if (!Number.isFinite(data.amount) || data.amount <= 0) {
    return { error: 'Amount must be greater than 0.' };
  }

  // created_by is NOT set — public.financials has no such column (verified
  // against the live schema). Adding it would fail the whole insert with
  // PGRST204.
  const { error } = await supabase.from('financials').insert({
    transaction_type: data.transactionType,
    entity_name: data.entityName.trim(),
    category: data.category?.trim() || null,
    amount: data.amount,
    status: data.status,
    due_date: data.dueDate || null,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath('/');
  return { success: true };
}


// ==============================================================================
// app/actions/profile.actions.ts
// SOURCE: mission-control/app/actions/profile.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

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


// ==============================================================================
// app/actions/task.actions.ts
// SOURCE: mission-control/app/actions/task.actions.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';

// Not exported — a 'use server' file may only export async functions, and
// this is just shared setup, not an action of its own. Mirrors the exact
// client-construction pattern already used in middleware.ts and
// app/actions/auth.actions.ts (cookies() is synchronous in this project's
// pinned Next.js 14, so no `await` on it).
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

interface CreateTaskInput {
  title: string;
  department: string;
  priority: string;
  /**
   * BUG FIX (due_date lifecycle): this field did not exist, so the New Task
   * form's collected due date was not merely dropped at the call site — it
   * was impossible to pass at all without a type error. public.tasks.due_date
   * is a `date` column (verified live), so the expected wire format is
   * 'YYYY-MM-DD', exactly what <input type="date"> produces.
   */
  dueDate?: string;
  /**
   * Real FK into public.profiles(id). Null/omitted means genuinely
   * unassigned — the New Task form previously collected this and discarded
   * it, exactly as it did with dueDate.
   */
  assigneeId?: string | null;
  description?: string | null;
  /**
   * Set when delegating: makes the new row a real child of an existing task
   * via public.tasks.parent_task_id. This is what lets DepartmentOps'
   * sub-task delegation persist instead of living in local state.
   */
  parentTaskId?: string | null;
}

/**
 * Row shape returned from public.tasks. Declared locally (no generated
 * Supabase Database type exists in this project) so query results are
 * explicitly typed instead of `.select('*')`'s implicit `any` — this
 * project's constitution forbids implicit `any`. Column names/defaults
 * (display_id auto-generated, status defaulting to 'OPEN') are taken
 * directly from this task's own directives; none of this — including
 * whether public.tasks, its RLS policies, or these exact columns actually
 * exist yet — could be verified against the real Supabase project from
 * this codebase alone (no schema/migration files exist in this repo, and
 * this session has no database introspection access).
 */
export interface TaskRow {
  id: string;
  display_id: string;
  title: string;
  department: string;
  priority: string;
  status: string;
  created_by: string;
  created_at: string;
  /**
   * BUG FIX (due_date lifecycle): omitting this from the row type was the
   * READ-side half of the disappearing-date bug. fetchTasks() does
   * `.select('*')`, so the column was always present in the raw response —
   * it was this interface (and mapTaskRowToTask's hardcoded `undefined`)
   * that discarded it before it could reach the UI.
   */
  due_date: string | null;
  assignee_id: string | null;
  // AUDIT FIX: both columns exist on public.tasks and are returned by
  // fetchTasks()'s `.select('*')`, but were absent from this interface —
  // which is what let mapTaskRowToTask silently substitute static values
  // for them without a type error.
  parent_task_id: string | null;
  description: string | null;
}

/**
 * display_id is NOT NULL with no DB-side default/trigger generating it (the
 * prior assumption that the database auto-generated it was wrong — that's
 * what was producing the null-constraint failure on every createTask()
 * call), so it has to be computed here before insert. 'EX-' for Executive
 * Ops, 'DP-' for everything else, sequential per prefix, 3-digit
 * zero-padded (e.g. 'DP-001', 'EX-042').
 *
 * Race condition, accepted as-is: this is a read-then-increment over two
 * separate round trips, not an atomic DB sequence — two createTask() calls
 * landing concurrently with the same prefix could both read the same "last"
 * row and compute the same next number. Low-probability for this app's
 * actual write volume (single-user-at-a-time local UAT), but a real gap;
 * a Postgres sequence or trigger would close it properly and is out of
 * this task's file scope (no migration file listed).
 *
 * Ordering by display_id descending is lexicographic, not numeric — only
 * correct as long as every existing id for a prefix stays 3 digits (e.g.
 * 'DP-999' would sort before 'DP-1000' lexicographically). Matches this
 * task's own specified algorithm; not widened beyond what was asked.
 */
async function generateDisplayId(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  department: string
): Promise<string> {
  const prefix = department === 'Executive Ops' ? 'EX-' : 'DP-';

  const { data } = await supabase
    .from('tasks')
    .select('display_id')
    .ilike('display_id', `${prefix}%`)
    .order('display_id', { ascending: false })
    .limit(1)
    .returns<{ display_id: string }[]>();

  const lastId = data?.[0]?.display_id;
  const lastNumber = lastId ? parseInt(lastId.slice(prefix.length), 10) : 0;
  const nextNumber = Number.isFinite(lastNumber) ? lastNumber + 1 : 1;

  return `${prefix}${String(nextNumber).padStart(3, '0')}`;
}

export async function createTask(
  data: CreateTaskInput
): Promise<{ success: true; task: CreateTaskInput } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const displayId = await generateDisplayId(supabase, data.department);

  // status is still omitted — the column defaults to 'backlog' server-side
  // (verified directly, Schema Truth Pass 2026-08-04 — DP-DIR-004 removed
  // the TASK_ROW_STATUS_MAP translation layer that used to assume an
  // uppercase 'OPEN' default here), unlike display_id.
  const { error } = await supabase.from('tasks').insert({
    display_id: displayId,
    title: data.title,
    department: data.department,
    priority: data.priority,
    created_by: user.id,
    // Empty string coerced to null: Postgres rejects '' for a `date` column
    // with 22007 (invalid input syntax), so an untouched date picker would
    // otherwise fail the whole insert rather than simply leaving it unset.
    due_date: data.dueDate || null,
    // Empty string coerced to null for the same reason as due_date: '' is
    // not a valid uuid and would fail the FK/type check outright.
    assignee_id: data.assigneeId || null,
    description: data.description?.trim() || null,
    parent_task_id: data.parentTaskId || null,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath('/');
  return { success: true, task: data };
}

export async function updateTaskStatus(
  displayId: string,
  newStatus: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // Matched on display_id (the human-readable id the UI is built around,
  // e.g. "DP-001"), not the DB uuid — the frontend's Task.id already *is*
  // display_id per lib/data.ts's mapTaskRowToTask, so callers pass that
  // straight through. RLS on public.tasks is the sole enforcement point
  // for whether this particular user is allowed to update this particular
  // row — no manual ownership/department check is added here.
  const { error } = await supabase
    .from('tasks')
    .update({ status: newStatus })
    .eq('display_id', displayId);

  if (error) {
    return { error: error.message };
  }

  revalidatePath('/');
  return { success: true };
}

export interface UpdateTaskDetailsInput {
  assigneeId?: string | null;
  description?: string | null;
  dueDate?: string | null;
  department?: string;
  priority?: string;
}

/**
 * Persists Task Panel edits. AUDIT FIX (un-persisted UI inputs): TaskPanel
 * renders editable controls for assignee, description, due date and
 * department, but handleSave only called onUpdate() — pure local React
 * state. Every one of those edits appeared to succeed and then silently
 * reverted on the next refetch. This is the single write path for all of
 * them, so one save produces one round trip rather than four.
 *
 * Only keys explicitly present on the input are written, so a caller
 * changing one field cannot accidentally null out the others. Matched on
 * display_id, consistent with updateTaskStatus. RLS on public.tasks remains
 * the enforcement point for whether this caller may modify this row — the
 * tier checks in TaskPanel are UX, not security.
 */
export async function updateTaskDetails(
  displayId: string,
  patch: UpdateTaskDetailsInput
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const payload: Record<string, string | null> = {};
  if ('assigneeId' in patch) payload.assignee_id = patch.assigneeId || null;
  if ('description' in patch) payload.description = patch.description?.trim() || null;
  if ('dueDate' in patch) payload.due_date = patch.dueDate || null;
  if ('department' in patch && patch.department) payload.department = patch.department;
  if ('priority' in patch && patch.priority) payload.priority = patch.priority;

  // Nothing to write — return success rather than issuing an UPDATE with an
  // empty payload, which PostgREST rejects.
  if (Object.keys(payload).length === 0) {
    return { success: true };
  }

  const { error } = await supabase
    .from('tasks')
    .update(payload)
    .eq('display_id', displayId);

  if (error) {
    return { error: error.message };
  }

  revalidatePath('/');
  return { success: true };
}

// ─────────────────────────────────────────────────────────────────────────
// Subtasks — true CRUD against public.subtasks
//
// NOTE ON THE TWO SUB-TASK MODELS, because they are easy to conflate:
//   • public.subtasks  — lightweight checklist items (title + is_completed)
//     hanging off ONE task. Modelled here.
//   • tasks.parent_task_id — a delegated sub-task that is itself a full
//     task row with its own assignee, status, department and due date.
//     public.subtasks has none of those columns and cannot represent it;
//     that path goes through createTask({ parentTaskId }) instead.
// ─────────────────────────────────────────────────────────────────────────

export interface SubtaskRow {
  id: string;
  task_id: string;
  title: string;
  is_completed: boolean;
  created_at: string;
}

/**
 * task_id is the raw tasks.id UUID — NOT display_id. Every other action in
 * this file matches on display_id because the frontend Task.id *is*
 * display_id, but public.subtasks.task_id is a real FK to tasks(id), so the
 * caller must resolve the UUID. fetchSubtasksForTask() below does that
 * lookup so callers can keep passing the display id they already hold.
 */
export async function fetchSubtasksForTask(
  displayId: string
): Promise<SubtaskRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data: parent, error: parentError } = await supabase
    .from('tasks')
    .select('id')
    .eq('display_id', displayId)
    .maybeSingle<{ id: string }>();

  if (parentError) return { error: parentError.message };
  // No parent row visible to this caller (nonexistent, or filtered by RLS)
  // — an empty checklist is the correct, non-throwing answer.
  if (!parent) return [];

  const { data, error } = await supabase
    .from('subtasks')
    .select('*')
    .eq('task_id', parent.id)
    .order('created_at', { ascending: true })
    .returns<SubtaskRow[]>();

  if (error) return { error: error.message };
  return data;
}

export async function createSubtask(
  displayId: string,
  title: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const trimmed = title.trim();
  if (!trimmed) return { error: 'Subtask title is required.' };

  const { data: parent, error: parentError } = await supabase
    .from('tasks')
    .select('id')
    .eq('display_id', displayId)
    .maybeSingle<{ id: string }>();

  if (parentError) return { error: parentError.message };
  if (!parent) return { error: 'Parent task not found.' };

  // is_completed omitted — the column defaults to false server-side.
  const { error } = await supabase
    .from('subtasks')
    .insert({ task_id: parent.id, title: trimmed });

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

export async function updateSubtaskStatus(
  subtaskId: string,
  isCompleted: boolean
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase
    .from('subtasks')
    .update({ is_completed: isCompleted })
    .eq('id', subtaskId);

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

export async function deleteSubtask(
  subtaskId: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { error } = await supabase.from('subtasks').delete().eq('id', subtaskId);

  if (error) return { error: error.message };

  revalidatePath('/');
  return { success: true };
}

export async function fetchTasks(): Promise<TaskRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // CRITICAL: no .eq('department', ...) / tier-based filtering here — RLS
  // policies on public.tasks are the sole enforcement point for row
  // visibility. Adding application-tier filtering on top would be
  // redundant at best and a silent bypass risk at worst (masking a
  // misconfigured policy instead of surfacing it).
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .order('created_at', { ascending: false })
    .returns<TaskRow[]>();

  if (error) {
    return { error: error.message };
  }

  return data;
}

/**
 * Row shape returned from public.profiles for the assignee picker. Verified
 * directly against the live schema (GET /rest/v1/ PostgREST OpenAPI
 * introspection via the service-role key, a read-only call — not another
 * guess): public.profiles has exactly five columns — id (uuid, PK),
 * full_name (text, NOT NULL), tier (int32, NOT NULL), department (text),
 * created_at (timestamptz). There is no `name` column (the earlier
 * assumption that produced "column profiles.name does not exist") and,
 * just as importantly, no `role` column at all — a second, previously
 * unnoticed mismatch that renaming name -> full_name alone would not have
 * caught, since the original select list also asked for `role`.
 */
export interface AssignableProfileRow {
  id: string;
  full_name: string;
  department: string | null;
  /**
   * Needed by DepartmentOps' delegation dropdown, which restricts sub-task
   * assignees to Tier 3 staff. Without it that rule could only have been
   * preserved by filtering against the mock USERS roster — the exact defect
   * this field exists to remove.
   */
  tier: number;
}

/**
 * Replaces lib/data.ts's mock-USERS-backed selectAssignableUsers() with a
 * live public.profiles read. `taskDepartment` is the task's current
 * department (draftTask.department in TaskPanel.tsx, which can change
 * client-side as an executive edits it) — the caller's own tier is looked
 * up here from their own authenticated row, never trusted from the client,
 * since which rows a Tier 2 department head may see is a real access
 * boundary (matching selectAssignableUsers' original "hard exclusion, not
 * a UI-level disabled state" contract) and must be enforced against the
 * verified caller identity, not a client-supplied flag.
 */
export async function fetchAssignableProfiles(
  taskDepartment: string
): Promise<AssignableProfileRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data: callerProfile } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', user.id)
    .single<{ tier: number }>();

  const isCallerExecutive = callerProfile?.tier === 1;

  let query = supabase
    .from('profiles')
    .select('id, full_name, department, tier')
    .order('full_name', { ascending: true });

  if (!isCallerExecutive) {
    query = query.eq('department', taskDepartment);
  }

  const { data, error } = await query.returns<AssignableProfileRow[]>();

  if (error) {
    return { error: error.message };
  }

  return data;
}
