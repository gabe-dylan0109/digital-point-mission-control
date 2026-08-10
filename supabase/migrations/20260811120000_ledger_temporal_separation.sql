-- ============================================================================
-- DP-SPRINT-001 WAVE 3 — LEDGER TEMPORAL SEPARATION (DP-FIND-09)
-- DP-SOP-ENG-001 Q-3 — additive, idempotent, re-runnable.
-- ============================================================================
--
-- ── FINDING ────────────────────────────────────────────────────────────────
-- 'Overdue' was a MANUAL status value an operator selected from a dropdown.
-- That makes lateness an opinion rather than a fact: an invoice three weeks
-- past due reads 'Pending' until somebody remembers to reclassify it, and one
-- marked 'Overdue' stays overdue forever after it is paid. Neither state is
-- derived from the calendar, so neither can be trusted.
--
-- After this migration 'Overdue' is not storable. It is computed at render
-- time from (status = 'Pending' AND payment_due_date < today) and is therefore
-- always correct without anyone maintaining it.
--
-- ── SCHEMA NOTE — THERE IS NO expense_date COLUMN ──────────────────────────
-- The directive says to "separate expense_date and payment_due_date if they
-- are currently conflated". Verified against the live schema: financials has
-- ONE date column, `due_date timestamptz`. There is no expense_date to split.
--
-- The conflation is real but lives in the UI, not the database: the expense
-- branch of the Add Entry form labels its field "Expense Date", binds it to
-- `expenseForm.expenseDate`, and then submits it as `dueDate`. So the same
-- column has been carrying two different meanings depending on which tab was
-- open — when money LEFT (expense) versus when money is OWED BY (invoice).
--
-- This migration adds the missing second column so the two meanings stop
-- sharing storage:
--   due_date          -> when the transaction occurred / was raised
--   payment_due_date  -> when settlement is due   (drives the overdue rule)
--
-- NOT EXECUTED BY THIS CHANGE — apply deliberately (see footer).
-- ============================================================================

-- ── 1. The settlement-deadline column ──────────────────────────────────────
-- `date`, not `timestamptz`: a payment deadline is a calendar day, and a
-- timestamp invites timezone drift where an invoice due "today" flips to
-- overdue at 00:00 UTC for a Ghana-based operator still inside business hours.
ALTER TABLE public.financials
  ADD COLUMN IF NOT EXISTS payment_due_date date;

COMMENT ON COLUMN public.financials.payment_due_date IS
  'Calendar day settlement is due. Drives the DERIVED overdue state (status = Pending AND payment_due_date < current_date). Never stored as a status.';

-- ── 2. Backfill ────────────────────────────────────────────────────────────
-- Existing rows carry their deadline in due_date, so that is the only honest
-- source. Cast to date — the time component was never meaningful for a
-- settlement deadline. Only NULLs are touched, so a re-run cannot overwrite a
-- deliberately-set value.
UPDATE public.financials
   SET payment_due_date = due_date::date
 WHERE payment_due_date IS NULL
   AND due_date IS NOT NULL;

-- ── 3. Convert stored 'Overdue' back to the fact underneath it ─────────────
-- MUST run before the CHECK below, or those rows would make it fail.
--
-- 'Overdue' was never a status — it was 'Pending' plus a date that had passed.
-- Rewriting it to 'Pending' loses nothing: the derived rule immediately
-- re-reports every genuinely-late row as overdue, and any row that was
-- manually flagged but NOT actually late stops lying.
--
-- Rows flagged 'Overdue' with no deadline at all get today's date, so they
-- remain visibly overdue rather than silently becoming ordinary pending work.
UPDATE public.financials
   SET payment_due_date = COALESCE(payment_due_date, due_date::date, current_date)
 WHERE status = 'Overdue';

UPDATE public.financials
   SET status = 'Pending'
 WHERE status = 'Overdue';

-- ── 4. Make 'Overdue' unstorable ───────────────────────────────────────────
-- This is what actually enforces the doctrine. Without it, nothing stops a
-- future form, script, or direct insert from re-introducing the manual value —
-- and the derived badge would then disagree with the stored status.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.financials WHERE status NOT IN ('Paid', 'Pending')) THEN
    RAISE NOTICE 'financials.status holds values outside (Paid, Pending) — CHECK not added. Inspect those rows.';
  ELSIF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'financials_status_check'
       AND conrelid = 'public.financials'::regclass
  ) THEN
    ALTER TABLE public.financials
      ADD CONSTRAINT financials_status_check
      CHECK (status IN ('Paid', 'Pending'));
    RAISE NOTICE 'financials_status_check added — Overdue is no longer storable.';
  END IF;
END $$;

-- ── 5. Index the derived predicate's driver ────────────────────────────────
-- Partial: only Pending rows can ever be overdue, so indexing Paid rows would
-- be dead weight.
CREATE INDEX IF NOT EXISTS idx_financials_payment_due_pending
  ON public.financials (payment_due_date)
  WHERE status = 'Pending';

-- ── Report ─────────────────────────────────────────────────────────────────
DO $$
DECLARE total_n integer; late_n integer; no_due_n integer;
BEGIN
  SELECT count(*),
         count(*) FILTER (WHERE status = 'Pending' AND payment_due_date < current_date),
         count(*) FILTER (WHERE payment_due_date IS NULL)
    INTO total_n, late_n, no_due_n
    FROM public.financials;
  RAISE NOTICE 'financials: % row(s); % now DERIVED overdue; % with no payment_due_date.',
    total_n, late_n, no_due_n;
END $$;

-- ============================================================================
-- TO APPLY (not run automatically by this change):
--   supabase db push
--
-- VERIFY afterwards:
--   SELECT status, count(*) FROM public.financials GROUP BY 1;   -- Paid/Pending only
--   SELECT entity_name, payment_due_date,
--          (status = 'Pending' AND payment_due_date < current_date) AS is_overdue
--     FROM public.financials ORDER BY payment_due_date;
--
-- NEGATIVE TEST (should be rejected by the CHECK):
--   UPDATE public.financials SET status = 'Overdue' WHERE true;
--   -- expect: violates check constraint "financials_status_check"
--
-- payment_due_date is intentionally left NULLABLE: an entry recorded without
-- a deadline is a real state, and a NULL simply never satisfies the overdue
-- predicate. Forcing NOT NULL would require inventing a deadline.
-- ============================================================================
