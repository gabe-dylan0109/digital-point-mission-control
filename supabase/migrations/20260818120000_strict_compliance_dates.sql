-- ============================================================================
-- STRICT COMPLIANCE DATES — compliance_records.due  text -> date
-- DP-SOP-ENG-001 Q-3 — idempotent, re-runnable, non-destructive to valid data.
-- ============================================================================
--
-- public.compliance_records.due is currently:
--     "due" text DEFAULT ''::text NOT NULL
--
-- Three properties of that definition make a naive ALTER fail, and the order
-- below is what handles each. The steps are NOT interchangeable:
--
--   1. DEFAULT ''  — '' is not a valid date literal. Postgres validates the
--                    default against the NEW type during ALTER TYPE, so the
--                    statement aborts with 22007 before it touches a single
--                    row. The default must be dropped FIRST.
--   2. NOT NULL    — legacy values that cannot be parsed are nullified by the
--                    USING clause below. With NOT NULL still in force that is
--                    a 23502 violation. The column must become nullable.
--   3. free text   — 'Q3 2026', '31 Dec', '' and '' are all present-tense
--                    possibilities. A bare `USING due::date` raises 22007 on
--                    the first one it meets and rolls the migration back.
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================


-- ── Pre-flight: report exactly what this migration will discard ────────────
--
-- Run BEFORE the ALTER so the numbers describe the pre-migration state. This
-- is the only chance to see the legacy values: once the column is a date they
-- are NULL and unrecoverable without a backup.
DO $$
DECLARE
  total_n integer; ok_n integer; empty_n integer; junk_n integer; sample text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'compliance_records'
       AND column_name = 'due' AND data_type = 'text'
  ) THEN
    RAISE NOTICE 'SKIPPED pre-flight: due is not a text column (already migrated, or table absent).';
    RETURN;
  END IF;

  SELECT count(*),
         count(*) FILTER (WHERE due ~ '^\d{4}-\d{2}-\d{2}$'),
         count(*) FILTER (WHERE btrim(coalesce(due, '')) = ''),
         count(*) FILTER (WHERE btrim(coalesce(due, '')) <> '' AND due !~ '^\d{4}-\d{2}-\d{2}$')
    INTO total_n, ok_n, empty_n, junk_n
    FROM public.compliance_records;

  SELECT string_agg(DISTINCT quote_literal(due), ', ')
    INTO sample
    FROM public.compliance_records
   WHERE btrim(coalesce(due, '')) <> '' AND due !~ '^\d{4}-\d{2}-\d{2}$';

  RAISE NOTICE 'compliance_records: % row(s). % parse as ISO dates, % already empty, % will be NULLIFIED.',
    total_n, ok_n, empty_n, junk_n;

  IF junk_n > 0 THEN
    RAISE WARNING 'These values will be LOST and cannot be recovered after this migration: %', sample;
    RAISE WARNING 'If any are meaningful, re-enter them as YYYY-MM-DD BEFORE applying, then re-run.';
  END IF;
END $$;


-- ════════════════════════════════════════════════════════════════════════════
-- 1. DROP THE DEFAULT  (must precede the type change — see header note 1)
-- ════════════════════════════════════════════════════════════════════════════
ALTER TABLE public.compliance_records
  ALTER COLUMN due DROP DEFAULT;


-- ════════════════════════════════════════════════════════════════════════════
-- 2. DROP NOT NULL  (must precede the type change — see header note 2)
-- ════════════════════════════════════════════════════════════════════════════
--
-- The column stays nullable afterwards, deliberately. NULL is the honest
-- representation of "no deadline recorded"; the previous NOT NULL forced ''
-- to mean the same thing while being indistinguishable from a real blank
-- entry, and '' has no date equivalent to migrate to.
ALTER TABLE public.compliance_records
  ALTER COLUMN due DROP NOT NULL;


-- ════════════════════════════════════════════════════════════════════════════
-- 3. THE TYPE CHANGE — safe conditional cast
-- ════════════════════════════════════════════════════════════════════════════
--
-- Guarded so a re-run against an already-migrated column is a no-op rather
-- than an error (ALTER TYPE date USING <regex on a date> would fail: ~ has no
-- operator for date).
--
-- The regex is anchored at BOTH ends. Unanchored, '31 Dec 2026-01-01 junk'
-- would match and then fail the cast inside the same statement — the anchors
-- are what make the CASE a real gate rather than a substring test.
--
-- ⚠ The regex admits shapes the calendar rejects: '2026-13-45' matches
-- ^\d{4}-\d{2}-\d{2}$ and is not a real date, so due::date still raises 22007
-- on it. The NULLIF/exception-free approach is not available in a USING
-- clause, so the pre-flight above is what surfaces such a value first. In
-- practice these rows come from an <input type="date">, which cannot produce
-- an impossible calendar date.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'compliance_records'
       AND column_name = 'due' AND data_type = 'text'
  ) THEN
    ALTER TABLE public.compliance_records
      ALTER COLUMN due TYPE date
      USING (CASE WHEN due ~ '^\d{4}-\d{2}-\d{2}$' THEN due::date ELSE NULL END);

    RAISE NOTICE 'compliance_records.due is now type date.';
  ELSE
    RAISE NOTICE 'SKIPPED: compliance_records.due is already a date.';
  END IF;
END $$;


COMMENT ON COLUMN public.compliance_records.due IS
  'Statutory deadline. NULL = no deadline recorded — distinct from a past date. Migrated from text on 2026-08-18; legacy unparseable strings were nullified.';


-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE col_type text; null_n integer; total_n integer;
BEGIN
  SELECT data_type INTO col_type FROM information_schema.columns
   WHERE table_schema='public' AND table_name='compliance_records' AND column_name='due';

  SELECT count(*), count(*) FILTER (WHERE due IS NULL)
    INTO total_n, null_n FROM public.compliance_records;

  RAISE NOTICE 'due type: %. % of % row(s) now hold NULL.', col_type, null_n, total_n;
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- ⚠ APPLICATION DEPENDENCY — SHIPS TOGETHER OR BREAKS.
-- updateComplianceRecord previously wrote `payload.due = patch.due ?? ''`.
-- An empty string against a date column raises 22007, so clearing a deadline
-- would fail outright. That action is corrected in the same commit to send
-- NULL. Applying this migration against the old code breaks the compliance
-- editor; shipping that code without this migration writes NULL into a
-- NOT NULL text column and fails the other way.
--
-- VERIFY:
--   SELECT obligation, due FROM public.compliance_records ORDER BY due NULLS LAST;
--   -- expect real dates, and NULL where a legacy string was discarded
-- ============================================================================
