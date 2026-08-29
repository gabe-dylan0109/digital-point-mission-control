/**
 * scripts/sync-armory.ts
 *
 * Idempotent DML-only sync: pushes a vetted subset of local documentation
 * files into public.armory_documents (the Knowledge Vault tab of The
 * Armory). Source files are read, never modified/renamed/deleted.
 *
 * ── SCOPE — approved for sync ────────────────────────────────────────────
 * The four departmental SOPs plus the company-wide Operator Manual. See
 * SYNC_MANIFEST below for the exact file -> row mapping.
 *
 * ── DELIBERATELY EXCLUDED — do not add without a fresh security sign-off ──
 *   - Knowledge Base/*                    AI-agent-facing engineering
 *                                          compilation; embeds the
 *                                          vulnerability register, the full
 *                                          DB schema/RLS policy set, and
 *                                          full server-action source
 *                                          verbatim.
 *   - DP-SOP-EXEC-001 (Cyber Intelligence  Classification header reads
 *     & Incident Response Protocol)        "RESTRICTED — TIER 1 ONLY.
 *                                          Executive Vault. Not for Tier 2
 *                                          or Tier 3 distribution."
 *   - armory assets/threat landscape/*     STRIDE threat models, the
 *                                          pre-backend critical-remediation
 *                                          tracker, and the findings triage
 *                                          console.
 *   - armory assets/technical runbooks/*   DP-OP-RED-001 is marked
 *                                          "C-3 RESTRICTED — Tier 1
 *                                          Executive Operators only"; the
 *                                          sibling .txt is red-team library
 *                                          planning notes.
 *   - AI_ARCHITECT_SOP.md                  Agent-facing meta-doctrine, not
 *                                          a business asset.
 *   - DP-EXB-001_...Brief.docx              Binary; classification could
 *                                          not be verified (unreadable by
 *                                          this tooling) — needs manual
 *                                          review before it is ever synced.
 *
 * ── WHY service_role ──────────────────────────────────────────────────────
 * armory_documents has RLS enabled with exactly one policy,
 * `armory_documents_select_scoped` (SELECT only). There is no INSERT/UPDATE
 * policy for `authenticated` — by design, this table is admin-managed, not
 * user-writable. Only the service-role key bypasses RLS, which is why this
 * runs as a standalone script rather than a Server Action.
 *
 * ── IDEMPOTENCY ───────────────────────────────────────────────────────────
 * armory_documents.title has no UNIQUE constraint (and adding one is out of
 * scope for a DML-only script under the NO SCHEMA ALTERATIONS guardrail), so
 * this does a SELECT-by-title then branches to UPDATE or INSERT itself,
 * rather than relying on Postgres's native ON CONFLICT upsert. Re-running
 * this script never creates a duplicate row.
 *
 * `updated_at` is never set client-side: the `armory_documents_set_updated_at`
 * BEFORE UPDATE trigger refreshes it automatically on every UPDATE, and a
 * trigger-owned column would just silently discard a client-supplied value
 * anyway.
 *
 * ── USAGE ─────────────────────────────────────────────────────────────────
 *   npx tsx scripts/sync-armory.ts             live run
 *   npx tsx scripts/sync-armory.ts --dry-run   report only, no writes
 */

import { createClient } from '@supabase/supabase-js';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';

loadEnv({ path: resolve(process.cwd(), '.env.local') });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error(
    '[sync-armory] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local — aborting before any connection is made.'
  );
  process.exit(1);
}

// Service-role client: never persisted, never used from a browser context.
// This process must only ever run server-side (CI job or an operator's
// local shell), the same trust boundary as a migration.
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

type Audience = 'global' | 'departmental';

interface SyncEntry {
  filePath: string;
  title: string;
  department: string;
  minimumTier: 1 | 2 | 3;
  audience: Audience;
}

// department is a canonical Department slug (lib/types.ts); minimum_tier is
// read off each document's own "Classification" header — lower tier number
// is MORE privileged, and minimum_tier is the LEAST privileged tier allowed
// to read the row (RLS: get_user_tier() <= minimum_tier).
const SYNC_MANIFEST: SyncEntry[] = [
  {
    filePath: 'armory assets/SOP Documents/DP-SOP-ENG-001_Software_Engineering_Architecture_Standards.md',
    title: 'Software Engineering & Architecture Standards',
    department: 'software',
    minimumTier: 2,
    audience: 'departmental',
  },
  {
    filePath: 'armory assets/SOP Documents/DP-SOP-DAT-001_Data_Modernization_and_BI_Protocol.md',
    title: 'Data Modernization & BI Protocol',
    department: 'data',
    minimumTier: 2,
    audience: 'departmental',
  },
  {
    filePath: 'armory assets/SOP Documents/DP-SOP-PR-001_Integrated_Marketing_PR_and_Crisis_Communications_Protocol.md',
    title: 'Integrated Marketing, PR & Crisis Communications Protocol',
    department: 'comms',
    minimumTier: 2,
    audience: 'departmental',
  },
  {
    filePath: 'armory assets/SOP Documents/DP-SOP-DSN-001_Brand_and_UI_Guidelines.md',
    title: 'Brand & UI Guidelines',
    department: 'design',
    minimumTier: 2,
    audience: 'departmental',
  },
  {
    // audience 'global' is what actually grants every tier-3-and-above reader
    // access regardless of department. 'global' is NOT a valid department
    // value here — armory_documents_department_check only allows software |
    // design | data | comms | executive-ops | unassigned (a narrower,
    // DB-enforced vocabulary than lib/types.ts's Department union) — so
    // 'unassigned' is used, and audience alone carries the "everyone" intent.
    filePath: 'armory assets/DP-MAN-T3-001_Tier3_Operator_User_Manual.md',
    title: 'Command Center — Operator User Manual',
    department: 'unassigned',
    minimumTier: 3,
    audience: 'global',
  },
];

type Action = 'inserted' | 'updated' | 'unchanged' | 'would-insert' | 'would-update' | 'error';

interface SyncResult {
  title: string;
  action: Action;
  id?: string;
  detail?: string;
}

async function syncDocument(entry: SyncEntry, dryRun: boolean): Promise<SyncResult> {
  const absolutePath = resolve(process.cwd(), entry.filePath);
  if (!existsSync(absolutePath)) {
    return { title: entry.title, action: 'error', detail: `File not found: ${entry.filePath}` };
  }
  const content = readFileSync(absolutePath, 'utf-8');

  const { data: existing, error: selectError } = await supabase
    .from('armory_documents')
    .select('id, content')
    .eq('title', entry.title)
    .maybeSingle();

  if (selectError) {
    return { title: entry.title, action: 'error', detail: selectError.message };
  }

  const payload = {
    title: entry.title,
    department: entry.department,
    content,
    minimum_tier: entry.minimumTier,
    audience: entry.audience,
  };

  if (existing) {
    if (existing.content === content) {
      return { title: entry.title, action: 'unchanged', id: existing.id };
    }
    if (dryRun) {
      return { title: entry.title, action: 'would-update', id: existing.id };
    }
    const { error: updateError } = await supabase
      .from('armory_documents')
      .update(payload)
      .eq('id', existing.id);
    if (updateError) return { title: entry.title, action: 'error', detail: updateError.message };
    return { title: entry.title, action: 'updated', id: existing.id };
  }

  if (dryRun) {
    return { title: entry.title, action: 'would-insert' };
  }

  const { data: inserted, error: insertError } = await supabase
    .from('armory_documents')
    .insert(payload)
    .select('id')
    .single();
  if (insertError) return { title: entry.title, action: 'error', detail: insertError.message };
  return { title: entry.title, action: 'inserted', id: inserted.id };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  console.log(
    `\n[sync-armory] ${dryRun ? 'DRY RUN — no writes will be made' : 'LIVE — writing to public.armory_documents'}\n`
  );

  const results: SyncResult[] = [];
  for (const entry of SYNC_MANIFEST) {
    const result = await syncDocument(entry, dryRun);
    results.push(result);
    const marker = result.action === 'error' ? 'x' : '-';
    console.log(`[${marker}] ${result.title} :: ${result.action}${result.detail ? ` (${result.detail})` : ''}${result.id ? ` [${result.id}]` : ''}`);
  }

  const errors = results.filter(r => r.action === 'error');
  console.log(`\n[sync-armory] ${results.length} document(s) processed, ${errors.length} error(s).\n`);

  if (errors.length > 0) process.exit(1);
}

main().catch(err => {
  console.error('[sync-armory] Unhandled error:', err);
  process.exit(1);
});
