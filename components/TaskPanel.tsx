'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Task, TaskComment, TaskStatus, TaskPriority, User, ArmoryAsset } from '../lib/types';
import { fetchArmoryAssets, fetchArmoryDocuments, getSignedStorageUrls, type ArmoryDocumentRow } from '../app/actions/armory.actions';
import { createBrowserClient } from '@supabase/ssr';

/** Canonical priority vocabulary — uppercase, matching the DB column. */
const TASK_PRIORITIES: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

// Both mirror components/KnowledgeVault.tsx exactly, so the same document
// renders identically whether it is opened from a task or from the Vault.
// armory_documents stores clearance as an INTEGER (minimum_tier), not the
// 'Tier N' string the deleted mock SOPDocument shape used.
/**
 * Audience tag, mirroring KnowledgeVault. The old "Tier N Clearance" pill
 * advertised the classification lattice; this says who the document is for.
 * Clearance is still enforced by RLS, just no longer displayed.
 */
function audienceTag(audience: 'global' | 'departmental' | undefined, department: string) {
  return audience === 'global'
    ? { label: 'Global', className: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400' }
    : { label: `Internal: ${DEPARTMENT_LABELS[toDepartmentSlug(department)] ?? department}`,
        className: 'border-cyan-500/50 bg-cyan-500/10 text-cyan-400' };
}

function formatUpdated(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
}
import {
  DEPARTMENT_LABELS, normalizeTask, isExecutive, findDuplicateTaskTitle,
  resolveTaskAttachments, toDepartmentSlug, tierAsString, canEditTaskFields, type AuditLogEntry,
} from '../lib/data';
import {
  fetchAssignableProfiles, updateTaskDetails,
  fetchSubtasksForTask, createSubtask, updateSubtaskStatus, deleteSubtask,
  addComment, fetchCommentsForTask,
  type AssignableProfileRow, type UpdateTaskDetailsInput, type SubtaskRow,
} from '../app/actions/task.actions';
import {
  CircleDashed, Timer, Eye, CheckCircle2, X, AlertTriangle,
  Package, MessageSquare, Lock, Pin, Key, Database, ExternalLink, BookOpen, FileX2,
  Paperclip, Download, Loader2, Upload,
} from 'lucide-react';
import { SOPContent } from './KnowledgeVault';
import { safeHref } from '../lib/safe-url';
import {
  ATTACHMENT_ACCEPT, validateAttachmentFile, buildOwnedScopedPath,
  filenameFromStoragePath, isImageAttachment,
} from '../lib/storage-upload';

const ALL_STATUSES: { key: TaskStatus; label: string; tier3Label?: string; icon: React.ElementType }[] = [
  { key: 'backlog',     label: 'Backlog',     icon: CircleDashed },
  { key: 'in_progress', label: 'In Progress', icon: Timer },
  { key: 'review',      label: 'Review',      icon: Eye },
  { key: 'deployed',    label: 'Deployed',    tier3Label: 'Completed', icon: CheckCircle2 },
];

// Department UI chips render off the closed taxonomy (lib/types#Department)
// via DEPARTMENT_LABELS — the single source of truth for display labels.
const DEPARTMENTS = Object.values(DEPARTMENT_LABELS).filter(label => label !== DEPARTMENT_LABELS.unassigned);

const ASSET_ICON_MAP = { pin: Pin, key: Key, database: Database, external: ExternalLink };

const TABS: { key: 'details' | 'files' | 'comments'; label: string; icon: React.ElementType }[] = [
  { key: 'details',  label: 'Details',  icon: CircleDashed },
  { key: 'files',    label: 'Files',    icon: Package },
  { key: 'comments', label: 'Comments', icon: MessageSquare },
];

interface TaskPanelProps {
  task: Task;
  currentUser: User;
  dark: boolean;
  showDelete?: boolean;
  onClose: () => void;
  onUpdate: (task: Task) => void;
  onDelete?: (id: string) => void;
  /** Optional — only the Mission Board wires this up. Other TaskPanel hosts (Executive Vault, Timeline) still work; mentions there just won't reach the notification feed. */
  onAddAuditEntry?: (entry: AuditLogEntry) => void;
  /** Optional deep-link target tab, e.g. a MENTION/COMMENT_ADDED notification opening straight to Comments. Defaults to 'details' when omitted. */
  initialTab?: 'details' | 'files' | 'comments';
  /**
   * The host's already-loaded, live task list — needed for the project-scoped
   * duplicate-title pre-submit check on rename (findDuplicateTaskTitle). Every
   * host that renders TaskPanel already holds this array locally, so this is
   * a pass-through, not a new fetch.
   */
  tasks: Task[];
}

/** Escapes regex metacharacters so a user's display name can be used safely inside a RegExp. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Re-derives which of the silo-scoped candidates are actually @mentioned in
 * the final comment body. Deliberately re-parsed from the submitted text
 * (rather than trusted from popover-selection state) so a mention that was
 * later deleted from the text never fires a notification.
 */
// Narrowed to the mention-candidate shape: candidates come from
// public.profiles, which has no role/initials/tier columns.
function deriveMentionedUserIds(body: string, candidates: { id: string; name: string }[]): string[] {
  const found: string[] = [];
  for (const user of candidates) {
    const pattern = new RegExp(`@${escapeRegExp(user.name)}\\b`);
    if (pattern.test(body)) found.push(user.id);
  }
  return found;
}

export default function TaskPanel({ task, currentUser, dark, showDelete, onClose, onUpdate, onDelete, onAddAuditEntry, initialTab, tasks }: TaskPanelProps) {
  const panel = dark ? 'bg-bgPanel border-zinc-800' : 'bg-bgOffWhite border-zinc-400';
  const input = dark ? 'bg-bgInput border-zinc-800 text-white' : 'bg-zinc-300 border-zinc-400 text-zinc-900';
  const label = dark ? 'text-zinc-400' : 'text-zinc-600';

  // normalizeTask() guarantees a crash-proof default: any task with a
  // missing/unknown department is coerced to 'Unassigned' + unmapped: true.
  const [draftTask, setDraftTask] = useState<Task>(() => normalizeTask(task));
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [attachBusy, setAttachBusy] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [signedAttachments, setSignedAttachments] = useState<Record<string, string>>({});
  const attachInputRef = useRef<HTMLInputElement>(null);
  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ),
    []
  );
  /**
   * TITLE PERSISTENCE FIX. Surfaces a rejected save (duplicate title, or any
   * other server-side refusal) so the operator sees why nothing changed.
   * Previously handleSave had no error state at all: onUpdate()+onClose()
   * ran unconditionally even after a server error, so a rejected save still
   * closed the panel and displayed the rejected draft as if it had
   * persisted.
   */
  const [saveError, setSaveError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'details' | 'files' | 'comments'>(initialTab ?? 'details');

  // Drawer slide-in / backdrop fade-in — starts in the "hidden" position on
  // mount, then flips to "entered" one frame later so the Tailwind
  // transition classes actually animate rather than snapping instantly.
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, []);

  // Same mount-then-animate trick for the Delete Confirmation modal's fade-in.
  const [deleteModalEntered, setDeleteModalEntered] = useState(false);
  useEffect(() => {
    if (!showDeleteConfirm) {
      setDeleteModalEntered(false);
      return;
    }
    const id = requestAnimationFrame(() => setDeleteModalEntered(true));
    return () => cancelAnimationFrame(id);
  }, [showDeleteConfirm]);

  // ── Comments / @mention composer state (Sprint 12) ────────────────────────
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  const [commentDraft, setCommentDraft] = useState('');
  /**
   * PERSISTENT COMMENTS. `draftTask.comments` was in-memory only — a comment
   * lived until the next reload and then disappeared, which read as data loss.
   * These now mirror public.task_comments and are refetched on mount.
   */
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentError, setCommentError] = useState<string | null>(null);
  /** Guards against double-submit; also drives the button's busy label. */
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = useState<number | null>(null);

  // Mention candidate pool — strict department silo, no Tier 1 bypass.
  // This intentionally does NOT call selectAssignableUsers(): that helper
  // returns the full USERS roster for executives (correct for reassigning a
  // task, where Tier 1 legitimately needs cross-department reach), but
  // comment mentions are a stricter, department-only channel — an
  // executive commenting on a Software task must only ever see Software
  // personnel, never the whole company directory. Department match is
  // against draftTask.department (the live-edited value), not the original
  // task prop, so the pool updates immediately if the department field is
  // changed before commenting. The ONLY source for both the popover list
  // and what counts as a real mention on submit — never widened
  // client-side.

  // ── Files tab — resolve attachmentIds by reference against ARMORY_ASSETS,
  // respecting the same silo rule as task visibility. Never throws on a
  // stale/unresolvable id.
  // Live public.armory_assets, replacing the module-level ARMORY_ASSETS mock
  // that resolveTaskAttachments() used to close over. Fetched once per panel
  // mount; an empty array simply resolves every attachment to 'missing',
  // which is the correct answer while the fetch is in flight.
  const [armoryAssets, setArmoryAssets] = useState<ArmoryAsset[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchArmoryAssets()
      .then(result => {
        if (cancelled || 'error' in result) return;
        setArmoryAssets(result);
      })
      .catch(() => { /* Files tab degrades to 'missing'; no throw */ });
    return () => { cancelled = true; };
  }, []);

  const resolvedAttachments = useMemo(
    () => resolveTaskAttachments(currentUser, draftTask, armoryAssets),
    [currentUser, draftTask, armoryAssets]
  );

  const hostedPaths = draftTask.attachmentUrls ?? [];

  useEffect(() => {
    const paths = draftTask.attachmentUrls ?? [];
    if (paths.length === 0) {
      setSignedAttachments({});
      return;
    }
    let cancelled = false;
    getSignedStorageUrls('task_attachments', paths)
      .then(map => { if (!cancelled) setSignedAttachments(map); })
      .catch(() => { if (!cancelled) setSignedAttachments({}); });
    return () => { cancelled = true; };
  }, [draftTask.attachmentUrls]);

  // Linked SOPs — LIVE public.armory_documents, replacing the fabricated
  // SOP_DOCUMENTS wiki array (W-2). Same source and same fetch the Knowledge
  // Vault already reads, so a document opened from a task and the same
  // document opened from the Vault are now genuinely the same record rather
  // than two divergent texts.
  const [armoryDocuments, setArmoryDocuments] = useState<ArmoryDocumentRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchArmoryDocuments()
      .then(result => {
        if (cancelled || 'error' in result) return;
        setArmoryDocuments(result);
      })
      .catch(() => { /* Linked SOPs degrades to the empty state; no throw */ });
    return () => { cancelled = true; };
  }, []);

  // Department relevance only. Clearance is deliberately NOT re-filtered
  // here: RLS on armory_documents (get_user_tier() <= minimum_tier) already
  // excluded anything above the caller's clearance before it crossed the
  // wire, exactly as KnowledgeVault.tsx documents. Re-applying a tier filter
  // client-side against a possibly-stale currentUser.tier could only ever
  // hide documents the database already cleared — it cannot add safety.
  const linkedSops = useMemo(() => {
    const slug = toDepartmentSlug(draftTask.department);
    return armoryDocuments.filter(d => d.department && toDepartmentSlug(d.department) === slug);
  }, [armoryDocuments, draftTask.department]);
  const [previewSopId, setPreviewSopId] = useState<string | null>(null);
  const previewSop = linkedSops.find(d => d.id === previewSopId) ?? null;

  // Live public.profiles read, replacing the mock-USERS-backed
  // selectAssignableUsers() this dropdown used before. Refetched whenever
  // draftTask.department changes since the server applies the Tier 2 "hard
  // exclusion" department filter itself (see fetchAssignableProfiles'
  // own doc comment) — for an executive caller the server always returns
  // the full roster regardless of the department argument, so this list is
  // also what the department-change remap logic below filters client-side.
  const [assignableProfiles, setAssignableProfiles] = useState<AssignableProfileRow[]>([]);
  const [profilesError, setProfilesError] = useState<string | null>(null);
  /**
   * TOP-DOWN LOCKOUT. Evaluated from the roster this panel already loads —
   * AssignableProfileRow carries `tier`, so no extra query is needed.
   *
   * While the roster is still resolving the map is empty, canEditTaskFields()
   * cannot resolve the creator's tier, and it fails CLOSED — fields stay
   * locked for that moment rather than flashing editable and then disabling,
   * which would invite an edit the operator then loses.
   */
  /** DP-FIND-51 — true while the roster is in flight; gates the select and Save. */
  const [isLoadingProfiles, setIsLoadingProfiles] = useState(true);

  // C-2 FIX: mention candidates now come from the SAME live
  // `assignableProfiles` roster this panel already fetches from
  // public.profiles, replacing lib/data.ts's mock USERS. Mock ids
  // ('u-kwame') are not UUIDs, so any mention that reached the ledger wrote
  // an invalid mentioned_user_id — a real FK into profiles(id). Guardrail #1
  // and #2 both satisfied: every candidate id is a live profiles UUID, and
  // it is that id which flows into the audit entry below.
  //
  // fetchAssignableProfiles already department-scopes server-side for
  // non-executives; the explicit department filter is retained so a Tier 1
  // caller (who receives the full roster by design) still mentions only
  // within the task's own department — preserving the original strict
  // department-silo rule for comments.
  const tierById = useMemo(
    () => new Map(assignableProfiles.map(p => [p.id, p.tier])),
    [assignableProfiles]
  );

  /** True when this operator may change title / priority / due date. */
  const canEditFields = useMemo(
    () => canEditTaskFields(currentUser, draftTask, tierById),
    [currentUser, draftTask, tierById]
  );

  const handleAttachFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    if (!task.rowId) {
      setAttachError('This task has no database id, so a file cannot be attached.');
      return;
    }
    if (!canEditFields) {
      setAttachError('You do not have permission to attach files to this task.');
      return;
    }

    const files = Array.from(list);
    setAttachBusy(true);
    setAttachError(null);

    const uploaded: string[] = [];
    try {
      for (const file of files) {
        const check = validateAttachmentFile(file);
        if ('error' in check) {
          setAttachError(check.error);
          setAttachBusy(false);
          return;
        }
        const path = buildOwnedScopedPath(currentUser.id, task.rowId, file.name);
        const { error: uploadError } = await supabase.storage
          .from('task_attachments')
          .upload(path, file, { upsert: false, contentType: check.mime });
        if (uploadError) {
          setAttachError(`Upload failed: ${uploadError.message}`);
          setAttachBusy(false);
          return;
        }
        uploaded.push(path);
      }

      const result = await updateTaskDetails(task.id, { attachmentUrls: uploaded });
      if ('error' in result) {
        setAttachError(result.error);
        setAttachBusy(false);
        return;
      }

      const existing = draftTask.attachmentUrls ?? [];
      const merged = [...existing];
      for (const p of uploaded) {
        if (!merged.includes(p)) merged.push(p);
      }
      const next = { ...draftTask, attachmentUrls: merged };
      setDraftTask(next);
      onUpdate(next);
    } catch (err) {
      console.error('[TaskPanel] attachment upload threw:', err);
      setAttachError('The file could not be attached. Please try again.');
    } finally {
      setAttachBusy(false);
      if (attachInputRef.current) attachInputRef.current.value = '';
    }
  };

  const assignableUsers = useMemo(
    () => assignableProfiles
      .filter(p => p.department === draftTask.department && p.id !== currentUser.id)
      .map(p => ({ id: p.id, name: p.full_name })),
    [assignableProfiles, draftTask.department, currentUser.id]
  );

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return assignableUsers.filter(u => u.name.toLowerCase().startsWith(q));
  }, [assignableUsers, mentionQuery]);

  const mentionOpen = mentionQuery !== null && mentionCandidates.length > 0;


  // ── Subtasks (public.subtasks) — true DB-backed CRUD ──────────────────
  const [subtasks, setSubtasks] = useState<SubtaskRow[]>([]);
  const [subtaskDraft, setSubtaskDraft] = useState('');
  const [subtaskBusy, setSubtaskBusy] = useState(false);
  const [subtaskError, setSubtaskError] = useState<string | null>(null);

  const loadSubtasks = useCallback(async () => {
    const result = await fetchSubtasksForTask(task.id);
    if ('error' in result) {
      setSubtaskError(result.error);
      return;
    }
    setSubtaskError(null);
    setSubtasks(result);
  }, [task.id]);

  useEffect(() => {
    loadSubtasks();
  }, [loadSubtasks]);

  // Each mutation refetches rather than patching local state optimistically:
  // the server action already calls revalidatePath, but this panel receives
  // its subtasks from its own fetch rather than a server-rendered prop, so
  // an explicit reload is what actually reflects the write on screen.
  const handleAddSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = subtaskDraft.trim();
    if (!title) return;
    setSubtaskBusy(true);
    const result = await createSubtask(task.id, title);
    if ('error' in result) setSubtaskError(result.error);
    else {
      setSubtaskDraft('');
      await loadSubtasks();
    }
    setSubtaskBusy(false);
  };

  const handleToggleSubtask = async (sub: SubtaskRow) => {
    setSubtaskBusy(true);
    const result = await updateSubtaskStatus(sub.id, !sub.is_completed);
    if ('error' in result) setSubtaskError(result.error);
    else await loadSubtasks();
    setSubtaskBusy(false);
  };

  const handleDeleteSubtask = async (subtaskId: string) => {
    setSubtaskBusy(true);
    const result = await deleteSubtask(subtaskId);
    if ('error' in result) setSubtaskError(result.error);
    else await loadSubtasks();
    setSubtaskBusy(false);
  };

  useEffect(() => {
    let cancelled = false;
    // DP-FIND-51 — this refetches on every department change, so the window
    // where the roster is stale-or-empty recurs throughout the panel's life,
    // not just on mount. The flag gates the select and Save for that window.
    setIsLoadingProfiles(true);
    fetchAssignableProfiles(draftTask.department)
      .then(result => {
        if (cancelled) return;
        if ('error' in result) {
          setProfilesError(result.error);
          setAssignableProfiles([]);
        } else {
          setProfilesError(null);
          setAssignableProfiles(result);
        }
      })
      .catch(err => {
        if (cancelled) return;
        // DP-FIND-63 — masked.
        console.error('[TaskPanel] fetchAssignableProfiles threw:', err);
        setProfilesError('Assignable personnel could not be loaded.');
        setAssignableProfiles([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingProfiles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [draftTask.department]);

  /**
   * DP-FIND-52 — drop an assignee who is not in the freshly-loaded roster.
   *
   * Reassigning a task to another department leaves draftTask.assigneeId
   * pointing at someone from the PREVIOUS department. The select renders
   * blank (no matching option) while state still holds the old id, and saving
   * then writes a cross-department assignment the UI never showed.
   *
   * Deliberately waits for isLoadingProfiles to clear: during the fetch the
   * roster is legitimately empty, and clearing then would wipe a valid
   * assignee on every department change before the replacement list arrives.
   *
   * GHOST-ASSIGNEE FIX (assignee display/persistence defect). This effect
   * used to run on EVERY assignableProfiles/isLoadingProfiles change,
   * including the panel's very first load — not just an actual in-session
   * department edit. For a Tier 2/3 viewer, fetchAssignableProfiles() is
   * server-scoped to the task's own department (see below), so a task whose
   * assignee sits in a different department (a Tier 1 cross-department
   * assignment; nothing here requires the department to have been touched
   * in THIS session) never appears in that roster. The unguarded effect
   * read that absence as "stale, clear it" on mount and nulled a perfectly
   * valid, freshly-persisted draftTask.assigneeId — which then got written
   * back as an unassignment the moment the user saved ANY other field
   * (status, description, priority…), since handleSave only omits
   * assigneeId from the patch when it's unchanged from the original task.
   * The `draftTask.department === task.department` guard below restores
   * the original, narrower intent: only drop the assignee when the operator
   * has actually changed the department in this editing session, which is
   * the one case where "not in the new roster" genuinely means stale.
   */
  useEffect(() => {
    if (isLoadingProfiles) return;
    if (draftTask.department === task.department) return;
    setDraftTask(prev => {
      if (!prev.assigneeId) return prev;
      return assignableProfiles.some(p => p.id === prev.assigneeId)
        ? prev
        : { ...prev, assigneeId: null };
    });
  }, [assignableProfiles, isLoadingProfiles, draftTask.department, task.department]);

  // Known display limitation (unchanged by the fix above): for a Tier 2/3
  // viewer, assignableProfiles is server-scoped to the task's own
  // department, so a cross-department assignee still won't resolve to a
  // `AssignableProfileRow` here. draftTask.assigneeId itself is no longer
  // corrupted (see the effect above), so the value survives a save/refresh
  // intact — but the read-only badge below cannot show that person's name
  // from this scoped list alone, and is handled as an honest "Assigned"
  // state rather than a false "Unassigned" one (see below).
  const assignee = assignableProfiles.find(p => p.id === draftTask.assigneeId);

  // Accountability Doctrine, reconciled with TimelineCalendar.tsx's drag-
  // and-drop reschedule gate: Tier 1 may edit any due date. Tier 2 may edit
  // their team's due dates but never their own — checked against
  // draftTask.assigneeId (this file's established convention for reading
  // the task's current state, e.g. fetchAssignableProfiles(draftTask.
  // department) above), not the original `task` prop, though the
  // two are equivalent here since only Tier 1 can ever change assigneeId
  // and Tier 1 is unconditionally allowed regardless. Tier 3 may never
  // edit. currentUser.tier is a string like 'Tier 1 — Executive', not a
  // numeric 1/2/3 — checked via the same substring convention as
  // isExecutive() and every other tier check in this codebase. Plain `===`
  // comparisons here can't throw on an undefined/null assigneeId or
  // currentUser — both are non-optional on the Task/User types, and even
  // if either were absent at runtime, equality against undefined just
  // evaluates to false rather than crashing.
  const isTier1 = tierAsString(currentUser.tier).includes('Tier 1');
  const isTier2 = tierAsString(currentUser.tier).includes('Tier 2');
  const canEditDueDate = isTier1 || (isTier2 && draftTask.assigneeId !== currentUser.id);

  const updateDraft = (patch: Partial<Task>) => {
    setDraftTask(prev => ({ ...prev, ...patch }));
  };

  const handleSave = async () => {
    setSaveError(null);

    // Defense: Guard clause against unauthorized mutation. assignableProfiles
    // is already server-filtered to the caller's own department for a
    // non-executive (see fetchAssignableProfiles), so checking membership
    // against it directly reproduces the same "hard exclusion" the old
    // selectAssignableUsers()-based check enforced, without recomputing it
    // client-side. Unassigning (null) is always permitted — it grants no
    // access to anyone.
    if (!isExecutive(currentUser)) {
      if (
        draftTask.assigneeId !== task.assigneeId &&
        draftTask.assigneeId !== null &&
        !assignableProfiles.find(p => p.id === draftTask.assigneeId)
      ) {
        console.error('ACCESS_DENIED: Unauthorized reassignment attempt');
        return;
      }
    }

    // Persist every changed field in one round trip. Previously this
    // function only called onUpdate() — pure local React state — so
    // assignee, description, due date, department, status and title edits
    // all appeared to succeed and then silently reverted on the next
    // refetch. Only changed keys are included, so an unrelated save cannot
    // null out other fields.
    const patch: UpdateTaskDetailsInput = {};
    if (draftTask.assigneeId !== task.assigneeId) patch.assigneeId = draftTask.assigneeId;
    if (draftTask.description !== task.description) patch.description = draftTask.description ?? null;
    if (draftTask.dueDate !== task.dueDate) patch.dueDate = draftTask.dueDate ?? null;
    if (draftTask.department !== task.department) patch.department = draftTask.department;
    if (draftTask.priority !== task.priority) patch.priority = draftTask.priority;
    // STATUS GHOST WRITE FIX — see UpdateTaskDetailsInput.status in
    // task.actions.ts. The pills (updateDraft({ status: s.key })) already
    // only ever mutated draftTask locally; this is the same
    // changed-key-only pattern every other field on this panel already uses.
    if (draftTask.status !== task.status) patch.status = draftTask.status;

    // TITLE PERSISTENCE FIX. Trimmed comparison so trailing/leading
    // whitespace typed into the input doesn't register as a "change" against
    // the already-trimmed stored title (createTask() and updateTaskDetails()
    // both store the trimmed form). A blank title is refused before it ever
    // reaches the server — same as the due-date guard already does.
    const trimmedTitle = draftTask.title.trim();
    const titleChanged = trimmedTitle !== task.title.trim();
    if (titleChanged) {
      if (!trimmedTitle) {
        setSaveError('A title is required.');
        return;
      }
      // Pre-submit duplicate check (project-scoped, case-insensitive,
      // trimmed), excluding this task's own id — findDuplicateTaskTitle
      // mirrors updateTaskDetails()'s own server-side check below, which is
      // the real enforcement point; this only lets the operator see the
      // conflict before submitting.
      const dupeTask = findDuplicateTaskTitle(tasks, draftTask.projectId, trimmedTitle, task.id);
      if (dupeTask) {
        setSaveError(`A task titled "${trimmedTitle}" already exists in this project (${dupeTask.id}).`);
        return;
      }
      patch.title = trimmedTitle;
    }

    if (Object.keys(patch).length > 0) {
      const result = await updateTaskDetails(task.id, patch);
      if ('error' in result) {
        console.error(`Failed to persist task edits for ${task.id}:`, result.error);
        // Rejected save — the draft stays open with its attempted edits
        // still visible, rather than closing and reporting them as saved.
        setSaveError(result.error);
        return;
      }
    }

    onUpdate(draftTask);
    onClose();
  };

  const handleDeleteConfirm = () => {
    if (onDelete) {
      onDelete(task.id);
    }
    setShowDeleteConfirm(false);
  };

  const handleCommentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart ?? value.length;
    setCommentDraft(value);

    const uptoCursor = value.slice(0, cursor);
    const atIndex = uptoCursor.lastIndexOf('@');
    if (atIndex === -1 || /\s/.test(uptoCursor.slice(atIndex + 1))) {
      setMentionQuery(null);
      setMentionStartIndex(null);
      return;
    }
    setMentionQuery(uptoCursor.slice(atIndex + 1));
    setMentionStartIndex(atIndex);
  };

  const selectMention = (user: { id: string; name: string }) => {
    if (mentionStartIndex === null) return;
    const cursor = commentInputRef.current?.selectionStart ?? commentDraft.length;
    const before = commentDraft.slice(0, mentionStartIndex);
    const after = commentDraft.slice(cursor);
    const inserted = `@${user.name} `;
    const newValue = `${before}${inserted}${after}`;
    setCommentDraft(newValue);
    setMentionQuery(null);
    setMentionStartIndex(null);

    requestAnimationFrame(() => {
      const el = commentInputRef.current;
      if (el) {
        const pos = before.length + inserted.length;
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  };

  useEffect(() => {
    let cancelled = false;
    setCommentsLoading(true);
    fetchCommentsForTask(task.id)
      .then(result => {
        if (cancelled) return;
        if ('error' in result) { setCommentError(result.error); setComments([]); return; }
        setCommentError(null);
        setComments(result.map(row => ({
          id: row.id,
          authorId: row.author_id ?? '',
          authorName: row.author_name,
          body: row.body,
          // public.task_comments has no mentions column — mentions are parsed
          // from the body at notification time, not stored. Empty rather than
          // fabricated.
          mentionedUserIds: [],
          createdAt: row.created_at,
        })));
      })
      .catch(err => {
        if (cancelled) return;
        console.error('[TaskPanel] fetchCommentsForTask threw:', err);
        setCommentError('Comments could not be loaded.');
        setComments([]);
      })
      .finally(() => { if (!cancelled) setCommentsLoading(false); });
    return () => { cancelled = true; };
  }, [task.id]);

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = commentDraft.trim();
    if (!body) return;

    // Re-entrancy guard. Without it a double-click posts twice — the button's
    // disabled attribute alone loses the race on a fast second click.
    if (isPostingComment) return;

    const mentionedUserIds = deriveMentionedUserIds(body, assignableUsers);

    setIsPostingComment(true);
    setCommentError(null);

    // author_id is NOT sent — the action reads it from the session.
    const result = await addComment(draftTask.id, body);
    setIsPostingComment(false);

    if ('error' in result) {
      // Draft is deliberately NOT cleared: a failed post must not discard
      // what the operator typed.
      setCommentError(result.error);
      return;
    }

    // Rendered from the PERSISTED row — real database id and server
    // timestamp — so what is on screen matches what a reload will show.
    setComments(prev => [...prev, {
      id: result.comment.id,
      authorId: result.comment.author_id ?? currentUser.id,
      // Server-resolved where available; the viewer's own name is a correct
      // fallback because this branch only ever renders a comment they authored.
      authorName: result.comment.author_name ?? currentUser.name,
      body: result.comment.body,
      mentionedUserIds,
      createdAt: result.comment.created_at,
    }]);

    mentionedUserIds.forEach(uid => {
      // Resolved from the same live pool that produced this id.
      const mentionedUser = assignableUsers.find(u => u.id === uid);
      onAddAuditEntry?.({
        id: `log-mention-${Date.now()}-${uid}`,
        type: 'MENTION',
        taskId: draftTask.id,
        message: `${currentUser.name} mentioned ${mentionedUser?.name ?? uid} on "${draftTask.title}"`,
        timestamp: new Date().toISOString(),
        mentionedUserId: uid,
      });
    });

    setCommentDraft('');
    setMentionQuery(null);
    setMentionStartIndex(null);
  };

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-black/50 backdrop-blur-sm transition-opacity duration-150 ${entered ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <div
        // Mobile: iOS-style bottom sheet, sliding up (translate-y). At md+:
        // reverts completely to the original right-edge drawer, sliding in
        // horizontally (translate-x). md:translate-y-0 is unconditional
        // (not part of the entered/!entered ternary) because translate-x
        // and translate-y both back the same `transform` property via
        // separate CSS vars — without explicitly zeroing translate-y at
        // md+, the mobile vertical offset would still apply on desktop
        // alongside the horizontal one.
        className={`fixed inset-x-0 bottom-0 z-50 max-h-[85vh] w-full rounded-t-2xl border-t overflow-y-auto transition-transform duration-150 ease-out motion-reduce:transition-none motion-reduce:translate-x-0 motion-reduce:translate-y-0 md:inset-x-auto md:right-0 md:top-0 md:bottom-0 md:left-auto md:max-h-none md:max-w-md md:rounded-none md:border-t-0 md:border-l md:translate-y-0 ${
          entered ? 'translate-y-0 md:translate-x-0' : 'translate-y-full md:translate-x-full'
        } ${panel}`}
      >
        <div className="p-6">
          {/* DP-FIND-67 — sticky header.
              The scroll container is the <aside> above (overflow-y-auto), so a
              `sticky top-0` child sticks to ITS top. Negative margins pull the
              bar out of this wrapper's p-6 so it spans full width and covers
              content passing beneath, with matching padding restored inside.
              backdrop-blur + a translucent tint keeps the Humanist Depth
              frosted feel rather than a flat opaque slab. z-10 sits above the
              scrolling body but below the drawer's own z-50 shell. */}
          <div className={`sticky top-0 z-10 -mx-6 -mt-6 mb-6 px-6 pt-6 pb-4 backdrop-blur-md ${
            dark ? 'bg-bgPanel/85 border-b border-zinc-800/60' : 'bg-bgOffWhite/85 border-b border-zinc-400/50'
          }`}>
          <div className="flex items-center justify-between mb-4">
            <span className={`font-mono text-sm ${label}`}>{task.id}</span>
            <div className="flex items-center gap-3">
              {showDelete && onDelete && (
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className="text-[10px] font-bold tracking-wider text-red-400 hover:text-red-300 uppercase transition-colors duration-150"
                >
                  Delete Task
                </button>
              )}
              <button onClick={onClose} className={`${label} hover:text-slate-900 dark:hover:text-white transition-colors duration-150`}>
                <X size={18} />
              </button>
            </div>
          </div>

          <input
            value={draftTask.title}
            onChange={e => { updateDraft({ title: e.target.value }); setSaveError(null); }}
            disabled={!canEditFields}
            className={`w-full rounded-xl border px-4 py-3 text-lg font-semibold outline-none focus:border-zinc-500 ${input}`}
          />
          {saveError && (
            <p className="mt-1.5 text-xs font-medium text-rose-400">{saveError}</p>
          )}
          </div>

          {/* The "View-only" banner was removed here deliberately.
              The disabled inputs are the affordance: a greyed-out field that
              will not accept a keystroke already says it cannot be edited, and
              restating that in prose reads as a reprimand for an action the
              operator has not attempted. The RULE itself is unchanged —
              canEditFields still gates every field below, and updateTaskDetails
              plus RLS remain the enforcement point. Only the copy is gone. */}

          {/* ── Tab strip ──────────────────────────────────────────────────── */}
          <div className={`flex items-center gap-1 mb-5 border-b ${dark ? 'border-zinc-800' : 'border-zinc-400'}`}>
            {TABS.map(tabDef => (
              <button
                key={tabDef.key}
                type="button"
                onClick={() => setActiveTab(tabDef.key)}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold uppercase tracking-wide border-b-2 -mb-px transition-colors duration-150 ${
                  activeTab === tabDef.key
                    ? `${dark ? 'border-white text-white' : 'border-zinc-900 text-zinc-900'}`
                    : `border-transparent ${label} ${dark ? 'hover:text-zinc-300' : 'hover:text-zinc-900'}`
                }`}
              >
                <tabDef.icon size={13} />
                {tabDef.label}
              </button>
            ))}
          </div>

          {activeTab === 'details' && (
            <>
              <div className="space-y-5">
                <div>
                  <label className={`block text-xs font-medium mb-2 ${label}`}>Status</label>
                  <div className="flex flex-wrap gap-2">
                    {ALL_STATUSES.map(s => {
                      const displayLabel = s.key === 'deployed' && tierAsString(currentUser.tier).includes('Tier 3') ? 'Completed' : s.label;
                      return (
                        <button
                          key={s.key}
                          onClick={() => updateDraft({ status: s.key })}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors duration-150 ${
                            draftTask.status === s.key
                              ? (dark ? 'bg-white text-black' : 'bg-zinc-900 text-white')
                              : dark ? 'bg-zinc-800 text-zinc-400 hover:text-zinc-200' : 'bg-zinc-300 text-zinc-700'
                          }`}
                        >
                          <s.icon size={12} />
                          {displayLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className={`block text-xs font-medium mb-1.5 ${label}`}>Assignee</label>
                  {isExecutive(currentUser) ? (
                    <>
                      <select
                        // `?? ''` keeps this a controlled select now that
                        // assigneeId is nullable — a null value would make
                        // React treat it as uncontrolled and warn. The
                        // explicit Unassigned option below maps back to null.
                        value={draftTask.assigneeId ?? ''}
                        onChange={e => updateDraft({ assigneeId: e.target.value || null })}
                        // DP-FIND-51: gated on the explicit in-flight flag as
                        // well as emptiness. A resolved-but-genuinely-empty
                        // roster and an unresolved one are different states
                        // that `length === 0` alone conflates.
                        disabled={isLoadingProfiles || assignableProfiles.length === 0}
                        className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${input}`}
                      >
                        {assignableProfiles.length === 0 && !profilesError && (
                          <option value={draftTask.assigneeId ?? ''}>Loading…</option>
                        )}
                        {/* Explicit unassign path — assignee_id is nullable
                            at the database, so "nobody" is a real,
                            selectable state rather than something only
                            reachable by never having set it. */}
                        <option value="">— Unassigned —</option>
                        {assignableProfiles.map(p => (
                          // No `role` column exists on public.profiles (verified
                          // against the live schema) — department stands in as
                          // the secondary detail role used to occupy here.
                          <option key={p.id} value={p.id}>{p.full_name || 'Unnamed'} — {p.department ?? 'Unassigned'}</option>
                        ))}
                      </select>
                      {profilesError && (
                        <p className="mt-1.5 text-xs font-medium text-rose-400">{profilesError}</p>
                      )}
                    </>
                  ) : (
                    <div className={`w-full rounded-xl border px-3.5 py-2.5 text-sm ${input} flex items-center gap-3`}>
                      {/* GHOST-ASSIGNEE FIX: draftTask.assigneeId is the single
                          source of truth for WHETHER someone is assigned —
                          checked directly, never inferred from whether that
                          person happens to appear in this department-scoped
                          roster. `assignee` (resolved name) can legitimately
                          be unavailable here for a cross-department
                          assignment (see the comment above); that is shown
                          as "Assigned" rather than fabricating a name we
                          don't have, and never as "Unassigned", which would
                          assert a fact the data contradicts. */}
                      <span className="font-semibold">
                        {draftTask.assigneeId === null ? 'Unassigned' : (assignee ? assignee.full_name : 'Assigned')}
                      </span>
                      {assignee && (
                        <span className="text-xs text-zinc-500">{assignee.department}</span>
                      )}
                      {draftTask.assigneeId !== null && !assignee && (
                        <span className="text-xs text-zinc-500">outside your department</span>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <label className={`block text-xs font-medium ${label}`}>Department</label>
                    {draftTask.unmapped && (
                      <span className="flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                        <AlertTriangle size={10} />
                        Unmapped
                      </span>
                    )}
                  </div>
                  {isExecutive(currentUser) ? (
                    <select
                      value={draftTask.department}
                      onChange={e => {
                        const newDept = e.target.value;
                        // fetchAssignableProfiles() returns the full roster
                        // for executives regardless of department (by design
                        // — Tier 1 may cross-assign), so it can't detect
                        // staleness here. Check real department membership
                        // directly instead, and re-map to the new
                        // department's first member rather than leaving a
                        // now-mismatched assignee in place.
                        const deptProfiles = assignableProfiles.filter(p => p.department === newDept);
                        const assigneeStillValid = deptProfiles.some(p => p.id === draftTask.assigneeId);
                        updateDraft({
                          department: newDept,
                          unmapped: false,
                          assigneeId: assigneeStillValid ? draftTask.assigneeId : (deptProfiles[0]?.id ?? draftTask.assigneeId),
                        });
                      }}
                      className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-pointer ${input}`}
                    >
                      {draftTask.unmapped && (
                        <option value={DEPARTMENT_LABELS.unassigned}>{DEPARTMENT_LABELS.unassigned}</option>
                      )}
                      {DEPARTMENTS.map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  ) : (
                    <div className={`w-full rounded-xl border px-3.5 py-2.5 text-sm ${input}`}>
                      {draftTask.department}
                    </div>
                  )}
                </div>

                <div>
                  {/* Priority — previously unreadable and unsettable from
                      the UI: the column was written as a hardcoded 'MEDIUM'
                      at creation and never mapped onto Task at all. */}
                  <label className={`block text-xs font-medium mb-1.5 ${label}`}>Priority</label>
                  <select
                    value={draftTask.priority}
                    disabled={!canEditFields}
                    onChange={e => updateDraft({ priority: e.target.value as TaskPriority })}
                    className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-pointer ${input}`}
                  >
                    {TASK_PRIORITIES.map(p => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={`block text-xs font-medium mb-1.5 ${label}`}>Due Date</label>
                  {/* Controlled off draftTask, not defaultValue off the
                      original `task` prop. Two reasons: (1) every other
                      field in this panel reads from draftTask, so this was
                      the lone inconsistency; (2) defaultValue only seeds the
                      input on mount — if React reuses this input instance
                      when the panel switches to a different task, the date
                      shown would be the previous task's, while all the
                      sibling fields updated correctly. `?? ''` keeps it a
                      controlled input when no date is set (undefined would
                      make React treat it as uncontrolled). */}
                  <input
                    type="date"
                    value={draftTask.dueDate ?? ''}
                    onChange={e => updateDraft({ dueDate: e.target.value })}
                    // BOTH gates, not one replacing the other. canEditDueDate
                    // is the Accountability Doctrine rule (a Tier 2 may not
                    // move their OWN deadline); canEditFields is the new
                    // top-down rule. They restrict different things, so the
                    // field is editable only when both permit it.
                    disabled={!canEditDueDate || !canEditFields}
                    className={`dp-date w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${canEditDueDate && canEditFields ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'} ${input}`}
                  />
                </div>

                <div>
                  <label className={`block text-xs font-medium mb-1.5 ${label}`}>Description</label>
                  <textarea
                    value={draftTask.description || ''}
                    onChange={e => updateDraft({ description: e.target.value })}
                    placeholder="Add description..."
                    rows={4}
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none resize-none ${input}`}
                  />
                </div>

                {/* ── Subtask checklist (public.subtasks) ─────────────────
                    Fully DB-backed: every toggle, add and delete is an
                    immediate Server Action write, independent of the
                    panel's Save button (which persists the task's own
                    fields). Nothing here lives in local-only state. */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className={`block text-xs font-medium ${label}`}>Checklist</label>
                    {subtasks.length > 0 && (
                      <span className={`text-[10px] font-mono ${label}`}>
                        {subtasks.filter(s => s.is_completed).length}/{subtasks.length}
                      </span>
                    )}
                  </div>

                  {subtasks.length === 0 && (
                    <p className={`text-xs mb-2 ${label}`}>No checklist items yet.</p>
                  )}

                  <div className="space-y-1 mb-2">
                    {subtasks.map(sub => (
                      <div
                        key={sub.id}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${dark ? 'border-zinc-800' : 'border-zinc-400'}`}
                      >
                        <input
                          type="checkbox"
                          checked={sub.is_completed}
                          disabled={subtaskBusy}
                          onChange={() => handleToggleSubtask(sub)}
                          className="shrink-0 cursor-pointer disabled:cursor-not-allowed"
                        />
                        <span className={`flex-1 text-sm truncate ${sub.is_completed ? 'line-through opacity-60' : ''}`}>
                          {sub.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteSubtask(sub.id)}
                          disabled={subtaskBusy}
                          aria-label="Delete checklist item"
                          className={`shrink-0 ${label} hover:text-red-400 transition-colors disabled:opacity-40`}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleAddSubtask} className="flex items-center gap-2">
                    <input
                      value={subtaskDraft}
                      onChange={e => setSubtaskDraft(e.target.value)}
                      disabled={subtaskBusy}
                      placeholder="Add a checklist item..."
                      className={`flex-1 rounded-xl border px-3.5 py-2 text-sm outline-none disabled:opacity-60 ${input}`}
                    />
                    <button
                      type="submit"
                      disabled={subtaskBusy || !subtaskDraft.trim()}
                      className={`shrink-0 rounded-xl px-3 py-2 text-xs font-bold uppercase tracking-wide transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${dark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-zinc-900 text-white hover:bg-zinc-800'}`}
                    >
                      Add
                    </button>
                  </form>

                  {subtaskError && <p className="mt-1.5 text-xs font-medium text-rose-400">{subtaskError}</p>}
                </div>

                <div>
                  <label className={`block text-xs font-medium mb-1.5 ${label}`}>External resource URL</label>
                  <input
                    value={draftTask.externalUrl || ''}
                    onChange={e => updateDraft({ externalUrl: e.target.value })}
                    placeholder="https://..."
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                  />
                </div>
              </div>

              {/* DP-FIND-51/56 — Save is blocked while the roster resolves
                  (a save mid-flight can persist an assignee the user never
                  saw offered) and while due date is empty, which is now a
                  required field on this contract. */}
              {!draftTask.dueDate && (
                <p className="mt-6 -mb-4 text-xs font-medium text-amber-400">
                  A due date is required before this task can be saved.
                </p>
              )}
              <button
                onClick={handleSave}
                disabled={isLoadingProfiles || !draftTask.dueDate}
                className={`mt-8 w-full rounded-xl font-bold py-2.5 text-sm transition-colors duration-150 uppercase tracking-wide disabled:opacity-50 disabled:cursor-not-allowed ${
                  dark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-zinc-900 text-white hover:bg-zinc-800'
                }`}
              >
                Save Changes
              </button>
            </>
          )}

          {activeTab === 'files' && (
            <>
            <div className="mb-4">
              <input
                ref={attachInputRef}
                type="file"
                accept={ATTACHMENT_ACCEPT}
                multiple
                className="hidden"
                disabled={attachBusy || !canEditFields}
                onChange={e => { void handleAttachFiles(e.target.files); }}
              />
              <button
                type="button"
                onClick={() => attachInputRef.current?.click()}
                disabled={attachBusy || !canEditFields || !task.rowId}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold uppercase tracking-wide disabled:opacity-50 disabled:cursor-not-allowed ${
                  dark ? 'border-zinc-700 text-zinc-200 hover:border-zinc-500' : 'border-zinc-300 text-zinc-800 hover:border-zinc-500'
                }`}
              >
                {attachBusy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                {attachBusy ? 'Uploading…' : 'Attach files'}
              </button>
              <p className={`mt-1.5 text-[11px] ${label}`}>PDF, Office, ZIP, or images · 25 MB each</p>
              {attachError && <p className="mt-1.5 text-xs font-medium text-rose-400">{attachError}</p>}
            </div>

            {hostedPaths.length > 0 && (
              <div className="space-y-2 mb-6">
                <p className={`text-xs font-semibold uppercase tracking-wide ${label}`}>Attached files</p>
                {hostedPaths.map(path => {
                  const href = signedAttachments[path];
                  const name = filenameFromStoragePath(path);
                  const image = isImageAttachment(path);
                  return (
                    <div
                      key={path}
                      className={`flex items-center gap-3 rounded-xl border p-3 ${dark ? 'border-zinc-800' : 'border-zinc-400'}`}
                    >
                      {image && href ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={href} alt={name} className="h-10 w-10 rounded-lg object-cover shrink-0" />
                      ) : (
                        <Paperclip size={16} className={`shrink-0 ${label}`} />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-medium truncate ${dark ? 'text-white' : 'text-zinc-900'}`}>{name}</p>
                      </div>
                      {href ? (
                        <a
                          href={href + (href.includes('?') ? '&' : '?') + 'download='}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex items-center gap-1 text-xs font-medium ${dark ? 'text-cyan-400' : 'text-cyan-700'}`}
                        >
                          <Download size={12} /> Open
                        </a>
                      ) : (
                        <span className={`text-[11px] ${label}`}>Signing…</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-2">
              {resolvedAttachments.length === 0 && hostedPaths.length === 0 ? (
                /* DP-FIND-71 — the large "No Document Linked" panel now renders
                   ONLY when the tab is genuinely empty, i.e. no Armory assets
                   AND no linked SOPs. It previously keyed on attachments alone,
                   so a task with zero assets but three linked SOPs announced
                   "No Document Linked" directly above a list of linked
                   documents — two statements on one screen contradicting each
                   other.

                   When SOPs ARE present the empty state degrades to a single
                   quiet line: the section still explains why it has no cards,
                   without overclaiming that the tab holds nothing. */
                linkedSops.length === 0 ? (
                  <div className={`rounded-xl border border-dashed py-8 px-6 text-center ${dark ? 'border-zinc-800' : 'border-zinc-300'}`}>
                    <FileX2 size={20} className={`mx-auto mb-2 ${label}`} />
                    <p className={`text-xs font-semibold ${dark ? 'text-zinc-300' : 'text-zinc-700'}`}>No Document Linked</p>
                    <p className={`mt-1 text-xs ${label}`}>No files, Armory assets, or SOPs are attached to this task.</p>
                  </div>
                ) : (
                  <p className={`text-xs ${label}`}>No Armory assets attached — see Linked SOPs below.</p>
                )
              ) : (
                resolvedAttachments.map(att => {
                  if (att.status === 'ok') {
                    const Icon = ASSET_ICON_MAP[att.asset.icon];
                    return (
                      <a
                        key={att.id}
                        href={safeHref(att.asset.url)}
                        target={att.asset.url ? '_blank' : undefined}
                        rel={att.asset.url ? 'noopener noreferrer' : undefined}
                        className={`flex items-center gap-3 rounded-xl border p-3 transition-colors duration-150 ${dark ? 'border-zinc-800 hover:border-zinc-600' : 'border-zinc-400 hover:border-zinc-600'}`}
                      >
                        <Icon size={16} className={label} />
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-medium truncate ${dark ? 'text-white' : 'text-zinc-900'}`}>{att.asset.title}</p>
                          <p className={`text-xs truncate ${label}`}>{att.asset.subtitle}</p>
                        </div>
                      </a>
                    );
                  }
                  if (att.status === 'restricted') {
                    return (
                      <div
                        key={att.id}
                        className={`flex items-center gap-3 rounded-xl border border-dashed p-3 ${dark ? 'border-zinc-700 text-zinc-500' : 'border-zinc-300 text-zinc-600'}`}
                      >
                        <Lock size={16} className="shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold uppercase tracking-wide">Restricted Asset</p>
                          <p className="text-xs font-mono truncate">Insufficient clearance — DP-ARM-REF {att.id}</p>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={att.id}
                      className={`flex items-center gap-3 rounded-xl border border-dashed p-3 ${dark ? 'border-amber-800/60 text-amber-500' : 'border-amber-300 text-amber-600'}`}
                    >
                      <AlertTriangle size={16} className="shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold uppercase tracking-wide">Missing Asset — DP-ARM-REF</p>
                        <p className="text-xs font-mono truncate opacity-80">{att.id}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-6">
              <p className={`text-xs font-semibold uppercase tracking-wide mb-2 ${label}`}>Linked SOPs</p>
              {linkedSops.length === 0 ? (
                <span className={`inline-flex items-center gap-1.5 rounded-full border border-dashed px-3 py-1.5 text-xs font-medium ${dark ? 'border-zinc-800 text-zinc-500' : 'border-zinc-300 text-zinc-500'}`}>
                  <FileX2 size={12} />
                  No SOP linked for this department
                </span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {linkedSops.map(doc => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setPreviewSopId(doc.id)}
                      className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${dark ? 'border-zinc-800 hover:border-zinc-600 text-zinc-200' : 'border-zinc-400 hover:border-zinc-600 text-zinc-800'}`}
                    >
                      <BookOpen size={12} className={label} />
                      {doc.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
            </>
          )}

          {activeTab === 'comments' && (
            <div>
              <div className="space-y-3 mb-4 max-h-64 overflow-y-auto pr-1">
                {commentsLoading ? (
                  <p className={`text-xs ${label}`}>Loading comments…</p>
                ) : commentError ? (
                  <p className="text-xs font-medium text-rose-400">{commentError}</p>
                ) : comments.length === 0 ? (
                  <p className={`text-xs ${label}`}>No comments yet.</p>
                ) : (
                  [...comments].reverse().map(c => {
                    // Resolution order, most authoritative first:
                    //   1. authorName — joined from profiles on the comment row
                    //   2. the viewer's own name, for their own comments
                    //   3. the assignable roster, for locally-built comments
                    //      that predate the join
                    //
                    // (3) USED to be the primary path, and was the bug: that
                    // roster comes from fetchAssignableProfiles(department), so
                    // it structurally cannot contain a commenter from another
                    // department. Every cross-department comment rendered
                    // "Unknown" — not a missing name, a name that was never
                    // reachable. The join makes (1) answer first and (3) a
                    // vestigial fallback.
                    const authorName =
                      c.authorName
                      ?? (c.authorId === currentUser.id ? currentUser.name : undefined)
                      ?? assignableUsers.find(u => u.id === c.authorId)?.name;
                    return (
                      <div key={c.id} className={`rounded-xl border p-3 ${dark ? 'border-zinc-800 bg-bgSurface' : 'border-zinc-400 bg-zinc-300'}`}>
                        <div className="flex items-center justify-between mb-1 gap-2">
                          <span className={`text-xs font-semibold truncate ${dark ? 'text-white' : 'text-zinc-900'}`}>{authorName ?? 'Former operator'}</span>
                          <span className={`text-[10px] font-mono shrink-0 ${label}`}>
                            {new Date(c.createdAt).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="text-sm whitespace-pre-wrap break-words">{c.body}</p>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleSubmitComment} className="relative">
                <textarea
                  ref={commentInputRef}
                  value={commentDraft}
                  onChange={handleCommentChange}
                  onKeyDown={e => {
                    if (e.key === 'Escape' && mentionQuery !== null) {
                      setMentionQuery(null);
                      setMentionStartIndex(null);
                    }
                  }}
                  placeholder="Add a comment... use @ to mention a teammate"
                  rows={3}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none resize-none ${input}`}
                />

                <div
                  className={`absolute z-10 bottom-full mb-1 w-56 overflow-hidden border transition-all duration-200 ease-in-out ${
                    dark ? 'bg-zinc-950 border-zinc-800' : 'bg-bgOffWhite border-zinc-400'
                  } ${mentionOpen ? 'max-h-40 opacity-100 pointer-events-auto' : 'max-h-0 opacity-0 pointer-events-none border-transparent'}`}
                >
                  {mentionCandidates.map(u => (
                    <button
                      key={u.id}
                      type="button"
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => selectMention(u)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors duration-150 ${dark ? 'hover:bg-zinc-900 text-zinc-200' : 'hover:bg-zinc-300 text-zinc-800'}`}
                    >
                      <span className="font-semibold">{u.name}</span>
                    </button>
                  ))}
                </div>

                {/* Disabled while in flight AND while empty — the guard in
                    handleSubmitComment is the real protection against a
                    double-post, this is the affordance for it. */}
                <button
                  type="submit"
                  disabled={!commentDraft.trim() || isPostingComment}
                  className={`mt-2 w-full rounded-xl font-bold py-2 text-sm transition-colors duration-150 uppercase tracking-wide disabled:opacity-40 disabled:cursor-not-allowed ${
                    dark ? 'bg-white text-black hover:bg-zinc-200' : 'bg-zinc-900 text-white hover:bg-zinc-800'
                  }`}
                >
                  {isPostingComment ? 'Posting…' : 'Post Comment'}
                </button>
              </form>
            </div>
          )}

          {/* Delete Confirmation Modal */}
          {showDeleteConfirm && (
            <>
              <div
                className={`fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 transition-opacity duration-150 ${deleteModalEntered ? 'opacity-100' : 'opacity-0'}`}
              />
              <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none`}>
                <div className={`rounded-2xl border p-6 w-full max-w-sm pointer-events-auto ${panel}`}>
                  <h2 className={`text-lg font-bold mb-2 ${label === 'text-zinc-400' ? 'text-white' : 'text-zinc-900'}`}>
                    Delete Task?
                  </h2>
                  <p className={`text-sm mb-6 ${label}`}>
                    Are you sure you want to delete this task? This action cannot be undone.
                  </p>
                  <div className="flex gap-3 justify-end">
                    <button
                      onClick={() => setShowDeleteConfirm(false)}
                      className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors duration-150 ${
                        dark ? 'bg-zinc-800 text-white hover:bg-zinc-700' : 'bg-zinc-100 text-black hover:bg-zinc-200'
                      }`}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleDeleteConfirm}
                      className="rounded-xl px-4 py-2.5 text-sm font-semibold bg-red-500 text-white hover:bg-red-600 transition-colors duration-150"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Linked SOP Preview — reviewed in-place, no navigation away from the task */}
          {previewSop && (
            <div
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
              onClick={() => setPreviewSopId(null)}
            >
              <div
                className={`rounded-2xl border p-6 w-full max-w-lg max-h-[80vh] overflow-y-auto ${panel}`}
                onClick={e => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-4 mb-3">
                  <h2 className={`text-lg font-bold ${dark ? 'text-white' : 'text-zinc-900'}`}>{previewSop.title}</h2>
                  <button onClick={() => setPreviewSopId(null)} className={`${label} hover:text-slate-900 dark:hover:text-white transition-colors`}>
                    <X size={18} />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 mb-5">
                  {/* No author badge: public.armory_documents has no author
                      or created_by column (see the table's strict-schema
                      spec), so there is nothing to attribute. Rendering
                      "Unknown" would be a false attribution, not a fallback.
                      Both badges below now read live columns — updated_at
                      and minimum_tier — formatted the same way
                      KnowledgeVault.tsx formats them. */}
                  <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${dark ? 'border-zinc-800' : 'border-zinc-400'} ${label}`}>
                    Updated: {formatUpdated(previewSop.updated_at)}
                  </span>
                  <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${dark ? 'border-zinc-800' : 'border-zinc-400'} ${label}`}>
                    {audienceTag(previewSop.audience, previewSop.department).label}
                  </span>
                </div>
                <SOPContent text={previewSop.content} dark={dark} />
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
