export type TaskStatus = 'backlog' | 'in_progress' | 'review' | 'deployed';

/**
 * Department — closed taxonomy (Sprint 1).
 * This union is EXHAUSTIVE. Do not invent new departments beyond this set.
 * 'unassigned' is the crash-proof fallback used by normalizeTask() for
 * legacy/missing/unknown department values.
 */
export type Department =
  | 'software'
  | 'design'
  | 'data'
  | 'comms'
  | 'executive-ops'
  | 'unassigned';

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
  id: string;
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
  dueDate?: string;
  description?: string;
  externalUrl?: string;
  projectId?: string;
  unmapped?: boolean;
  /** Sprint 12 — references into ARMORY_ASSETS by id. Reference, never duplication. */
  attachmentIds?: string[];
  /** Sprint 12 — inline comment thread, newest last. */
  comments?: TaskComment[];
}

/** Sprint 12 — a single task comment, may carry silo-scoped @mentions. */
export interface TaskComment {
  id: string;
  authorId: string;
  body: string;
  mentionedUserIds: string[];
  createdAt: string;
}


export interface Project {
  id: string;
  label: string;
  tag: string;
}

/** Sprint 8 — DM canonical schema.
 * @property threadId  Sorted participant pair key: "u-alice__u-bob" (alphabetical).
 * @property authorId  The user who sent this message.
 * @property body      Message content (replaces legacy `text`).
 * @property createdAt ISO-8601 timestamp string.
 */
export interface DMMessage {
  id: string;
  threadId: string;
  authorId: string;
  body: string;
  createdAt: string;
}

/** A bilateral DM thread between exactly two participants. */
export interface DMThread {
  threadId: string;                  // deterministic sorted-pair key
  participantIds: [string, string];  // [smaller-id, larger-id]
  messages: DMMessage[];
  unread: number;                    // unread count from the current viewer's perspective
}

export interface ArmoryAsset {
  id: string;
  title: string;
  subtitle: string;
  icon: 'pin' | 'key' | 'database' | 'external';
  url?: string;
  pinned?: boolean;
  /** Sprint 12 — legacy Title-Case department label, silo-scoped like Task.department. Missing = Tier-1 exclusive, mirroring selectVisibleTasks(). */
  department?: string;
}

export interface ClientDeal {
  id: string;
  client: string;
  deal: string;
  lastContacted: string;
  nextAction: string;
  stage: 'NEGOTIATION' | 'PENDING' | 'CLOSED';
}

export type ViewId = 'board' | 'armory' | 'timeline' | 'messages' | 'vault' | 'ops' | 'finance';
