export type TaskStatus = 'backlog' | 'in_progress' | 'review' | 'deployed';

/**
 * Task priority — UPPERCASE, matching what public.tasks.priority actually
 * stores (live column default is 'MEDIUM') and the CHECK constraint from
 * 20260801234452_tasks_priority_patch.sql. Deliberately NOT Title-Case:
 * that mismatch previously would have rejected every insert.
 */
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

/** A lightweight checklist item on public.subtasks — distinct from a
 *  delegated sub-task, which is a full Task row carrying its own assignee,
 *  status and department via tasks.parent_task_id. The subtasks table has
 *  only title + is_completed and cannot represent those. */
export interface Subtask {
  id: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  createdAt: string;
}

/**
 * Department — closed taxonomy (Sprint 1).
 * This union is EXHAUSTIVE. Do not invent new departments beyond this set.
 * 'unassigned' is the crash-proof fallback used by normalizeTask() for
 * legacy/missing/unknown department values.
 */
export type Department =
  | 'global'
  | 'software'
  | 'design'
  | 'data'
  | 'comms'
  | 'executive-ops'
  | 'unassigned';

/**
 * DepartmentLabel — the Title-Case display counterpart of Department.
 *
 * These are two DIFFERENT closed sets and conflating them is the whole reason
 * this type exists. `Department` holds the canonical slugs used in the
 * database ('executive-ops'); the values below are what the UI renders and
 * what public.profiles.department / public.tasks.department actually store
 * ('Executive Ops'). They are not the same strings, and one is not derivable
 * from the other by casing alone — 'comms' -> 'Comms & PR'.
 *
 * DEPARTMENTS in lib/data.ts is typed against THIS union, not Department. It
 * is a list of labels, so typing it Department[] would not compile, and
 * converting its values to slugs to make it compile would silently change what
 * every consuming <select> submits.
 *
 * The safety property is identical either way: a misspelt entry is a compile
 * error rather than a filter that silently matches nothing.
 */
export type DepartmentLabel =
  | 'Global'
  | 'Software'
  | 'Design'
  | 'Data'
  | 'Comms & PR'
  | 'Executive Ops'
  | 'Unassigned';

/**
 * @typedef {Object} UserSchema — canonical shared vocabulary for the User model.
 * @property {string} id
 * @property {string} name
 * @property {string} role
 * @property {1|2} tier - 1 = Executive, 2 = Department Lead
 * @property {Department} department
 * @property {string} avatarKey
 *
 * NOTE: The legacy `User` interface below retains its existing fields
 * (initials, color, email, tier as string, etc.) for backward compatibility
 * with existing components. `department` is still typed `string` at the
 * interface level because current seed data uses legacy Title-Case display
 * values (e.g. 'Software', 'Executive Ops') rather than the closed
 * `Department` slugs. Full field migration to the canonical schema above
 * is reserved for a follow-up sprint.
 */
export interface User {
  id: string;
  name: string;
  role: string;
  initials: string;
  department: string;
  /**
   * Transitional: the real Supabase `profiles.tier` column stores this as
   * an integer (1/2/3), while legacy mock data (lib/data.ts's USERS array)
   * still uses the full descriptive string ('Tier 1 — Executive', etc.).
   * Every tier check in this codebase must go through lib/data.ts's
   * tierAsString() before calling .includes('Tier N') — see isExecutive()
   * for the canonical pattern.
   */
  tier: number | string;
  color: string;
  email: string;
  isDeptHead?: boolean;
  emergencyContact?: string;
  profitShare?: number;
  avatarUrl?: string;
}

/**
 * @typedef {Object} TaskSchema — canonical shared vocabulary for the Task model.
 * @property {string} id
 * @property {string} title
 * @property {string} description
 * @property {Department} department
 * @property {string|null} assigneeId
 * @property {string} status
 * @property {string} priority
 * @property {string|null} dueDate
 * @property {string} createdAt
 * @property {string} updatedAt
 *
 * NOTE: The legacy `Task` interface below retains its existing fields for
 * backward compatibility with existing components. `department` remains
 * typed `string` at the interface level (see User note above). The
 * `unmapped` flag is set by normalizeTask() when a task's department could
 * not be resolved against the closed Department taxonomy, and should be
 * rendered as a visible amber "UNMAPPED" chip in the UI.
 */
export interface Task {
  /**
   * DISPLAY KEY ('DP-041'), not the database primary key.
   * mapTaskRowToTask sets `id: row.display_id || row.id`, and the whole UI is
   * built around showing this. It must NEVER be written into a uuid column.
   */
  id: string;
  /**
   * DP-FIND-81 — the real public.tasks.id (uuid).
   *
   * The UUID was previously not carried onto Task at all, so every consumer
   * that needed the primary key reached for `id` and got the display key
   * instead. That is the single root cause of two separate defects:
   *   • WRITE: parent_id received 'DP-002' -> 22P02 invalid input syntax for uuid
   *   • READ:  `t.parentTaskId === task.id` compared a uuid against a display
   *            key and was ALWAYS false, so sub-task roll-ups silently
   *            rendered zero children everywhere.
   *
   * Optional because Task is also constructed in-session before a row exists;
   * every write path must therefore check it rather than assume it.
   */
  rowId?: string;
  title: string;
  status: TaskStatus;
  department: string;
  /**
   * Nullable as of the assignee migration: public.tasks.assignee_id is a
   * real, nullable FK to profiles(id), so "nobody is assigned" is now a
   * representable state rather than being masked by the old created_by
   * fallback. Kept required-but-nullable (not optional) so every
   * construction site must state its intent explicitly — an omitted field
   * would silently read as unassigned.
   */
  assigneeId: string | null;
  parentTaskId: string | null;
  /**
   * public.tasks.created_by (uuid -> profiles.id).
   *
   * The row has always carried this and mapTaskRowToTask has always RECEIVED
   * it, but never bound it — so the client had no way to answer "did I create
   * this?", which is the first half of the top-down edit rule. Without it the
   * lockout can only be evaluated on the server, after a rejected write.
   */
  createdBy: string | null;
  /**
   * public.tasks.priority is NOT NULL with a 'MEDIUM' default, so this is
   * required rather than optional. It previously had no home on this
   * interface at all, which is why the column was written (hardcoded
   * 'MEDIUM') but never read back or shown anywhere.
   */
  priority: TaskPriority;
  /**
   * public.tasks.classification — RBAC axis for the 3D topology.
   * NOT NULL DEFAULT 'standard' at the database, so this is required rather
   * than optional: a task always has a classification, and making it optional
   * would let a construction site omit it and read as undefined downstream.
   *
   * Verified live before plumbing (PostgREST: `select=classification` returns
   * rows, whereas an unknown column returns 42703) — the column exists, so
   * fetchTasks()'s `.select('*')` already carries it over the wire.
   */
  classification: 'standard' | 'executive';
  dueDate?: string;
  description?: string;
  externalUrl?: string;
  /**
   * public.tasks.project_id — NOT NULL at the database as of
   * 20260814120000, so every live task has one. Kept optional on the type
   * only because Task is also constructed in-session before a row exists.
   */
  projectId?: string;
  unmapped?: boolean;
  /** Sprint 12 — references into ARMORY_ASSETS by id. Reference, never duplication. */
  attachmentIds?: string[];
  /**
   * public.tasks.attachment_urls — storage paths in bucket `task_attachments`.
   * Local override until the migration is applied and types are regenerated.
   */
  attachmentUrls?: string[];
  /** Sprint 12 — inline comment thread, newest last. */
  comments?: TaskComment[];
}

/** Sprint 12 — a single task comment, may carry silo-scoped @mentions. */
export interface TaskComment {
  id: string;
  authorId: string;
  /**
   * Author's display name, carried from the profiles join on the comment row.
   *
   * Present because the previous approach — resolving authorId against the
   * assignable-profiles roster — could not work: that roster is DEPARTMENT
   * SCOPED, so any commenter outside the viewer's department resolved to
   * undefined and rendered "Unknown". The name has to travel WITH the comment.
   *
   * Optional so locally-constructed comments still typecheck; null/undefined
   * means genuinely unresolvable, never "not fetched".
   */
  authorName?: string | null;
  body: string;
  mentionedUserIds: string[];
  createdAt: string;
}


/**
 * Canonical soft-delete / clawback statuses for public.projects.status
 * (migration 20260902233610_add_project_status). Live CHECK also still
 * admits ON_HOLD / COMPLETE / ARCHIVED — see lib/project.constants.ts.
 */
export type ProjectStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export interface Project {
  id: string;
  label: string;
  tag: string;
  /** Soft-archive lifecycle. Absent on the legacy display-only Project stub. */
  status?: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
}

/** Sprint 8 — DM canonical schema.
 * @property threadId  Sorted participant pair key: "u-alice__u-bob" (alphabetical).
 * @property authorId  The user who sent this message.
 * @property body      Message content (replaces legacy `text`).
 * @property createdAt ISO-8601 timestamp string.
 */
/**
 * Mirrors public.dm_messages. Field names stay authorId/body (rather than
 * sender_id/content) because the mapping layer translates them once and the
 * whole Messages UI already reads these names — renaming would be churn with
 * no correctness gain. `threadId` is now a real uuid, not the old
 * sorted-participant-pair string key.
 */
export interface DMMessage {
  id: string;
  threadId: string;
  authorId: string;
  body: string;
  createdAt: string;
  /** Client-only delivery flag for optimistic sends. Absent on rows from Postgres. */
  status?: 'sending' | 'sent' | 'error';
  /**
   * public.dm_messages.attachment_url — storage PATH in `message_attachments`.
   * Local override until the migration is applied and types are regenerated.
   */
  attachmentPath?: string | null;
  /** Short-lived signed URL (or blob: preview) for rendering. Never persisted. */
  attachmentUrl?: string | null;
}

/** One row of public.dm_participants. */
export interface DMParticipant {
  threadId: string;
  userId: string;
  joinedAt: string;
  lastReadAt: string | null;
}

/**
 * A thread member as the Messages UI needs them: the id plus that member's
 * own read marker. `lastReadAt` is what drives read receipts — it was
 * previously fetched for the CALLER only and dropped for everyone else, so
 * receipts were impossible to render.
 */
export interface DMThreadParticipant {
  userId: string;
  lastReadAt: string | null;
}

/**
 * Minimal identity for DM rendering, mapped from public.profiles. Narrower
 * than `User` on purpose: profiles has no role/color/tier-string fields, and
 * the messaging surface only ever needs a name, initials, department (for the
 * avatar colour) and an optional photo.
 */
export interface DMProfile {
  id: string;
  name: string;
  initials: string;
  department: string;
  avatarUrl: string | null;
}

/** A bilateral DM thread between exactly two participants. */
export interface DMThread {
  /** public.dm_threads.id — a uuid. Was previously a sorted-pair string key. */
  threadId: string;
  /**
   * Now a plain array rather than a 2-tuple: dm_participants imposes no
   * two-person ceiling, so typing it as a pair would have been a fiction the
   * schema does not enforce. Derived from `participants` in the mapper —
   * kept because most call sites only need membership, not read markers.
   */
  participantIds: string[];
  /** Full membership including each member's read marker (read receipts). */
  participants: DMThreadParticipant[];
  /** True when the thread has more than two members. */
  isGroup: boolean;
  /**
   * public.dm_threads.name — operator-supplied group title.
   * NULL for unnamed groups and ALWAYS null for 1:1 threads (the RPC discards
   * a name on a two-person thread). Consumers fall back to comma-separated
   * participant names.
   */
  name: string | null;
  messages: DMMessage[];
  /** True when older pages exist beyond the loaded window. */
  hasMoreHistory?: boolean;
  /** Derived per-viewer from dm_participants.last_read_at — not a column. */
  unread: number;
}

export type ArmoryIcon = 'pin' | 'key' | 'database' | 'external';

/**
 * Mirrors public.armory_assets (see 20260806223658_add_armory_assets.sql).
 * `url` and `department` are nullable rather than optional now that they are
 * real nullable columns — an omitted key and an explicit NULL are the same
 * thing at the database, and making that explicit stops a construction site
 * from silently leaving a field unset.
 */
export interface ArmoryAsset {
  id: string;
  title: string;
  subtitle: string;
  icon: ArmoryIcon;
  url: string | null;
  pinned: boolean;
  /** Title-Case department label, silo-scoped like Task.department. NULL = Tier-1 exclusive, mirroring selectVisibleTasks(). */
  department: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AuditLogType =
  | 'STATUS_UPDATE'
  | 'ACCESS_DENIED'
  | 'COMMENT_ADDED'
  | 'TASK_ASSIGNED'
  | 'MENTION';

/**
 * Mirrors public.audit_logs (see 20260806233107_add_audit_logs.sql). Moved
 * here from lib/data.ts now that it is a real table rather than a shape
 * describing a local array.
 *
 * `taskId` holds a display_id ('DP-001'), not a uuid — Task.id IS display_id
 * throughout this app, and selectNotifications() compares against it.
 * `timestamp` maps from created_at.
 */
export interface AuditLogEntry {
  id: string;
  type: AuditLogType;
  taskId?: string;
  message: string;
  timestamp: string;
  /** Set on MENTION entries; the notification is scoped to this user, not the task's assignee. */
  mentionedUserId?: string;
  actorId?: string | null;
}

export type ComplianceStatus = 'UPCOMING' | 'DUE SOON' | 'COMPLIANT' | 'OVERDUE';

/**
 * Mirrors public.compliance_records (see
 * 20260806222134_add_compliance_records.sql). Moved here from lib/data.ts,
 * where it sat beside the mock seed array it described.
 *
 * `amount` is a canonical numeric(12,2) DECIMAL STRING ('1250.50'), never a
 * JS number (binary float corrupts scale) and never display text ('₵6,120').
 * Parsing happens once in the Server Action; formatting is applied on the
 * way out via ghs().
 */
export interface ComplianceRecord {
  id: string;
  obligation: string;
  authority: string;
  due: string;
  /** Canonical two-decimal string matching numeric(12,2), e.g. '1250.50'. */
  amount: string;
  status: ComplianceStatus;
  createdAt: string;
  updatedAt: string;
}

export type ClientStage = 'NEGOTIATION' | 'PENDING' | 'CLOSED';

/**
 * Mirrors public.client_deals exactly (see
 * 20260806191532_add_client_deals.sql). Previously this described a
 * mock-only shape with no `ownerId` and no timestamps — ExecutiveVault had
 * to declare its own local ClientDealRecord to add the owner field.
 * ownerId is nullable because owner_id is ON DELETE SET NULL.
 */
export interface ClientDeal {
  id: string;
  client: string;
  deal: string;
  lastContacted: string;
  nextAction: string;
  stage: ClientStage;
  ownerId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ViewId = 'board' | 'armory' | 'timeline' | 'messages' | 'vault' | 'ops' | 'finance' | 'recorder';

/**
 * Mirrors public.system_logs (Flight Recorder). Distinct from
 * AuditLogEntry / public.audit_logs: this is the executive operations
 * ledger (actor + action + entity + metadata), not the notification-
 * driving task telemetry stream.
 */
export interface SystemLogEntry {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
}

/**
 * public.payroll_runs.status CHECK (DRAFT | EXECUTED).
 * Staged in 20260903103300_payroll_distribution_architecture.sql.
 */
export type PayrollRunStatus = 'DRAFT' | 'EXECUTED';

/**
 * Mirrors public.payroll_runs. Monetary fields are numeric(12,2) at the
 * database; callers must not coerce them through JS binary float on write.
 */
export interface PayrollRun {
  id: string;
  title: string;
  totalDistributablePool: number;
  corporateRetention: number;
  status: PayrollRunStatus;
  createdAt: string;
}

/**
 * Mirrors public.payroll_distributions. runId CASCADE-deletes with the
 * parent run; profileId is RESTRICT so a paid operator cannot be dropped.
 */
export interface PayrollDistribution {
  id: string;
  runId: string;
  profileId: string;
  amount: number;
  notes: string | null;
  createdAt: string;
}
