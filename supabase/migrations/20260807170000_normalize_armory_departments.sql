-- ============================================================================
-- NORMALIZE public.armory_documents.department TO CANONICAL Department SLUGS
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- PROBLEM (audit finding W-2 follow-up)
--   armory_documents.department stored long-form prose labels that exist in
--   no canonical vocabulary. lib/data.ts's toDepartmentSlug() coerces every
--   unrecognized value to 'unassigned', so 5 of 7 live documents could never
--   match a task's department and TaskPanel's "Linked SOPs" section rendered
--   empty for every department except Comms & PR.
--
--   Verified live before writing this migration:
--     'Executive Operations'  -> unassigned   (2 docs, unreachable)
--     'Software Engineering'  -> unassigned   (1 doc,  unreachable)
--     'Design Architecture'   -> unassigned   (1 doc,  unreachable)
--     'Data Analysis'         -> unassigned   (1 doc,  unreachable)
--     'Comms & PR'            -> comms        (2 docs, matched correctly)
--
-- TARGET VOCABULARY — the closed Department union in lib/types.ts:
--   software | design | data | comms | executive-ops | unassigned
--
-- SAFETY REVIEW (performed against the live schema before authoring)
--   * department is `text NOT NULL` with NO CHECK constraint, so these
--     UPDATEs cannot violate an existing constraint.
--   * The only RLS policy on this table is
--       tier_gated_select: USING (get_user_tier() <= minimum_tier)
--     which reads minimum_tier ONLY. Rewriting department therefore cannot
--     change any row's visibility. No policy is created, dropped, or altered
--     by this file.
--   * No column is added, renamed, or dropped. No data is deleted. Every
--     statement is a value rewrite within an existing text column.
--
-- IDEMPOTENCY
--   Each UPDATE is guarded by a WHERE clause matching only the legacy value.
--   On a second run those predicates match zero rows and the statements are
--   no-ops. The constraint block below is guarded on pg_constraint.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================

BEGIN;

-- ── 1. Legacy label -> canonical slug ───────────────────────────────────────
-- btrim() absorbs incidental leading/trailing whitespace; lower() makes the
-- match case-insensitive. Both are defensive only — the live values are
-- already exact — so a hand-entered 'software engineering ' is caught too
-- rather than silently surviving as an unmatched row.

UPDATE public.armory_documents
   SET department = 'executive-ops'
 WHERE lower(btrim(department)) = 'executive operations';

UPDATE public.armory_documents
   SET department = 'software'
 WHERE lower(btrim(department)) = 'software engineering';

UPDATE public.armory_documents
   SET department = 'design'
 WHERE lower(btrim(department)) = 'design architecture';

UPDATE public.armory_documents
   SET department = 'data'
 WHERE lower(btrim(department)) = 'data analysis';

UPDATE public.armory_documents
   SET department = 'comms'
 WHERE lower(btrim(department)) = 'comms & pr';

-- ── 2. Title-Case display labels -> slugs ───────────────────────────────────
-- public.tasks and public.profiles store the Title-Case display labels
-- ('Executive Ops', 'Software'). Anything authored into this table by copying
-- that convention is normalized here too, so the table converges on ONE
-- vocabulary regardless of which convention a row was written with.

UPDATE public.armory_documents
   SET department = 'executive-ops'
 WHERE lower(btrim(department)) IN ('executive ops', 'executive-ops', 'executiveops');

UPDATE public.armory_documents
   SET department = 'software'
 WHERE lower(btrim(department)) = 'software';

UPDATE public.armory_documents
   SET department = 'design'
 WHERE lower(btrim(department)) = 'design';

UPDATE public.armory_documents
   SET department = 'data'
 WHERE lower(btrim(department)) = 'data';

UPDATE public.armory_documents
   SET department = 'comms'
 WHERE lower(btrim(department)) IN ('comms', 'comms & pr', 'comms and pr');

UPDATE public.armory_documents
   SET department = 'unassigned'
 WHERE lower(btrim(department)) = 'unassigned';

-- ── 3. Report anything still outside the union ──────────────────────────────
-- Deliberately a NOTICE, not an exception: an unrecognized department makes a
-- document invisible in TaskPanel's Linked SOPs, which is a content problem
-- to fix by hand — it is NOT a reason to abort a migration and leave the
-- correctly-mapped rows unwritten. Rows are never auto-coerced to
-- 'unassigned' here; silently relabelling a document nobody reviewed would
-- hide the problem instead of surfacing it.
DO $$
DECLARE
  stray_count integer;
  stray_list  text;
BEGIN
  SELECT count(*), string_agg(DISTINCT quote_literal(department), ', ')
    INTO stray_count, stray_list
    FROM public.armory_documents
   WHERE department NOT IN ('software', 'design', 'data', 'comms', 'executive-ops', 'unassigned');

  IF stray_count > 0 THEN
    RAISE NOTICE
      'armory_documents: % row(s) still hold a non-canonical department (%). These will not match any task department in TaskPanel. Map them by hand, then re-run this migration to apply the CHECK constraint.',
      stray_count, stray_list;
  ELSE
    RAISE NOTICE 'armory_documents: all rows conform to the canonical Department union.';
  END IF;
END $$;

-- ── 4. Lock the vocabulary in (Zero-Tech-Debt: DB values == TS union) ───────
-- Added ONLY when every existing row already conforms, and ONLY when the
-- constraint does not already exist. Both guards are what make this file
-- safely re-runnable against any environment: on a database holding
-- unmapped rows this block is skipped with a notice rather than aborting the
-- whole migration, and on an already-migrated database it is a no-op.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'armory_documents_department_check'
       AND conrelid = 'public.armory_documents'::regclass
  ) THEN
    RAISE NOTICE 'armory_documents_department_check already present — skipping.';

  ELSIF EXISTS (
    SELECT 1 FROM public.armory_documents
     WHERE department NOT IN ('software', 'design', 'data', 'comms', 'executive-ops', 'unassigned')
  ) THEN
    RAISE NOTICE 'Non-canonical departments remain — CHECK constraint NOT added. Resolve the rows listed above first.';

  ELSE
    ALTER TABLE public.armory_documents
      ADD CONSTRAINT armory_documents_department_check
      CHECK (department IN ('software', 'design', 'data', 'comms', 'executive-ops', 'unassigned'));
    RAISE NOTICE 'armory_documents_department_check added — vocabulary is now enforced by the database.';
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
-- or paste this file into the Supabase Dashboard SQL Editor.
--
-- VERIFY afterwards:
--   SELECT department, count(*) FROM public.armory_documents GROUP BY 1;
--   -- expect only: software | design | data | comms | executive-ops
--
-- NOTE ON CROSS-TABLE VOCABULARY
--   public.tasks and public.profiles still store Title-Case display labels
--   ('Executive Ops'), while this table now stores slugs ('executive-ops').
--   That split is intentional and safe: toDepartmentSlug() normalizes BOTH
--   forms to the same slug before any comparison, and this table is the one
--   aligned to the canonical union. Normalizing tasks/profiles is a separate,
--   larger change — those columns are read by the task-visibility silo, so it
--   is deliberately NOT bundled into this migration.
-- ============================================================================
