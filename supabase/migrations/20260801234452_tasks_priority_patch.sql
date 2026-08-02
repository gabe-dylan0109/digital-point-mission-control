-- Adds the missing `priority` column that public.tasks's insert path
-- (app/actions/task.actions.ts's createTask()) has been writing to since
-- before this migration existed. No CREATE TABLE tasks migration exists
-- anywhere in this repo (this table predates the migrations directory,
-- most likely provisioned directly via the Supabase dashboard rather than
-- a checked-in migration), so this patch is additive-only and defensive:
-- it does not assume what currently exists, only what must be true after.

-- IF NOT EXISTS makes this safe whether the column is already present or
-- genuinely missing — the latter is what produces the "column priority
-- does not exist" PostgREST schema-cache error that blocks task creation.
-- DEFAULT 'MEDIUM' backfills any existing rows safely, since the default
-- itself satisfies the CHECK below — no pre-existing row can violate it.
-- Values are uppercase ('MEDIUM', not 'Medium') to match the only value
-- this app currently ever writes (MissionBoard.tsx's createTask() call
-- hardcodes priority: 'MEDIUM'), and to stay consistent with this table's
-- already-established uppercase status vocabulary (see
-- TASK_ROW_STATUS_MAP / STATUS_TO_ROW_STATUS in lib/data.ts and
-- MissionBoard.tsx — 'OPEN', 'IN_PROGRESS', 'REVIEW', 'DONE'). A Title-Case
-- constraint here (as an initial, unverified draft of this migration
-- assumed) would have rejected every task creation outright, since
-- 'MEDIUM' !== 'Medium'.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'MEDIUM'
  CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'));

-- `status` deliberately gets no new CHECK constraint here. Its vocabulary
-- was cross-checked against lib/data.ts's TASK_ROW_STATUS_MAP (read path:
-- OPEN/IN_PROGRESS/REVIEW/DONE/CLOSED -> backlog/in_progress/review/
-- deployed) and MissionBoard.tsx's STATUS_TO_ROW_STATUS (write path, the
-- exact reverse) — the two already agree, so no status value the
-- frontend's drag-and-drop can produce falls outside what's already
-- handled. Adding a blind CHECK constraint on an existing column with no
-- CREATE TABLE migration to confirm against (unknown current constraint,
-- unknown current row contents) risks rejecting a value that's already
-- stored or already permitted. Confirm directly against the live schema
-- (Supabase Studio Table Editor, or `supabase db pull` once the project is
-- linked) before adding one.
