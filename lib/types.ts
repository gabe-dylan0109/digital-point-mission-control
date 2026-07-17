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
  tier: string;
  color: string;
  email: string;
  isDeptHead?: boolean;
  emergencyContact?: string;
  profitShare?: number;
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
  assigneeId: string;
  parentTaskId: string | null;
  dueDate?: string;
  description?: string;
  externalUrl?: string;
  projectId?: string;
  unmapped?: boolean;
}


export interface Project {
  id: string;
  label: string;
  tag: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  timestamp: string;
  read?: boolean;
}

export interface ChatThread {
  userId: string;
  name: string;
  initials?: string;
  department?: string;
  unread: number;
  messages: ChatMessage[];
}

export interface ArmoryAsset {
  id: string;
  title: string;
  subtitle: string;
  icon: 'pin' | 'key' | 'database' | 'external';
  url?: string;
  pinned?: boolean;
}

export interface ClientDeal {
  id: string;
  client: string;
  deal: string;
  lastContacted: string;
  nextAction: string;
  stage: 'NEGOTIATION' | 'PENDING' | 'CLOSED';
}

export type ViewId = 'board' | 'armory' | 'timeline' | 'messages' | 'vault';
