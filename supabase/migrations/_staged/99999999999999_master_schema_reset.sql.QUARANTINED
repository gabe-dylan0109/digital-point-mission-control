-- ============================================================================
-- MASTER SCHEMA RESET — Schema-as-Code, frontend-as-source-of-truth.
--
-- ⚠ DESTRUCTIVE. DROPS AND RECREATES THE ENTIRE public SCHEMA. ⚠
-- This file is STAGED ONLY. It has not been run against the live project by
-- me, and per this task's own execution constraint I will not run it. Every
-- row currently in invoices/expenses/project_budgets/tasks/profiles/
-- sub_tasks is destroyed the moment this actually executes. Review in full
-- before ever applying it — ideally against a throwaway/branch database
-- first, not directly against the project this whole session has been
-- diagnosing.
--
-- ── Deliberate corrections vs. this task's own literal directive ──────────
-- Two of the enum value sets this task's directive suggested are WRONG,
-- verified two ways each (live schema introspection AND the frontend's own
-- runtime behavior), and baking them in here would re-enshrine the exact
-- bugs a prior diagnostic sweep this session just spent real effort
-- isolating:
--
--   1. status: directive suggested 'OPEN'/'IN_PROGRESS'/'REVIEW'/'DONE'.
--      That vocabulary belongs to lib/data.ts's TASK_ROW_STATUS_MAP / this
--      component's STATUS_TO_ROW_STATUS — a translation layer this session
--      already found strong evidence IS the drag-and-drop bug (live schema
--      introspection showed the real column defaults to lowercase
--      'backlog', matching the frontend's own TaskStatus type directly —
--      not the uppercase scheme). The frontend's actual, canonical source
--      of truth for this enum is lib/types.ts's TaskStatus union:
--      'backlog' | 'in_progress' | 'review' | 'deployed'. That's what's
--      used below. If this reset is ever applied, TASK_ROW_STATUS_MAP and
--      STATUS_TO_ROW_STATUS (lib/data.ts, MissionBoard.tsx) become dead,
--      counterproductive translation code writing/reading the wrong
--      vocabulary again and should be simplified to pass status straight
--      through — that's a follow-up code change, out of this file's scope.
--
--   2. priority: directive suggested 'Low'/'Medium'/'High'/'Critical'
--      (Title-Case). The frontend's actual runtime value is uppercase —
--      MissionBoard.tsx's createTask() call hardcodes priority: 'MEDIUM' —
--      and live schema introspection independently confirmed the column's
--      real default is 'MEDIUM'. Title-Case here would reject every task
--      creation the same way an earlier migration this session caught and
--      fixed before it ever shipped. Uppercase is used below.
--
-- ── Security note on the RLS posture below ─────────────────────────────────
-- Per this task's explicit "Diagnostic UAT Posture" directive, every policy
-- below is maximally permissive (any authenticated user, full CRUD, on
-- every table — including invoices/expenses/project_budgets). This is a
-- REGRESSION from the financial ledger's actual intended access control:
-- the migration this reset replaces
-- (20260801140000_financial_ledger.sql) gated those three tables to Tier 1/
-- Tier 2 only via is_finance_authorized(). Under this reset as written, a
-- Tier 3 employee would have full read/write access to financial data.
-- That function is intentionally NOT recreated here. Do not treat this
-- file's RLS posture as a stopping point — tighten it back to tier-gated
-- policies before this leaves a debugging context.
-- ============================================================================

-- ── Nuclear wipe ─────────────────────────────────────────────────────────
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;

-- Per this task's explicit directive: installed into `public` (not the
-- `extensions` schema a prior, narrower migration this session authored
-- used). That earlier migration is moot once this reset runs — the whole
-- public schema it targeted is gone — so there's no actual conflict, only
-- a difference in convention worth knowing about if both files are ever
-- read side by side.
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

-- ── profiles ─────────────────────────────────────────────────────────────
-- Column set matches app/page.tsx's ProfileRow / app/actions/task.actions.ts's
-- AssignableProfileRow exactly (both independently verified this session
-- against the live database's actual PostgREST-exposed schema): id,
-- full_name, tier, department, created_at — five columns, nothing more.
-- No role/color/is_dept_head/avatar_url — those were phantom columns the
-- frontend's own ProfileRow interface wrongly assumed existed; they were
-- purged from that interface in an earlier fix this session and are not
-- reintroduced here.
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  tier integer NOT NULL DEFAULT 3 CHECK (tier IN (1, 2, 3)),
  department text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_full_access" ON public.profiles
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

-- Standard Supabase pattern: auto-provision a profiles row the moment a new
-- auth.users row is created, defaulting to the least-privileged tier (3)
-- until manually promoted. SECURITY DEFINER so it can insert into profiles
-- regardless of the new user's own (not-yet-existing) RLS standing.
-- full_name falls back to email if the signup flow doesn't pass a
-- raw_user_meta_data.full_name — mirrors app/page.tsx's own existing
-- name-fallback convention.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, tier)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'full_name', new.email, 'Unknown User'),
    3
  );
  RETURN new;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ── tasks ────────────────────────────────────────────────────────────────
-- Column set matches app/actions/task.actions.ts's TaskRow plus the fields
-- lib/types.ts's Task interface already expects but TaskRow doesn't map yet
-- (description, due_date, parent_task_id, updated_at) — included now so a
-- future wiring-up of those fields needs no further schema change.
-- parent_task_id is a self-reference per this task's explicit directive,
-- replacing the separately-discovered, entirely code-unreferenced
-- `sub_tasks` table found during this session's diagnostic sweep — that
-- table is deliberately not recreated below.
CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_id text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  department text NOT NULL,
  status text NOT NULL DEFAULT 'backlog'
    CHECK (status IN ('backlog', 'in_progress', 'review', 'deployed')),
  priority text NOT NULL DEFAULT 'MEDIUM'
    CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  parent_task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL,
  due_date date,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Keeps updated_at meaningful — without this it would just be a second,
-- static created_at, since nothing else in this file ever assigns it.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER tasks_set_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_full_access" ON public.tasks
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

-- ── invoices (Accounts Receivable) ──────────────────────────────────────
-- Column shapes reused verbatim from 20260801140000_financial_ledger.sql
-- (this reset supersedes it) so app/actions/finance.actions.ts's
-- InvoiceRow needs no changes.
CREATE TABLE public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  description text NOT NULL,
  client text NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Paid', 'Pending', 'Overdue')),
  due_date date,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_full_access" ON public.invoices
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

-- ── expenses (Accounts Payable) ─────────────────────────────────────────
CREATE TABLE public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item text NOT NULL,
  vendor text NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Paid', 'Pending', 'Overdue')),
  expense_date date,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_full_access" ON public.expenses
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

-- ── project_budgets ──────────────────────────────────────────────────────
CREATE TABLE public.project_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name text NOT NULL,
  total_budget numeric(12, 2) NOT NULL CHECK (total_budget >= 0),
  amount_spent numeric(12, 2) NOT NULL DEFAULT 0 CHECK (amount_spent >= 0),
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.project_budgets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated_full_access" ON public.project_budgets
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);
