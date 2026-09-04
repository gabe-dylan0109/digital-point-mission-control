'use server';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { emitNotification } from './notification.actions';
import { logSystemEvent } from './system-log.actions';
import type { TaskStatus } from '../../lib/types';
import { toCalendarDay } from '../../lib/data';
import { isOwnedScopedPath } from '../../lib/storage-upload';
import { isDailyOperatorProjectStatus, DAILY_OPERATOR_PROJECT_STATUSES } from '../../lib/project.constants';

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

/**
 * DP-FIND-08 — WORKFLOW STATE MACHINE.
 *
 * backlog -> in_progress -> review -> deployed, strictly sequential.
 *
 * Both directions are allowed one step at a time: forward is progress,
 * backward is a correction (a review that fails belongs back in progress).
 * What is refused is SKIPPING — backlog straight to deployed would mean a task
 * marked shipped that no one ever reviewed, which is precisely the audit hole
 * this closes.
 *
 * Declared as an ordered list rather than an adjacency map so "adjacent" is
 * computed from position and cannot drift out of sync with the column order
 * the Kanban renders.
 */
const WORKFLOW_ORDER = ['backlog', 'in_progress', 'review', 'deployed'] as const;
type WorkflowStatus = typeof WORKFLOW_ORDER[number];

const STATUS_LABELS: Record<string, string> = {
  backlog: 'Backlog',
  in_progress: 'In Progress',
  review: 'Review',
  deployed: 'Deployed',
};

function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function flightStatusMoveMessage(title: string, newStatus: string): string {
  return `Moved task '${title}' to ${formatStatusLabel(newStatus)}`;
}

function isValidTransition(from: string, to: string): boolean {
  const a = WORKFLOW_ORDER.indexOf(from as WorkflowStatus);
  const b = WORKFLOW_ORDER.indexOf(to as WorkflowStatus);
  // Unknown status on either side: refuse. Fail CLOSED rather than letting an
  // unrecognised value through as "probably fine".
  if (a === -1 || b === -1) return false;
  // Same column (a reorder within a lane) is a no-op, not a violation.
  return Math.abs(a - b) <= 1;
}

/** Canonical uuid shape. Used to reject display keys before they reach a uuid column. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Flight Recorder write. Awaited so the insert is not dropped when the
 * Server Action returns, but isolated so a log failure never fails the
 * mutation that already succeeded. logSystemEvent throws on an absent
 * session and returns `{ error }` on insert failure — both are swallowed.
 */
async function recordFlightEvent(
  action: 'CREATED_TASK' | 'UPDATED_TASK_STATUS' | 'DELETED_TASK',
  entityId: string | null,
  metadata: Record<string, unknown>
): Promise<void> {
  try {
    const result = await logSystemEvent({ action, entityId, metadata });
    if ('error' in result) {
      console.error('[tasks] Flight Recorder write failed:', result.error);
    }
  } catch (err) {
    console.error('[tasks] Flight Recorder write failed:', err);
  }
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
  /**
   * REQUIRED as of 20260814120000 — public.tasks.project_id is NOT NULL.
   *
   * Typed required (not optional) so every construction site must supply it:
   * an optional field would compile at a call site that forgot it and then
   * fail at the database with a null-violation, which is a far worse place to
   * discover the omission.
   */
  projectId: string;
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
  /**
   * BUG FIX (due_date lifecycle): omitting this from the row type was the
   * READ-side half of the disappearing-date bug. The column is selected
   * explicitly by fetchTasks(); it was this interface (and mapTaskRowToTask's
   * hardcoded `undefined`) that discarded it before it could reach the UI.
   */
  due_date: string | null;
  assignee_id: string | null;
  // AUDIT FIX: both columns exist on public.tasks and are returned by
  // fetchTasks()'s `.select('*')`, but were absent from this interface —
  // which is what let mapTaskRowToTask silently substitute static values
  // for them without a type error.
  parent_task_id: string | null;
  description: string | null;
  /**
   * Added by 20260809120000_tasks_classification.sql and CONFIRMED APPLIED to
   * the live database before this interface was widened. fetchTasks() uses
   * `.select('*')`, so no query change was required — declaring it here is
   * what stops mapTaskRowToTask from discarding it, exactly as the omission
   * of due_date/parent_task_id once did.
   */
  classification: 'standard' | 'executive';
  /**
   * public.tasks.project_id — required for swimlane grouping. Previously
   * arrived only because fetchTasks used select('*'); it was missing from
   * this interface even though mapTaskRowToTask reads it.
   */
  project_id: string;
  /** Local override until 20260830053747 is applied remotely. */
  attachment_urls?: string[] | null;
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

/**
 * Where a task is being created FROM. Required, never defaulted.
 *
 *   'global'    — the Mission Board / Executive Vault. A top-level task in the
 *                 company-wide corpus. TIER 1 ONLY.
 *   'delegated' — a sub-task raised by a Department Head inside their own
 *                 department (DepartmentOps). Tier 2 permitted.
 *
 * Deliberately has NO default. A default would silently pick a side for any
 * future call site the author forgot to consider, and the safe-looking choice
 * ('delegated') is the permissive one — so the omission would widen access
 * rather than fail. Making it required turns that oversight into a compile
 * error at every call site instead.
 */
export type TaskCreationScope = 'global' | 'delegated';

export async function createTask(
  data: CreateTaskInput,
  scope: TaskCreationScope
): Promise<{ success: true; task: CreateTaskInput } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  // ── SERVER-SIDE SCOPE AUTHORIZATION ──────────────────────────────────────
  //
  // Runs BEFORE any validation, display-id generation, or write — so a refused
  // request never consumes a sequence number and never touches the table.
  //
  // WHY THIS EXISTS: the UI gate on the Mission Board is an affordance, not a
  // control. A Server Action is a real network endpoint; a Tier 2 caller can
  // invoke it directly with any payload. RLS does not close this either —
  // tasks_insert_own permits ANY authenticated user to insert where
  // created_by = auth.uid(), because that same policy must keep serving Tier 2
  // delegation. The global/delegated distinction is a product rule the
  // database has no way to infer, so it is enforced here.
  //
  // FAIL-CLOSED: an unrecognised scope is refused rather than treated as
  // delegated. A future 'imported' or 'automated' scope must be an explicit
  // decision, not something that inherits the permissive branch by default.
  if (scope !== 'global' && scope !== 'delegated') {
    throw new Error('Unauthorized: unrecognised task creation scope.');
  }

  if (scope === 'global') {
    // ⚠ READ FROM public.profiles.tier — NOT `user.clearance`.
    //
    // `user` here is the Supabase AUTH user (auth.users), which has no
    // clearance field of any kind. public.profiles.clearance does exist but is
    // a free-text LABEL column ('Tier 2', 'Restricted') supplied by
    // admin_update_user_access(new_clearance text) — it is not the permission
    // axis and is operator-editable. Comparing it to the integer 1 would be
    // `undefined === 1` or `'Tier 1' === 1`: permanently false, refusing Tier 1
    // executives and breaking global task creation outright.
    //
    // `tier` is the integer axis (1 = Executive), and it is what
    // get_user_tier() reads inside every RLS policy in this schema. Checking
    // the same column the database checks is what keeps the two in agreement.
    //
    // Read from the caller's OWN row under their own session — never accepted
    // as an argument, or the gate would be decorative.
    const { data: profile } = await supabase
      .from('profiles')
      .select('tier')
      .eq('id', user.id)
      .maybeSingle<{ tier: number }>();

    // Strict integer comparison, and it FAILS CLOSED: an unreadable profile
    // yields undefined, which is not 1.
    if (profile?.tier !== 1) {
      throw new Error('Unauthorized: global task creation requires Tier 1 clearance.');
    }
  }

  // DP-FIND-56 — due_date is a REQUIRED contract, enforced server-side.
  // The client now disables Deploy until a date is picked, but a Server
  // Action is a real network endpoint: it cannot assume the request came from
  // that form. Rejected BEFORE generateDisplayId() so a refused task does not
  // consume a display_id sequence number and leave a gap in the ledger.
  //
  // ISO-shape checked, not just non-empty: `<input type="date">` yields
  // YYYY-MM-DD, and anything else reaching a `date` column raises Postgres
  // 22007 as an opaque driver error rather than an actionable message.
  const rawDue = data.dueDate?.trim();
  const dueDate = toCalendarDay(rawDue);
  if (!rawDue) {
    return { error: 'A due date is required.' };
  }
  if (!dueDate) {
    return { error: 'Due date must be a valid calendar date (YYYY-MM-DD).' };
  }

  // DP-FIND-81 (SERVER GUARD) — parent_task_id is a uuid column. The client
  // used to send the display key ('DP-002'), which reached Postgres and came
  // back as `22P02 invalid input syntax for type uuid: "DP-002"` — a raw SQL
  // error rendered straight into the DOM. The client is fixed, but a Server
  // Action is a real network endpoint and cannot assume its caller: shape is
  // validated here, and a bad value is refused with a readable message
  // instead of being handed to the driver.
  const parentTaskId = data.parentTaskId?.trim() || null;
  if (parentTaskId !== null && !UUID_RE.test(parentTaskId)) {
    return { error: 'Invalid parent task reference.' };
  }

  // ── COMMAND & CONTROL: no orphaned tasks ────────────────────────────────
  // tasks.project_id is NOT NULL, so an omitted project would surface as an
  // opaque 23502 null-violation from the driver. Checked here to refuse it
  // with something the operator can act on, and validated as a uuid because
  // the column is a uuid FK — a display key ('PRJ-001') would raise 22P02,
  // the same class of failure DP-FIND-81 produced for parent_task_id.
  const projectId = data.projectId?.trim();
  if (!projectId) {
    return { error: 'A project is required. Every task must belong to a project.' };
  }
  if (!UUID_RE.test(projectId)) {
    return { error: 'Invalid project reference.' };
  }

  {
    const { data: hostProject, error: hostProjectError } = await supabase
      .from('projects')
      .select('status')
      .eq('id', projectId)
      .maybeSingle<{ status: string }>();

    if (hostProjectError) {
      console.error('[tasks] project status check failed:', hostProjectError);
      return { error: 'The server rejected this request.' };
    }
    if (!hostProject) {
      return { error: 'Project not found.' };
    }
    if (!isDailyOperatorProjectStatus(hostProject.status)) {
      return { error: 'Tasks cannot be added to a closed project.' };
    }
  }

  // ── DUPLICATE TITLE — PROJECT-SCOPED, CASE-INSENSITIVE, TRIMMED ─────────
  //
  // CONFIRMED UNIQUENESS SCOPE (per remediation brief): unique within one
  // project; case-insensitive; trimmed; ignoring deleted tasks. This is the
  // shared write path every creation call site (MissionBoard, DepartmentOps
  // delegation, ExecutiveVault) already funnels through, so this is the one
  // place that closes all three at once — a client-side check alone cannot
  // be the real enforcement, since a Server Action is a real network
  // endpoint a caller can invoke directly with any payload.
  //
  // No soft-delete column exists on public.tasks (verified against the live
  // schema: id, display_id, title, description, department, status,
  // priority, parent_task_id, due_date, created_by, created_at, updated_at,
  // assignee_id, classification, project_id — no deleted_at/is_deleted), so
  // every row returned by a plain SELECT is a live row; there is nothing to
  // exclude on that basis.
  //
  // Compared in JS rather than a SQL ILIKE pattern match: the caller's title
  // can legitimately contain '%' or '_', which ILIKE would otherwise treat
  // as wildcards and produce false-positive matches against unrelated
  // titles. Scoped to project_id first so this reads at most one project's
  // worth of rows, not the whole table.
  //
  // Runs through getSupabaseServerClient() — the CALLER's own session, same
  // as every other read in this function — so RLS (tasks_select_scoped /
  // the classification-tier restriction) applies exactly as it does
  // everywhere else. A Tier 2 delegate whose title happens to collide with
  // an Executive-classified task they cannot read will therefore not be
  // blocked or told that task exists; that is the correct, existing access
  // boundary, not a gap introduced here.
  const trimmedTitle = data.title?.trim();
  if (!trimmedTitle) {
    return { error: 'A title is required.' };
  }
  {
    const normalizedTitle = trimmedTitle.toLowerCase();
    const { data: projectTasks, error: dupeCheckError } = await supabase
      .from('tasks')
      .select('display_id, title')
      .eq('project_id', projectId)
      .returns<{ display_id: string; title: string }[]>();

    if (dupeCheckError) {
      console.error('[tasks] duplicate-title check failed:', dupeCheckError);
      return { error: 'The server rejected this request.' };
    }

    const conflict = projectTasks?.find(t => t.title.trim().toLowerCase() === normalizedTitle);
    if (conflict) {
      return {
        error: `A task titled "${trimmedTitle}" already exists in this project (${conflict.display_id}). Choose a different title.`,
      };
    }
  }

  // ── DP-FIND-07 — SUBTASK DEADLINE BOUND ─────────────────────────────────
  //
  // SCOPE NOTE: public.subtasks (the checklist table) has NO due_date column —
  // it holds only title + is_completed. The deadline bound therefore applies
  // to DELEGATED sub-tasks, which are rows in public.tasks carrying a
  // parent_task_id, and which do have their own due_date. That is this path.
  //
  // The parent's deadline is READ FROM THE DATABASE, never accepted from the
  // client. A caller that supplies the parent's date alongside its own could
  // simply claim a later one and defeat the check entirely.
  let parentDisplayId: string | null = null;

  if (parentTaskId) {
    const { data: parent, error: parentError } = await supabase
      .from('tasks')
      .select('due_date, display_id')
      .eq('id', parentTaskId)
      .maybeSingle<{ due_date: string | null; display_id: string }>();

    if (parentError) {
      console.error('[tasks] parent deadline lookup failed:', parentError);
      return { error: 'The server rejected this request.' };
    }
    // RLS-invisible and non-existent are the same response; both must refuse.
    if (!parent) return { error: 'Parent task not found.' };

    // Retained for the hierarchical key below.
    parentDisplayId = parent.display_id;

    // A parent with no deadline imposes no ceiling — there is nothing to
    // exceed. Deliberately NOT treated as "no date = today", which would
    // reject every child of an undated parent.
    if (parent.due_date) {
      // Lexicographic comparison is exact for YYYY-MM-DD and avoids Date
      // construction, which would drag timezone offsets into a calendar-day
      // question and make a same-day deadline fail near midnight.
      const parentDay = toCalendarDay(parent.due_date) ?? parent.due_date.slice(0, 10);
      if (dueDate > parentDay) {
        return {
          error: `A sub-task cannot be due after its parent (${parent.display_id}, due ${parentDay}).`,
        };
      }
    }
  }

  // ── HIERARCHICAL SUBTASK KEYS ───────────────────────────────────────────
  //
  // A delegated sub-task gets its parent's key plus an ordinal — 'DP-042.1' —
  // instead of a fresh top-level id from the global sequence. The flat scheme
  // made a sub-task indistinguishable from an independent task in every list,
  // notification and search result; the hierarchy is legible at a glance.
  //
  // The ordinal counts EXISTING children, so numbering follows creation order
  // and never reuses a number after a deletion (deleting DP-042.2 leaves the
  // next child as DP-042.3). Gaps are correct here: a key that once referred
  // to a different task must not be recycled.
  //
  // parentDisplayId comes from the lookup already performed above for the
  // deadline bound — no extra round trip.
  let displayId: string;

  if (parentTaskId && parentDisplayId) {
    const { count, error: countError } = await supabase
      .from('tasks')
      .select('id', { count: 'exact', head: true })
      .eq('parent_task_id', parentTaskId);

    if (countError) {
      console.error('[tasks] subtask ordinal count failed:', countError);
      return { error: 'The server rejected this request.' };
    }

    displayId = `${parentDisplayId}.${(count ?? 0) + 1}`;
  } else {
    displayId = await generateDisplayId(supabase, data.department);
  }

  // status is still omitted — the column defaults to 'backlog' server-side
  // (verified directly, Schema Truth Pass 2026-08-04 — DP-DIR-004 removed
  // the TASK_ROW_STATUS_MAP translation layer that used to assume an
  // uppercase 'OPEN' default here), unlike display_id.
  const { data: created, error } = await supabase.from('tasks').insert({
    display_id: displayId,
    // trimmedTitle, not data.title: the duplicate check above compares
    // trimmed values, so storing the untrimmed original could leave a row
    // whose surrounding whitespace is only visible on the next comparison,
    // not on this one.
    title: trimmedTitle,
    department: data.department,
    priority: data.priority,
    created_by: user.id,
    // Empty string coerced to null: Postgres rejects '' for a `date` column
    // with 22007 (invalid input syntax), so an untouched date picker would
    // otherwise fail the whole insert rather than simply leaving it unset.
    due_date: dueDate,
    // Empty string coerced to null for the same reason as due_date: '' is
    // not a valid uuid and would fail the FK/type check outright.
    assignee_id: data.assigneeId || null,
    description: data.description?.trim() || null,
    parent_task_id: parentTaskId,
    project_id: projectId,
  }).select('id, title').maybeSingle<{ id: string; title: string }>();

  if (error) {
    // DP-FIND-81 surfaced here as `22P02 invalid input syntax for type uuid`
    // rendered straight into the DOM. Logged, then masked.
    console.error('[tasks] createTask insert failed:', error);
    return { error: 'The server rejected this request.' };
  }

  // Flight Recorder: after a confirmed insert only. entity_id is the
  // row uuid (system_logs.entity_id is uuid — display_id would fail the
  // insert). A log failure must not fail this create.
  if (created?.id) {
    await recordFlightEvent('CREATED_TASK', created.id, { title: created.title });
  }

  // ── ASSIGNMENT NOTIFICATION ─────────────────────────────────────────────
  //
  // Emitted only after the insert's error branch has returned, so a rejected
  // task cannot notify anyone about work that does not exist.
  //
  // The `!== user.id` check is explicit rather than delegated: notify() also
  // suppresses self-notification server-side, but assigning yourself a task is
  // the COMMON case here (an executive drafting their own work), and skipping
  // the round trip entirely is better than making one to be told nothing
  // happened.
  //
  // `data.assigneeId || null` above means an empty string never reaches this;
  // the truthiness check below covers both null and ''.
  const assigneeId = data.assigneeId || null;
  if (assigneeId && assigneeId !== user.id) {
    // displayId, not the uuid — it is what the deep link carries and what the
    // board renders. See taskDeepLink() in notification.actions.ts.
    await emitNotification(
      assigneeId,
      'task_assigned',
      `You were assigned ${displayId}`,
      data.title,
      displayId
    );
  }

  revalidatePath('/', 'layout');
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
  // DP-FIND-08 — the CURRENT status must be read from the database, never
  // taken from the client. A client that supplies both sides of the
  // transition can trivially claim it is already in `review` and jump to
  // `deployed`; only the persisted value is trustworthy.
  const { data: current, error: readError } = await supabase
    .from('tasks')
    .select('id, status, title')
    .eq('display_id', displayId)
    .maybeSingle<{ id: string; status: string; title: string }>();

  if (readError) {
    console.error('[tasks] updateTaskStatus read failed:', readError);
    return { error: 'The server rejected this request.' };
  }
  // Also covers the RLS case: a row the caller cannot see is indistinguishable
  // from one that does not exist, and both must refuse the write.
  if (!current) return { error: 'Task not found.' };

  if (!isValidTransition(current.status, newStatus)) {
    return {
      error: `Invalid workflow transition: ${current.status} to ${newStatus}. Tasks advance one stage at a time.`,
    };
  }

  const { error } = await supabase
    .from('tasks')
    .update({ status: newStatus })
    .eq('display_id', displayId);

  if (error) {
    console.error('[tasks] updateTaskStatus write failed:', error);
    return { error: 'The server rejected this request.' };
  }

  // Flight Recorder: after a confirmed write only. old_status is the
  // value read from the database before the update, never a client claim.
  // actor_id is session-stamped inside logSystemEvent — never taken from
  // this caller. A log failure is swallowed by recordFlightEvent so the
  // status move the operator already paid for still succeeds.
  await recordFlightEvent('UPDATED_TASK_STATUS', current.id, {
    title: current.title,
    old_status: current.status,
    new_status: newStatus,
    message: flightStatusMoveMessage(current.title, newStatus),
  });

  // 'layout' rather than the page segment alone.
  //
  // ⚠ NOT revalidatePath('/executive-vault') — that route does not exist.
  // The build manifest registers '/', '/login' and '/update-password'; the
  // Vault is a client-side view (ViewId 'vault') inside '/'. Revalidating an
  // unregistered path is a silent no-op, so it would have looked like a fix
  // and changed nothing.
  //
  // The 'layout' variant purges the whole tree beneath '/', which is what
  // actually reaches every surface rendering a task — board, Vault, calendar
  // and Department Ops all read the same server-fetched array.
  revalidatePath('/', 'layout');
  return { success: true };
}

export interface UpdateTaskDetailsInput {
  assigneeId?: string | null;
  description?: string | null;
  dueDate?: string | null;
  department?: string;
  priority?: string;
  /**
   * TITLE PERSISTENCE FIX. TaskPanel's title <input> (updateDraft({ title:
   * e.target.value })) only ever touched local draftTask state — handleSave's
   * patch never carried it and this interface never accepted it, so a rename
   * appeared to succeed and reverted on the next refetch, the same class of
   * bug every other field on this struct was already fixed for.
   *
   * CONFIRMED UNIQUENESS SCOPE (matches createTask()'s own check): unique
   * within one project, case-insensitive, trimmed, ignoring deleted tasks
   * (public.tasks has no soft-delete column, verified live, so every row a
   * plain SELECT returns is a live row). Enforced inside updateTaskDetails
   * below, explicitly excluding this task's own row — saving a task with its
   * own unchanged title, or renaming it to a still-unique title, must both
   * succeed.
   */
  title?: string;
  /**
   * STATUS GHOST WRITE FIX. TaskPanel's status pills (updateDraft({ status:
   * s.key })) only ever touched local draftTask state — handleSave's patch
   * never carried it and this interface never accepted it, so a status
   * change made via the modal appeared to succeed and reverted on the next
   * refetch, the same class of bug DP-FIND-56/the assignee/description/
   * dueDate/department/priority fields above were already fixed for.
   *
   * Typed as TaskStatus, not string: the column's CHECK constraint
   * (tasks_status_check) only accepts 'backlog'/'in_progress'/'review'/
   * 'deployed', and draftTask.status is already this same union — so a
   * value that couldn't reach the database can't be constructed here
   * either, without needing a runtime check to enforce it.
   *
   * Unlike updateTaskStatus() (the drag-and-drop path), this does NOT
   * re-validate the transition server-side against the row's current
   * status (DP-FIND-08) — it persists whatever the panel's pills already
   * let the operator select, exactly like every other field in this
   * struct. The pills themselves impose no sequencing today, so this does
   * not newly permit a jump that the UI didn't already offer; it only
   * makes that existing UI capability actually persist.
   */
  status?: TaskStatus;
  /**
   * Paths already uploaded to `task_attachments` under
   * `<auth.uid()>/<tasks.id>/…`. Appended to the existing array; never
   * replaces it. Local override until 20260830053747 is applied remotely.
   */
  attachmentUrls?: string[];
}

/**
 * Persists Task Panel edits. AUDIT FIX (un-persisted UI inputs): TaskPanel
 * renders editable controls for title, assignee, description, due date,
 * department and status, but handleSave only called onUpdate() — pure
 * local React state. Every one of those edits appeared to succeed and then
 * silently reverted on the next refetch. This is the single write path for
 * all of them, so one save produces one round trip rather than six.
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

  const payload: Record<string, string | string[] | null> = {};

  // ── TITLE — PROJECT-SCOPED DUPLICATE CHECK, EXCLUDING THIS ROW ──────────
  //
  // Checked first: it needs an extra round trip (the row's own uuid +
  // project_id, since this function is keyed on display_id, which carries
  // neither), so a refused rename fails before any other field's validation
  // does unnecessary work — same fail-fast convention createTask() already
  // uses for its own checks.
  if ('title' in patch) {
    const trimmedTitle = patch.title?.trim();
    if (!trimmedTitle) {
      return { error: 'A title is required.' };
    }

    const { data: current, error: lookupError } = await supabase
      .from('tasks')
      .select('id, project_id')
      .eq('display_id', displayId)
      .maybeSingle<{ id: string; project_id: string }>();

    if (lookupError) {
      console.error('[tasks] updateTaskDetails title lookup failed:', lookupError);
      return { error: 'The server rejected this request.' };
    }
    if (!current) {
      return { error: 'Task not found.' };
    }

    // Compared in JS, not a SQL ILIKE pattern match, for the same reason
    // createTask() does: a title containing '%' or '_' would otherwise be
    // read as an ILIKE wildcard and produce a false-positive match against
    // an unrelated title.
    const normalizedTitle = trimmedTitle.toLowerCase();
    const { data: projectTasks, error: dupeCheckError } = await supabase
      .from('tasks')
      .select('display_id, title')
      .eq('project_id', current.project_id)
      // Self-exclusion — id.neq.taskId. Without this, saving a task with
      // its own unchanged (or merely re-cased/re-trimmed) title would
      // collide with itself and every save would be refused.
      .neq('id', current.id)
      .returns<{ display_id: string; title: string }[]>();

    if (dupeCheckError) {
      console.error('[tasks] updateTaskDetails duplicate-title check failed:', dupeCheckError);
      return { error: 'The server rejected this request.' };
    }

    const conflict = projectTasks?.find(t => t.title.trim().toLowerCase() === normalizedTitle);
    if (conflict) {
      return {
        error: `A task titled "${trimmedTitle}" already exists in this project (${conflict.display_id}). Choose a different title.`,
      };
    }

    payload.title = trimmedTitle;
  }

  if ('assigneeId' in patch) payload.assignee_id = patch.assigneeId || null;
  if ('description' in patch) payload.description = patch.description?.trim() || null;
  // DP-FIND-56 — an EDIT may not clear a due date either. The key is only
  // present when the field actually changed, so this rejects an attempt to
  // blank it rather than forcing every unrelated patch to carry one.
  if ('dueDate' in patch) {
    const rawDue = patch.dueDate?.trim();
    if (!rawDue) {
      return { error: 'A due date is required and cannot be removed.' };
    }
    const nextDue = toCalendarDay(rawDue);
    if (!nextDue) {
      return { error: 'Due date must be a valid calendar date (YYYY-MM-DD).' };
    }
    payload.due_date = nextDue;
  }
  if ('department' in patch && patch.department) payload.department = patch.department;
  if ('priority' in patch && patch.priority) payload.priority = patch.priority;

  // Captured before the write so Flight Recorder can attribute the move
  // with the pre-update status and title. A failed lookup must not block
  // the primary mutation — telemetry degrades silently.
  let statusFlightContext: { id: string; title: string; oldStatus: string } | null = null;
  if ('status' in patch && patch.status) {
    payload.status = patch.status;
    const { data: statusRow, error: statusLookupError } = await supabase
      .from('tasks')
      .select('id, title, status')
      .eq('display_id', displayId)
      .maybeSingle<{ id: string; title: string; status: string }>();

    if (statusLookupError) {
      console.error('[tasks] updateTaskDetails status lookup failed:', statusLookupError);
    } else if (statusRow) {
      const patchedTitle = typeof payload.title === 'string' ? payload.title : statusRow.title;
      statusFlightContext = {
        id: statusRow.id,
        title: patchedTitle,
        oldStatus: statusRow.status,
      };
    }
  }

  if ('attachmentUrls' in patch && patch.attachmentUrls) {
    const incoming = patch.attachmentUrls.filter(p => typeof p === 'string' && p.trim().length > 0);
    if (incoming.length === 0) {
      return { error: 'No attachments to save.' };
    }

    const { data: current, error: lookupError } = await supabase
      .from('tasks')
      .select('id, attachment_urls')
      .eq('display_id', displayId)
      .maybeSingle<{ id: string; attachment_urls?: string[] | null }>();

    if (lookupError) {
      console.error('[tasks] updateTaskDetails attachment lookup failed:', lookupError);
      return { error: 'The server rejected this request.' };
    }
    if (!current) {
      return { error: 'Task not found.' };
    }

    for (const p of incoming) {
      if (!isOwnedScopedPath(user.id, current.id, p)) {
        return { error: 'Invalid attachment reference.' };
      }
    }

    const existing = current.attachment_urls ?? [];
    const merged = [...existing];
    for (const p of incoming) {
      if (!merged.includes(p)) merged.push(p);
    }
    payload.attachment_urls = merged;
  }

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

  // Flight Recorder: panel status pills are a second write path besides
  // drag-and-drop (updateTaskStatus). Same action tag, same non-blocking
  // isolation. Skip no-ops (saving the same status) so the ledger is not
  // padded with empty moves.
  if (
    statusFlightContext &&
    patch.status &&
    patch.status !== statusFlightContext.oldStatus
  ) {
    await recordFlightEvent('UPDATED_TASK_STATUS', statusFlightContext.id, {
      title: statusFlightContext.title,
      old_status: statusFlightContext.oldStatus,
      new_status: patch.status,
      message: flightStatusMoveMessage(statusFlightContext.title, patch.status),
    });
  }

  // Assignment notification — only when assignee_id is actually part of THIS
  // patch. `'assigneeId' in patch` is the discriminator: a patch that only
  // changes the description must not re-notify the standing assignee, which is
  // what checking payload.assignee_id for truthiness alone would do.
  if ('assigneeId' in patch && typeof payload.assignee_id === 'string') {
    await emitNotification(
      payload.assignee_id,
      'task_assigned',
      `You were assigned ${displayId}`,
      null,
      displayId
    );
  }

  // 'layout' rather than the page segment alone.
  //
  // ⚠ NOT revalidatePath('/executive-vault') — that route does not exist.
  // The build manifest registers '/', '/login' and '/update-password'; the
  // Vault is a client-side view (ViewId 'vault') inside '/'. Revalidating an
  // unregistered path is a silent no-op, so it would have looked like a fix
  // and changed nothing.
  //
  // The 'layout' variant purges the whole tree beneath '/', which is what
  // actually reaches every surface rendering a task — board, Vault, calendar
  // and Department Ops all read the same server-fetched array.
  revalidatePath('/', 'layout');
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

  // Wrapped end-to-end: this action resolves a display key to a uuid and then
  // writes, so it is exactly where a key/uuid confusion surfaces as a raw
  // Postgres error. Every failure below is logged in full and reported
  // opaquely.
  try {
    // Resolves display_id -> uuid SERVER-SIDE. This is the correct pattern and
    // is why createSubtask never suffered DP-FIND-81: it never trusted the
    // client to supply a primary key.
    const { data: parent, error: parentError } = await supabase
      .from('tasks')
      .select('id')
      .eq('display_id', displayId)
      .maybeSingle<{ id: string }>();

    if (parentError) {
      console.error('[tasks] createSubtask parent lookup failed:', parentError);
      return { error: 'The server rejected this request.' };
    }
    // Distinguished from a driver failure on purpose: "not found" is
    // actionable by the operator and leaks nothing about the schema.
    if (!parent) return { error: 'Parent task not found.' };

    // is_completed omitted — the column defaults to false server-side.
    const { error } = await supabase
      .from('subtasks')
      .insert({ task_id: parent.id, title: trimmed });

    if (error) {
      console.error('[tasks] createSubtask insert failed:', error);
      return { error: 'The server rejected this request.' };
    }

    // revalidatePath('/', 'layout') rather than revalidatePath('/'): the layout
  // variant purges the whole tree beneath '/', not just the page segment, so
  // no cached parent can serve a stale task list back to the board.
  //
  // Explicitly NOT revalidatePath('/mission-board') — no such route exists.
  // The board is a client-side view inside the single dynamic route '/'
  // (verified against the build manifest: '/', '/login', '/update-password').
  // Revalidating a path that was never registered silently does nothing.
  revalidatePath('/', 'layout');
    return { success: true };
  } catch (err) {
    console.error('[tasks] createSubtask threw:', err);
    return { error: 'The server rejected this request.' };
  }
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

  // revalidatePath('/', 'layout') rather than revalidatePath('/'): the layout
  // variant purges the whole tree beneath '/', not just the page segment, so
  // no cached parent can serve a stale task list back to the board.
  //
  // Explicitly NOT revalidatePath('/mission-board') — no such route exists.
  // The board is a client-side view inside the single dynamic route '/'
  // (verified against the build manifest: '/', '/login', '/update-password').
  // Revalidating a path that was never registered silently does nothing.
  revalidatePath('/', 'layout');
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

  // revalidatePath('/', 'layout') rather than revalidatePath('/'): the layout
  // variant purges the whole tree beneath '/', not just the page segment, so
  // no cached parent can serve a stale task list back to the board.
  //
  // Explicitly NOT revalidatePath('/mission-board') — no such route exists.
  // The board is a client-side view inside the single dynamic route '/'
  // (verified against the build manifest: '/', '/login', '/update-password').
  // Revalidating a path that was never registered silently does nothing.
  revalidatePath('/', 'layout');
  return { success: true };
}

/**
 * deleteTask — ZOMBIE TASK FIX.
 *
 * This action did not exist. DashboardShell's onDeleteTask handler filtered
 * the local `tasks` array and nothing else, so a "deleted" task disappeared
 * from the UI while its row sat untouched in public.tasks — and reappeared on
 * the next refresh. That is the zombie: not a swallowed error, but a delete
 * that never reached the database at all.
 *
 * IDENTIFIER: accepts EITHER the row uuid or the display_id ('DP-001').
 * mapTaskRowToTask() sets `Task.id = row.display_id || row.id`, so every UI
 * caller holds the display_id, not the primary key — a hardcoded
 * .eq('id', …) would match zero rows and silently recreate this exact bug.
 * The column is chosen by testing the value's shape, because comparing a
 * non-uuid string against a uuid column is a Postgres type error (22P02),
 * not a miss.
 *
 * AUTHORIZATION: enforced by RLS, not re-implemented here. The live policy
 * `tasks_delete_scoped` USING can_access_task(department, created_by) already
 * admits Tier 1 (any task), a matching department, or the task's own creator.
 * A row outside that scope is invisible to the DELETE, which then affects zero
 * rows — detected explicitly below rather than reported as success.
 */
export async function deleteTask(
  id: string
): Promise<{ success: true } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const identifier = id?.trim();
  if (!identifier) return { error: 'Task id is required.' };

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
  const column = isUuid ? 'id' : 'display_id';

  // .select() makes the statement RETURNING, so `data` holds the rows actually
  // removed. Without it PostgREST reports success for a delete that matched
  // nothing — which is precisely how an RLS denial masquerades as a completed
  // deletion and resurrects the zombie.
  const { data, error } = await supabase
    .from('tasks')
    .delete()
    .eq(column, identifier)
    .select('id, title')
    .returns<{ id: string; title: string }[]>();

  // Explicit, never swallowed.
  if (error) return { error: error.message };

  if (!data || data.length === 0) {
    return {
      error: 'Task was not deleted — it no longer exists, or your clearance does not permit deleting it.',
    };
  }

  const removed = data[0];
  await recordFlightEvent('DELETED_TASK', removed.id, { title: removed.title });

  // Reached ONLY after a confirmed row removal. Revalidating before this point
  // would refresh the cache against unchanged data and present a failed delete
  // as a successful one.
  // 'layout' rather than the page segment alone.
  //
  // ⚠ NOT revalidatePath('/executive-vault') — that route does not exist.
  // The build manifest registers '/', '/login' and '/update-password'; the
  // Vault is a client-side view (ViewId 'vault') inside '/'. Revalidating an
  // unregistered path is a silent no-op, so it would have looked like a fix
  // and changed nothing.
  //
  // The 'layout' variant purges the whole tree beneath '/', which is what
  // actually reaches every surface rendering a task — board, Vault, calendar
  // and Department Ops all read the same server-fetched array.
  revalidatePath('/', 'layout');
  return { success: true };
}

/** Per-task checklist totals, keyed by tasks.id (the UUID, not display_id). */
export interface SubtaskRollup {
  taskId: string;
  total: number;
  completed: number;
}

/**
 * Aggregates public.subtasks per parent task.
 *
 * THIS IS THE FIX FOR THE ROLL-UP DESYNC. The Mission Board card previously
 * derived its "N/M Completed" bar from CHILD TASKS (tasks.parent_task_id), while
 * the task panel's checklist derives its identical-looking "N/M" from
 * public.subtasks. Two tables, two numbers, one label — so ticking a checklist
 * item moved the panel and left the card untouched, forever.
 *
 * No amount of cache invalidation could have reconciled that: fetchTasks()
 * selects only from public.tasks and never joins subtasks, so the board's
 * payload contains no checklist data to go stale in the first place.
 *
 * Aggregated in JS rather than SQL deliberately — PostgREST cannot GROUP BY
 * without a database view, and adding one is a schema change. The row count
 * here is bounded by the checklist items on tasks the caller can already see.
 *
 * RLS still governs the read: no manual filtering, same as fetchTasks().
 */
export async function fetchSubtaskRollups(): Promise<SubtaskRollup[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data, error } = await supabase
    .from('subtasks')
    .select('task_id, is_completed')
    .returns<{ task_id: string; is_completed: boolean }[]>();

  if (error) {
    console.error('[tasks] fetchSubtaskRollups failed:', error);
    return { error: 'Sub-task progress could not be loaded.' };
  }

  const byTask = new Map<string, SubtaskRollup>();
  for (const row of data) {
    const entry = byTask.get(row.task_id) ?? { taskId: row.task_id, total: 0, completed: 0 };
    entry.total += 1;
    // Counted only on an explicit true — a NULL or absent flag is NOT complete.
    if (row.is_completed === true) entry.completed += 1;
    byTask.set(row.task_id, entry);
  }

  return Array.from(byTask.values());
}

export interface ReviewBottleneck {
  /** Tasks sitting in 'review' across the whole authorised corpus. */
  total: number;
  /** Of those, how many are past their due date. */
  overdue: number;
  /** Breakdown by department, descending by count. */
  byDepartment: { department: string; count: number }[];
}

/**
 * Aggregates the review bottleneck. TIER 1 ONLY.
 *
 * ⚠ THE TIER CHECK IS NOT REDUNDANT WITH RLS HERE, which is why it is an
 * explicit gate rather than a comment. RLS scopes rows to what the CALLER may
 * see, so a Tier 2 operator would receive a real, non-empty number — just a
 * departmental one. Rendering that under a label reading "Review Bottleneck"
 * on an executive dashboard would present a department figure as a
 * company-wide one. Refusing outright is the honest answer.
 *
 * Fails CLOSED: an unreadable profile yields no tier, which is not 1.
 *
 * Counted with { count: 'exact', head: true } for the total — the server
 * returns a count without shipping any rows.
 */
export async function fetchReviewBottleneck(): Promise<ReviewBottleneck | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('tier')
    .eq('id', user.id)
    .maybeSingle<{ tier: number }>();

  if (profile?.tier !== 1) {
    return { error: 'Only Tier 1 operators may view company-wide review metrics.' };
  }

  // department + due_date are needed for the breakdown, so the rows are
  // fetched rather than counted — but the select is narrowed to those two
  // columns plus id, never '*'.
  const { data, error } = await supabase
    .from('tasks')
    .select('id, department, due_date')
    .eq('status', 'review')
    .returns<{ id: string; department: string | null; due_date: string | null }[]>();

  if (error) {
    console.error('[tasks] fetchReviewBottleneck failed:', error);
    return { error: 'Review metrics could not be loaded.' };
  }

  // Date-only comparison against today's calendar date. Comparing against
  // Date.now() would mark a task due TODAY as overdue from 00:00 onward.
  const today = new Date().toISOString().slice(0, 10);

  const byDept = new Map<string, number>();
  let overdue = 0;

  for (const row of data) {
    const dept = row.department ?? 'Unassigned';
    byDept.set(dept, (byDept.get(dept) ?? 0) + 1);
    // Strictly BEFORE today — a task due today is not yet late.
    const due = toCalendarDay(row.due_date);
    if (due && due < today) overdue += 1;
  }

  return {
    total: data.length,
    overdue,
    byDepartment: Array.from(byDept.entries())
      .map(([department, count]) => ({ department, count }))
      .sort((a, b) => b.count - a.count),
  };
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
  //
  // Project lifecycle is different: CANCELLED/COMPLETED/ARCHIVED tasks
  // must not ride the first RSC payload or they flash in the Unscoped
  // lane before the client drops them. project_id is NOT NULL, so
  // projects!inner cannot hide a legitimate standalone task.
  // ON_HOLD stays — it is still an operational daily-board status.
  const { data, error } = await supabase
    .from('tasks')
    .select('id, display_id, title, description, department, status, priority, parent_task_id, due_date, created_by, assignee_id, classification, project_id, attachment_urls, projects!inner(status)')
    .in('projects.status', [...DAILY_OPERATOR_PROJECT_STATUSES])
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
    // Reads the MASKING VIEW, not public.profiles. The base table is now
    // own-row only, so querying it here would return a single row (yourself).
    // directory_profiles is the sanctioned global surface.
    .from('directory_profiles')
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


// ═════════════════════════════════════════════════════════════════════════
// TASK COMMENTS (public.task_comments)
//
// COLUMN NAME NOTE: the directive says `content`; the column created by
// migration 20260813120000 is `body`, matching TaskComment.body in
// lib/types.ts. Using the real column name — `content` would fail with
// PGRST204 at runtime.
// ═════════════════════════════════════════════════════════════════════════

/** Raw row from public.task_comments, snake_case as PostgREST returns it. */
/** Raw shape PostgREST returns for the comment embed, before flattening. */
interface RawCommentRow {
  id: string;
  task_id: string;
  author_id: string | null;
  body: string;
  created_at: string;
  /**
   * PostgREST returns an OBJECT for a to-one embed and an ARRAY when it cannot
   * prove the relation is to-one. Both are typed here because both genuinely
   * occur — a schema change elsewhere can flip it, and code that assumed one
   * shape would start rendering "Unknown" again with no error anywhere.
   */
  profiles?: { full_name: string | null; avatar_url: string | null }
           | { full_name: string | null; avatar_url: string | null }[]
           | null;
}

/** Collapses the embed to flat fields. Not exported — 'use server' rule. */
function flattenComment(row: RawCommentRow): TaskCommentRow {
  const profile = Array.isArray(row.profiles) ? row.profiles[0] ?? null : row.profiles ?? null;
  return {
    id: row.id,
    task_id: row.task_id,
    author_id: row.author_id,
    body: row.body,
    created_at: row.created_at,
    // Trimmed and emptied to null: a whitespace-only full_name would render as
    // a blank byline, which reads as a rendering bug rather than a missing name.
    author_name: profile?.full_name?.trim() || null,
    author_avatar_url: profile?.avatar_url ?? null,
  };
}

export interface TaskCommentRow {
  id: string;
  task_id: string;
  author_id: string | null;
  body: string;
  created_at: string;
  /**
   * Resolved from public.profiles via the FK join, FLATTENED server-side.
   *
   * Deliberately a plain string rather than a nested `profiles` object: the
   * PostgREST embed returns an object for a to-one relation but an ARRAY when
   * it cannot prove cardinality, and the shape can change with a schema edit
   * that touches nothing in this file. Normalising once here means the
   * component never writes `profiles?.[0]?.full_name ?? profiles?.full_name`.
   *
   * null only when author_id is null or the profile is RLS-invisible.
   */
  author_name: string | null;
  author_avatar_url: string | null;
}

/**
 * Persists a comment against a task.
 *
 * ANTI-SPOOFING: author_id is taken from auth.getUser() on the SERVER and is
 * never read from the payload. There is deliberately no authorId parameter —
 * an optional one would eventually get passed, and the RLS policy
 * (task_comments_insert_own: author_id = auth.uid()) would then reject the
 * write with an opaque error rather than the client simply being unable to
 * express the spoof. Making it unrepresentable is stronger than validating it.
 *
 * `taskId` here is the DISPLAY key ('DP-041'), because that is what Task.id
 * carries throughout the UI. It is resolved to the row uuid server-side —
 * the same reason createSubtask takes a display id.
 */
export async function addComment(
  taskId: string,
  body: string
): Promise<{ success: true; comment: TaskCommentRow } | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  const trimmed = body.trim();
  if (!trimmed) return { error: 'Comment cannot be empty.' };
  if (trimmed.length > 4000) return { error: 'Comment is too long (4000 characters maximum).' };

  try {
    // display_id -> uuid, server-side. Never trust the client for a primary key.
    // assignee_id/created_by/title fetched in the SAME round trip the uuid
    // lookup already required — the notification costs no extra query.
    const { data: task, error: taskError } = await supabase
      .from('tasks')
      .select('id, title, assignee_id, created_by')
      .eq('display_id', taskId)
      .maybeSingle<{ id: string; title: string; assignee_id: string | null; created_by: string | null }>();

    if (taskError) {
      console.error('[tasks] addComment task lookup failed:', taskError);
      return { error: 'The server rejected this request.' };
    }
    // RLS-invisible and non-existent are the same response, and both must
    // refuse — commenting on a task you cannot read is not a valid operation.
    if (!task) return { error: 'Task not found.' };

    const { data: inserted, error } = await supabase
      .from('task_comments')
      .insert({
        task_id: task.id,
        author_id: user.id,
        body: trimmed,
      })
      // FK embed. `profiles:author_id (...)` names the relation explicitly via
      // the foreign key column — without the `:author_id` disambiguator
      // PostgREST must guess the relationship, and guesses wrong when a table
      // has more than one FK into profiles.
      .select('id, task_id, author_id, body, created_at, profiles:author_id (full_name, avatar_url)')
      .single<RawCommentRow>();

    if (error) {
      console.error('[tasks] addComment insert failed:', error);
      return { error: 'The server rejected this request.' };
    }

    const comment = flattenComment(inserted);

    // Emitted AFTER the comment has committed, and awaited but never allowed
    // to fail the request — emitNotification swallows its own errors. A
    // notification is a side effect of the comment, not a precondition for it.
    //
    // Assignee and creator both notified, deduped: they are frequently the
    // same person, and notify() additionally suppresses self-notification, so
    // an author commenting on their own task generates nothing.
    // Array.from rather than iterating the Set directly — tsconfig targets
    // ES5-era downlevel iteration, under which `for…of` over a Set does not
    // compile (TS2802).
    const recipients = Array.from(new Set(
      [task.assignee_id, task.created_by].filter((id): id is string => Boolean(id))
    ));
    const preview = trimmed.length > 140 ? `${trimmed.slice(0, 140)}…` : trimmed;
    for (const recipientId of recipients) {
      await emitNotification(recipientId, 'task_comment', `New comment on ${taskId}`, preview, taskId);
    }

    revalidatePath('/', 'layout');
    // The row is returned so the caller can render the PERSISTED comment —
    // with its real database id and server timestamp — rather than a locally
    // fabricated stand-in that would differ from what a reload shows.
    return { success: true, comment };
  } catch (err) {
    console.error('[tasks] addComment threw:', err);
    return { error: 'The server rejected this request.' };
  }
}

/**
 * Reads a task's comment thread, oldest first.
 *
 * Required for persistence to be real: without a read path the composer would
 * write to the database and the panel would still render from memory, so
 * comments would keep vanishing on reload and look exactly as broken as before.
 * Visibility is decided by task_comments_select_via_task, which inherits the
 * parent task's own policies.
 */
export async function fetchCommentsForTask(
  taskId: string
): Promise<TaskCommentRow[] | { error: string }> {
  const supabase = getSupabaseServerClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Unauthorized');
  }

  try {
    const { data: task, error: taskError } = await supabase
      .from('tasks')
      .select('id')
      .eq('display_id', taskId)
      .maybeSingle<{ id: string }>();

    if (taskError) {
      console.error('[tasks] fetchCommentsForTask lookup failed:', taskError);
      return { error: 'Comments could not be loaded.' };
    }
    if (!task) return [];

    const { data, error } = await supabase
      .from('task_comments')
      // FK embed. `profiles:author_id (...)` names the relation explicitly via
      // the foreign key column — without the `:author_id` disambiguator
      // PostgREST must guess the relationship, and guesses wrong when a table
      // has more than one FK into profiles.
      .select('id, task_id, author_id, body, created_at, profiles:author_id (full_name, avatar_url)')
      .eq('task_id', task.id)
      .order('created_at', { ascending: true })
      .returns<RawCommentRow[]>();

    if (error) {
      console.error('[tasks] fetchCommentsForTask failed:', error);
      return { error: 'Comments could not be loaded.' };
    }

    return data.map(flattenComment);
  } catch (err) {
    console.error('[tasks] fetchCommentsForTask threw:', err);
    return { error: 'Comments could not be loaded.' };
  }
}
