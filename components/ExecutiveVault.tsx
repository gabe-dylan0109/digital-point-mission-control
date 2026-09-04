'use client';

import { useState, useMemo, useEffect, useCallback, Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useOptimisticAction } from '../hooks/useOptimisticAction';
import type { Task, TaskStatus, DepartmentLabel } from '../lib/types';
import {
  fmtDate, ghs, isExecutive,
  DEPARTMENT_LABELS, findDuplicateTaskTitle, type AuditLogEntry,
} from '../lib/data';
import TaskPanel from './TaskPanel';
import type { User } from '../lib/types';
// mintTaskId import removed — Exec Ops task ids are now allocated by the
// database-aware generator inside the createTask Server Action, not minted
// client-side.
import { provisionOperator } from '../app/actions/admin.actions';
import { fetchFinancialOverview } from '../app/actions/finance.actions';
import { TRANSACTION_TYPE } from '../lib/finance.constants';
import { createTask, updateTaskStatus, fetchAssignableProfiles, fetchReviewBottleneck, type AssignableProfileRow, type ReviewBottleneck } from '../app/actions/task.actions';
import { executeDistributionRun, type PayrollHistoryRun } from '../app/actions/payroll.actions';
import { fetchProjects, type ProjectRow } from '../app/actions/project.actions';
import { isDailyOperatorProjectStatus } from '../lib/project.constants';
import {
  fetchClientDeals, createClientDeal, updateClientDeal, deleteClientDeal,
  type UpdateClientDealInput,
} from '../app/actions/crm.actions';
import {
  fetchComplianceRecords, createComplianceRecord, updateComplianceRecord, deleteComplianceRecord,
  type UpdateComplianceRecordInput,
} from '../app/actions/compliance.actions';
import {
  fetchAccessRecords, updateUserAccess, type VaultAccessStatus,
} from '../app/actions/access.actions';
import type { ClientDeal, ComplianceRecord, ComplianceStatus } from '../lib/types';
import OptimizedAvatar from './OptimizedAvatar';

// ExecutiveVault itself is a plain static import in app/page.tsx (unlike
// MissionBoard's WorkloadTerrain, which is already lazy-loaded there) — a
// regular `import ActivityMatrix` would pull the entire three.js/
// @react-three/fiber stack into every user's initial bundle, including
// Tier 2/3 staff who can never see the Vault. ssr:false is also required:
// three.js touches window/WebGL, which crashes during Next's server render.
const ActivityMatrix = dynamic(() => import('./ActivityMatrix'), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full animate-pulse bg-zinc-950/80" aria-hidden />
  ),
});
const PayrollHistory = dynamic(() => import('./PayrollHistory'), {
  loading: () => (
    <div className="space-y-3" role="status" aria-label="Loading">
      <div className="h-10 w-48 animate-pulse rounded-xl border border-white/5 bg-zinc-900/70" />
      <div className="h-40 w-full animate-pulse rounded-xl border border-white/5 bg-zinc-900/70" />
    </div>
  ),
});
import {
  Lock, Landmark, Scale, Users, KeyRound, Briefcase, X, Plus, CircleDashed, Timer, Eye, CheckCircle2, Search,
  UserPlus, Loader2,
} from 'lucide-react';
// DP-DIR-009: dropdown options for the Provision New Operator form. Uses
// lib/data.ts's own DEPARTMENT_LABELS values (excluding 'Unassigned') —
// deliberately not the department names this task's directive suggested
// ("Software Engineering", "Design Architecture", etc.), which don't match
// anything toDepartmentSlug() recognizes and would silently strand a new
// Tier 2 operator in the 'unassigned' slug, permanently hidden from every
// task in their own department. See app/actions/admin.actions.ts's
// VALID_DEPARTMENTS for the server-side half of this same fix.
const PROVISION_DEPARTMENTS: DepartmentLabel[] = Object.values(DEPARTMENT_LABELS).filter(label => label !== DEPARTMENT_LABELS.unassigned);

// e.target.value is always `string` — the DOM has no idea the <option> values
// came from a union. Rather than assert the cast at the call site, the value is
// VALIDATED against the same array that produced the options, so an unexpected
// value is ignored instead of being forced into a typed slot it doesn't fit.
// Fails closed: an unrecognised value leaves the previous selection intact.
function asDepartmentLabel(value: string): DepartmentLabel | null {
  return PROVISION_DEPARTMENTS.includes(value as DepartmentLabel) ? (value as DepartmentLabel) : null;
}

/**
 * Native <input type="date"> only binds YYYY-MM-DD (or empty). last_contacted
 * is a free-text column, so legacy values such as "Jan 15" cannot be shown in
 * the picker — they stay in the database until the operator chooses a day.
 * ISO timestamps are truncated to the calendar date; no Date() conversion,
 * which would shift the day across timezones.
 */
function toDateInputValue(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const isoPrefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})[T\s]/);
  return isoPrefix ? isoPrefix[1] : '';
}

/** Integer pesewas via Math.round(val * 100). Empty → 0. Invalid → null. */
function moneyToCents(raw: string): number | null {
  const text = raw.trim().replace(/,/g, '').replace(/GH₵/gi, '').replace(/₵/g, '');
  if (text === '') return 0;
  const val = Number(text);
  if (!Number.isFinite(val) || val < 0) return null;
  return Math.round(val * 100);
}

type VaultTab = 'treasury' | 'compliance' | 'clients' | 'access' | 'ops';

/**
 * Warm, muted avatar tints — Humanist Depth: soft and legible against both
 * themes, deliberately avoiding harsh saturated primaries. Used wherever a
 * person needs a colour and public.profiles has none to give.
 */
const AVATAR_TINTS = [
  'bg-cyan-400/80',
  'bg-teal-400/80',
  'bg-amber-400/80',
  'bg-rose-400/80',
  'bg-violet-400/80',
  'bg-emerald-400/80',
] as const;

/** Stable string -> index. Deterministic so a person's colour never changes. */
function hashToIndex(value: string, buckets: number): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % buckets;
}

/** Mirrors app/page.tsx — public.profiles stores full_name only. */
function deriveInitials(name: string): string {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');
  return initials || '??';
}

const TABS: { id: VaultTab; label: string; icon: React.ElementType }[] = [
  { id: 'treasury', label: 'Treasury & Ledger', icon: Landmark },
  { id: 'compliance', label: 'Statutory Compliance', icon: Scale },
  { id: 'clients', label: 'Client Intelligence', icon: Users },
  { id: 'access', label: 'Access Control', icon: KeyRound },
  { id: 'ops', label: 'Executive Ops', icon: Briefcase },
];

function StatusBadge({ status, dark }: { status: TaskStatus; dark: boolean }) {
  const map: Record<TaskStatus, string> = {
    backlog: dark ? 'text-zinc-400 bg-zinc-800/50' : 'text-zinc-600 bg-zinc-100',
    in_progress: dark ? 'text-blue-400 bg-blue-500/10' : 'text-blue-600 bg-blue-100',
    review: dark ? 'text-amber-400 bg-amber-500/20' : 'text-amber-600 bg-amber-100',
    deployed: dark ? 'text-emerald-400 bg-emerald-500/10' : 'text-emerald-600 bg-emerald-100',
  };
  const labels: Record<TaskStatus, string> = {
    backlog: 'Backlog', in_progress: 'In Progress', review: 'Review', deployed: 'Deployed',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${map[status]}`}>
      {labels[status]}
    </span>
  );
}

function Avatar({ user }: { user?: { initials: string; name: string } }) {
  if (!user) return <div className="h-6 w-6 rounded-full bg-zinc-800 shrink-0" />;
  return (
    <div className="h-6 w-6 text-[10px] shrink-0 rounded-full bg-zinc-800 grid place-items-center font-semibold text-zinc-200" title={user.name}>
      {user.initials}
    </div>
  );
}

const STATUSES: { key: TaskStatus; label: string; icon: React.ElementType }[] = [
  { key: 'backlog', label: 'Backlog', icon: CircleDashed },
  { key: 'in_progress', label: 'In Progress', icon: Timer },
  { key: 'review', label: 'Review', icon: Eye },
  { key: 'deployed', label: 'Deployed', icon: CheckCircle2 },
];

interface ExecutiveVaultProps {
  currentUser: User;
  dark: boolean;
  auditLog?: AuditLogEntry[];
  /**
   * Global task state, lifted from app/page.tsx — the single source of
   * truth for every task in the app. The Executive Ops Kanban tab used to
   * keep its own local `execTasks` shadow copy, which silently diverged
   * from this array on every status change or edit; that local state has
   * been eradicated, and the Kanban board below now derives directly from
   * this prop instead.
   */
  tasks: Task[];
  // onAddTask removed: Exec Ops task creation now writes to public.tasks via
  // the createTask Server Action, so there is no local-only task to hand
  // back up to the shell.
  onUpdateTask: (t: Task) => void;
  onDeleteTask: (id: string) => void;
}

export default function ExecutiveVault({ currentUser, dark, auditLog = [], tasks, onUpdateTask, onDeleteTask }: ExecutiveVaultProps) {
  const [tab, setTab] = useState<VaultTab>('treasury');

  // OBS-02 — Vault sub-tab performance governance. Flips true the instant a
  // sub-tab is clicked (before the new tab's content has rendered), and
  // back to false one frame after the new `tab` value has committed and
  // painted — so ActivityMatrix's WebGL loop is told to pause for exactly
  // the width of the view swap, not a fixed arbitrary delay. ActivityMatrix
  // mounts once for the whole Vault lifetime regardless of which sub-tab is
  // active, so without this its useFrame loop would keep running through
  // every Treasury/Compliance/Clients/Access/Ops switch.
  const [isTabTransitioning, setIsTabTransitioning] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setIsTabTransitioning(false));
    return () => cancelAnimationFrame(id);
  }, [tab]);

  // `project` state removed with its dropdown — it was seeded from
  // PROJECTS[1].id and read only by that select's own value prop.
  const [runTitle, setRunTitle] = useState('');
  const [poolInput, setPoolInput] = useState('');
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [isExecutingPayroll, setIsExecutingPayroll] = useState(false);
  const [payrollError, setPayrollError] = useState<string | null>(null);
  const [payrollSuccess, setPayrollSuccess] = useState<string | null>(null);
  const [payrollHistoryTick, setPayrollHistoryTick] = useState(0);
  const [optimisticPendingRuns, setOptimisticPendingRuns] = useState<PayrollHistoryRun[]>([]);

  type ClientStage = 'NEGOTIATION' | 'PENDING' | 'CLOSED';
  // VaultAccessStatus is imported from access.actions.ts (the same union the
  // database CHECK constraint enforces) rather than redeclared locally, so
  // the UI, the Server Action and the column can never drift apart.

  // ClientDealRecord removed — this local interface existed only because the
  // shared ClientDeal type in lib/types.ts predated the database and lacked
  // an ownerId. ClientDeal now mirrors public.client_deals exactly (including
  // nullable ownerId and timestamps), so the duplicate is gone and there is
  // one shape for this entity across the app.

  interface AccessRecord {
    id: string;
    member: string;
    role: string;
    initials: string;
    /** Signed URL from access.actions, or null when unset/unsignable. */
    avatarUrl: string | null;
    clearance: string;
    vaultAccess: VaultAccessStatus;
  }

  const STATUS_OPTIONS: ComplianceStatus[] = ['UPCOMING', 'DUE SOON', 'COMPLIANT', 'OVERDUE'];
  const STAGE_OPTIONS: ClientStage[] = ['NEGOTIATION', 'PENDING', 'CLOSED'];
  // Every USERS.tier string that can actually appear needs a matching entry
  // here — accessRecords covers all USERS, Tier 3 included, and a <select>
  // whose value has no matching <option> silently mismatches (React shows
  // the first option visually while the state keeps the correct-but-unlisted
  // value). 'Tier 3 — Employee' was missing, breaking Kwame/Abena/Kofi/Yeboa's
  // rows in the Access Control table.
  const CLEARANCE_OPTIONS = ['Tier 1 — Executive', 'Tier 2 — Department Head', 'Tier 2 — Comms & PR', 'Tier 3 — Employee'];
  const VAULT_ACCESS_OPTIONS: VaultAccessStatus[] = ['GRANTED', 'DENIED'];

  // Clean Slate: all three of these seeded from hardcoded mock arrays —
  // CLIENT_DEALS (fabricated client pipeline), INITIAL_COMPLIANCE_RECORDS
  // (fabricated GRA/SSNIT obligations with invented amounts), and a
  // USERS-derived roster that listed nine fake operators with fake clearance
  // levels on a Tier 1 access-control screen. All now start empty. Each
  // table's "+ Add" affordance still works, so these remain live working
  // surfaces — they just no longer ship pre-populated with fiction.
  //
  // None of the three has a backing table yet, so entries added here are
  // session-local and will not survive a refresh. That is flagged in the
  // empty-state copy rather than left for a user to discover.
  // DB-backed mirror of public.compliance_records — same pattern as
  // clientDeals below: populated only by loadComplianceRecords(), every
  // mutation goes through a Server Action first. Local state exists solely
  // so inline typing stays responsive; it is never the source of truth.
  const [complianceRecords, setComplianceRecords] = useState<ComplianceRecord[]>([]);
  const [complianceBusy, setComplianceBusy] = useState(false);
  const [complianceError, setComplianceError] = useState<string | null>(null);

  const loadComplianceRecords = useCallback(async () => {
    const result = await fetchComplianceRecords();
    if ('error' in result) {
      setComplianceError(result.error);
      return;
    }
    setComplianceError(null);
    setComplianceRecords(result);
  }, []);

  useEffect(() => {
    loadComplianceRecords();
  }, [loadComplianceRecords]);
  // DB-backed. This array is a MIRROR of public.client_deals, never the
  // source of truth: it is populated only by loadClientDeals() and every
  // mutation goes through a Server Action first. It exists so inline text
  // editing stays responsive — the alternative, a network round trip per
  // keystroke, is unusable. Text edits persist on blur; selects and delete
  // persist immediately.
  const [clientDeals, setClientDeals] = useState<ClientDeal[]>([]);
  const [crmBusy, setCrmBusy] = useState(false);
  const [crmError, setCrmError] = useState<string | null>(null);

  const loadClientDeals = useCallback(async () => {
    const result = await fetchClientDeals();
    if ('error' in result) {
      setCrmError(result.error);
      return;
    }
    setCrmError(null);
    setClientDeals(result);
  }, []);

  useEffect(() => {
    loadClientDeals();
  }, [loadClientDeals]);
  // DB-backed mirror of the access-control columns on public.profiles.
  // Populated only by loadAccessRecords(); every change goes through the
  // updateUserAccess Server Action, which re-verifies Tier 1 server-side.
  const [accessRecords, setAccessRecords] = useState<AccessRecord[]>([]);
  const [accessBusyId, setAccessBusyId] = useState<string | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);

  const loadAccessRecords = useCallback(async () => {
    const result = await fetchAccessRecords();
    if ('error' in result) {
      setAccessError(result.error);
      return;
    }
    setAccessError(null);
    setAccessRecords(result.map(row => ({
      id: row.id,
      member: row.full_name || 'Unnamed',
      // profiles has no `role` column — derived from the two that exist,
      // matching how app/page.tsx builds currentUser.role.
      role: `Tier ${row.tier} · ${row.department ?? 'Unassigned'}`,
      initials: (row.full_name || '??').trim().split(/\s+/).slice(0, 2)
        .map(part => part[0]?.toUpperCase() ?? '').join('') || '??',
      avatarUrl: row.avatar_url,
      // Falls back to the tier-derived label when clearance was never
      // explicitly set. Flagged as a DISPLAY default only — it is not written
      // back to the database, so an unset clearance stays unset.
      clearance: row.clearance ?? `Tier ${row.tier}`,
      // DP-FIND-78 — the tier-derived fallback is GONE.
      //
      // This previously read `row.vault_access ?? (row.tier === 1 ? 'GRANTED'
      // : 'DENIED')`. Because the column was nullable and had never been
      // populated, EVERY Tier 1 row displayed "GRANTED" for a grant that
      // existed nowhere in the database — the UI asserting an access decision
      // the backend had never made. That is the display lie.
      //
      // Migration 20260810120000 backfills the column and makes it NOT NULL
      // DEFAULT 'DENIED', so a null is no longer reachable. The `?? 'DENIED'`
      // below is a fail-CLOSED guard for a row read before that migration
      // lands — never a tier-derived guess, and never 'GRANTED'.
      vaultAccess: row.vault_access ?? 'DENIED',
    })));
  }, []);

  useEffect(() => {
    loadAccessRecords();
  }, [loadAccessRecords]);

  // ── Global War Chest — live, replacing the hardcoded GLOBAL_WAR_CHEST ──
  // The former constant (a static 142,500 in lib/data.ts) displayed the same
  // figure regardless of what the database actually held, which is exactly
  // the class of number that masks an integration failure: it looks healthy
  // whether the finance backend works or not. It now derives from
  // public.financials and resolves to zero when there is nothing to sum.
  const [warChest, setWarChest] = useState(0);
  const [warChestError, setWarChestError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchFinancialOverview()
      .then(result => {
        if (cancelled) return;
        if ('error' in result) {
          // Fails to zero, not to a stale or invented figure.
          setWarChestError(result.error);
          setWarChest(0);
          return;
        }
        setWarChestError(null);
        // Realised cash only: settled receivables minus settled payables.
        // Pending/Overdue rows are claims, not money that has moved, so
        // counting them would overstate the balance.
        const settled = result.financials.filter(f => f.status === 'Paid');
        const inflow = settled
          .filter(f => f.transaction_type === TRANSACTION_TYPE.receivable)
          .reduce((sum, f) => sum + Number(f.amount), 0);
        const outflow = settled
          .filter(f => f.transaction_type === TRANSACTION_TYPE.payable)
          .reduce((sum, f) => sum + Number(f.amount), 0);
        setWarChest(inflow - outflow);
      })
      .catch(() => {
        if (!cancelled) {
          setWarChestError('Unable to load treasury data.');
          setWarChest(0);
        }
      });
    return () => { cancelled = true; };
  }, [payrollHistoryTick]);

  // DP-DIR-009 — Provision New Operator form state. Local useState + a plain
  // onSubmit handler, matching every other form in this app (FinancialLedger,
  // MissionBoard, TaskPanel) rather than useFormStatus/form actions.
  const [provisionEmail, setProvisionEmail] = useState('');
  // DP-FIND-85 — the operator's real name, captured at provisioning instead of
  // being derived from the email local-part (which is what put
  // 'gabrieldylan0109+rodney' into the roster).
  const [provisionName, setProvisionName] = useState('');
  const [provisionDepartment, setProvisionDepartment] = useState(PROVISION_DEPARTMENTS[0]);
  const [provisionTier, setProvisionTier] = useState(3);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [provisionSuccess, setProvisionSuccess] = useState(false);

  const handleProvisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProvisionError(null);
    setProvisionSuccess(false);
    setIsProvisioning(true);
    try {
      const result = await provisionOperator(provisionEmail.trim(), provisionDepartment, provisionTier, provisionName.trim());
      if ('error' in result) {
        // provisionOperator returns `{ error: string }` — a narrowed union, not
        // an opaque payload. The old `typeof === 'string'` branch plus an
        // `as { message?: … }` cast on the else side was dead weight: the
        // assertion described a shape the type system already ruled out, and
        // the branch it guarded was unreachable. Reading the field directly is
        // both correct and the thing strict TypeScript can actually verify.
        setProvisionError(result.error);
      } else {
        setProvisionSuccess(true);
        setProvisionEmail('');
        setProvisionName('');
        setProvisionDepartment(PROVISION_DEPARTMENTS[0]);
        setProvisionTier(3);
      }
    } catch (err: unknown) {
      // DP-FIND-63 — masked. Provisioning touches auth.admin, whose errors
      // can disclose account existence; that must not reach the UI. `err` is
      // logged narrowed but deliberately NOT surfaced: this is the one place
      // where showing the real message would be the vulnerability.
      console.error(
        '[ExecutiveVault] provisionOperator threw:',
        err instanceof Error ? err.message : String(err)
      );
      setProvisionError('The operator could not be provisioned. Please try again.');
    }
    setIsProvisioning(false);
  };

  // executiveUsers removed: it derived Tier 1 ids from the mock USERS roster
  // ('u-dylan' etc.), which can never match a live profiles UUID, and its
  // only consumer — the exec-board assignee filter — has been dropped for
  // exactly that reason.
  // `execProject` state removed with the switcher above it — same reason.
  const [execSearch, setExecSearch] = useState('');
  /**
   * Owns the optimistic/rollback/refresh cycle for Vault status drags. The
   * local error state it replaces is gone — the hook is the single source.
   */
  const execStatus = useOptimisticAction();
  /** Projects for the Exec Ops task form — tasks.project_id is NOT NULL. */
  const [execProjects, setExecProjects] = useState<ProjectRow[]>([]);
  const [execProjectId, setExecProjectId] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchProjects()
      .then(result => {
        if (cancelled || 'error' in result) return;
        const operational = result.filter(p => isDailyOperatorProjectStatus(p.status));
        setExecProjects(operational);
        // Preselect the first available project so the Vault's quick-add form
        // stays a one-field flow. The dropdown below still lets it be changed,
        // and the Server Action refuses a blank value regardless.
        setExecProjectId(prev => prev || operational[0]?.id || '');
      })
      .catch(err => console.error('[ExecutiveVault] fetchProjects threw:', err));
    return () => { cancelled = true; };
  }, []);
  const [selectedExecTask, setSelectedExecTask] = useState<Task | null>(null);
  const [showNewExecTask, setShowNewExecTask] = useState(false);
  const [draftExecTitle, setDraftExecTitle] = useState('');
  const [draftExecDueDate, setDraftExecDueDate] = useState('');
  // Default was the hardcoded mock id 'u-dylan' — not a UUID, so persisting
  // it would violate the assignee_id FK to profiles(id). Starts empty and is
  // populated from the live roster fetched below.
  const [draftExecAssignee, setDraftExecAssignee] = useState('');
  const [execProfiles, setExecProfiles] = useState<AssignableProfileRow[]>([]);
  const [isCreatingExecTask, setIsCreatingExecTask] = useState(false);
  const [execTaskError, setExecTaskError] = useState<string | null>(null);

  // Live operator roster for the Assign To dropdown, replacing the mock
  // USERS-derived list whose ids could never satisfy the foreign key.
  useEffect(() => {
    let cancelled = false;
    fetchAssignableProfiles('Executive Ops')
      .then(result => {
        if (cancelled) return;
        if (!result || !Array.isArray(result)) return;
        setExecProfiles(result);
        setDraftExecAssignee(prev => prev || result[0]?.id || '');
        setAllocations(prev => {
          const next = { ...prev };
          for (const p of result) {
            if (next[p.id] === undefined) next[p.id] = '';
          }
          return next;
        });
      })
      .catch(() => { /* dropdown stays empty; submit is guarded below */ });
    return () => { cancelled = true; };
  }, []);

  const poolCents = moneyToCents(poolInput);
  const retentionCents = poolCents === null ? 0 : Math.round(poolCents * 0.2);
  const availableCents = poolCents === null ? 0 : poolCents - retentionCents;
  const allocationCents = useMemo(() => {
    const byId: Record<string, number | null> = {};
    let sum = 0;
    let valid = true;
    for (const p of execProfiles) {
      const cents = moneyToCents(allocations[p.id] ?? '');
      byId[p.id] = cents;
      if (cents === null) valid = false;
      else sum += cents;
    }
    return { byId, sum, valid };
  }, [execProfiles, allocations]);
  const remainderCents = availableCents - allocationCents.sum;
  const canExecutePayroll =
    Boolean(runTitle.trim())
    && poolCents !== null
    && poolCents > 0
    && allocationCents.valid
    && allocationCents.sum > 0
    && remainderCents >= 0
    && execProfiles.length > 0
    && !isExecutingPayroll;

  const handleExecutePayroll = async () => {
    if (!canExecutePayroll || poolCents === null) return;

    const capturedTitle = runTitle.trim();
    const capturedPool = poolCents;
    const capturedRetention = retentionCents;
    const capturedAllocations = execProfiles
      .map(p => ({
        profileId: p.id,
        operatorName: p.full_name,
        amountCents: allocationCents.byId[p.id] ?? 0,
      }))
      .filter(row => row.amountCents > 0);
    const capturedRemainder = remainderCents;
    const pendingId = `pending-${Date.now()}`;

    const pendingRun: PayrollHistoryRun = {
      id: pendingId,
      title: capturedTitle,
      totalDistributablePool: (capturedPool / 100).toFixed(2),
      corporateRetention: (capturedRetention / 100).toFixed(2),
      status: 'EXECUTED',
      createdAt: new Date().toISOString(),
      isPending: true,
      distributions: capturedAllocations.map(row => ({
        id: `${pendingId}-${row.profileId}`,
        profileId: row.profileId,
        operatorName: row.operatorName,
        amount: (row.amountCents / 100).toFixed(2),
      })),
    };

    setPayrollError(null);
    setPayrollSuccess(null);
    setOptimisticPendingRuns(prev => [pendingRun, ...prev.filter(run => run.id !== pendingId)]);

    // Reset the form immediately — the server round trip must not block UX.
    setRunTitle('');
    setPoolInput('');
    setAllocations(prev => {
      const next: Record<string, string> = {};
      for (const id of Object.keys(prev)) next[id] = '';
      return next;
    });

    setIsExecutingPayroll(true);
    try {
      const result = await executeDistributionRun({
        title: capturedTitle,
        totalPool: (capturedPool / 100).toFixed(2),
        corporateRetention: (capturedRetention / 100).toFixed(2),
        allocations: capturedAllocations.map(row => ({
          profileId: row.profileId,
          amount: (row.amountCents / 100).toFixed(2),
        })),
      });
      if ('error' in result) {
        setOptimisticPendingRuns(prev => prev.filter(run => run.id !== pendingId));
        setPayrollError(result.error);
      } else {
        setOptimisticPendingRuns(prev => prev.filter(run => run.id !== pendingId));
        setPayrollSuccess(
          `Executed "${result.run.title}". Ledger outflow ${ghs((capturedRetention + capturedAllocations.reduce((sum, row) => sum + row.amountCents, 0)) / 100)}`
          + ` (retention ${ghs(capturedRetention / 100)} + ${capturedAllocations.length} allocation line(s)).`
          + (capturedRemainder > 0 ? ` ${ghs(capturedRemainder / 100)} retained in the War Chest.` : '')
        );
        setPayrollHistoryTick(n => n + 1);
      }
    } catch (err) {
      setOptimisticPendingRuns(prev => prev.filter(run => run.id !== pendingId));
      console.error('[ExecutiveVault] executeDistributionRun threw:', err);
      setPayrollError('The distribution run could not be executed. Please try again.');
    }
    setIsExecutingPayroll(false);
  };

  const [draggedExecTaskId, setDraggedExecTaskId] = useState<string | null>(null);
  const [dragOverExecCol, setDragOverExecCol] = useState<TaskStatus | null>(null);

  // Kanban board derives strictly from the global `tasks` prop — no local
  // shadow copy. Executive Ops tasks scoped to the currently viewed project,
  // same rule the old execTasks state applied.
  // projectId scoping REMOVED. mapTaskRowToTask sets projectId to undefined
  // for every live row (public.tasks has no project_id column), so
  // `t.projectId === execProject` could never match a database-backed task —
  // the same defect already fixed on the Mission Board. Left in place, it
  // would have made every task persisted below invisible the moment it
  // round-tripped through the server. Department is the real scope for this
  // board.
  const visibleExecTasks = useMemo(
    () => tasks.filter(t => t.department === 'Executive Ops'),
    [tasks]
  );

  /**
   * Vault status drag. Persisted through useOptimisticAction.
   *
   * This handler previously called onUpdateTask() and nothing else — pure
   * local state, no Server Action, so Vault moves vanished on refresh. It was
   * then rewritten with a hand-rolled try/catch rollback; that logic now lives
   * in the hook, which is the point of centralising it. What remains here is
   * only what is specific to THIS board: which task moved, and what to revert
   * to.
   */
  const handleDropOnExecColumn = (newStatus: TaskStatus) => {
    const taskId = draggedExecTaskId;
    setDraggedExecTaskId(null);
    setDragOverExecCol(null);
    if (!taskId) return;

    const moving = tasks.find(t => t.id === taskId);
    if (!moving) return;

    // Captured before the optimistic update mutates anything — reading it
    // inside the rollback closure would read the ALREADY-UPDATED value and
    // revert to the status it was supposed to undo.
    const previousStatus = moving.status;
    if (previousStatus === newStatus) return;

    void execStatus.execute({
      optimisticUpdate: () => onUpdateTask({ ...moving, status: newStatus }),
      action: () => updateTaskStatus(taskId, newStatus),
      rollbackUpdate: () => onUpdateTask({ ...moving, status: previousStatus }),
    });
  };

  /**
   * ZERO-TECH-DEBT: this previously minted a client-side id and pushed a
   * Task object into local React state via onAddTask() — the created task
   * never touched the network and vanished on refresh. It now writes a real
   * public.tasks row through the createTask Server Action, which calls
   * revalidatePath('/') so the row returns through the normal server prop.
   *
   * `status` is not sent: public.tasks.status is NOT NULL defaulting to
   * 'backlog', which is exactly the intended initial state — passing it
   * would duplicate a database default rather than add information.
   * `projectId` IS sent and is mandatory — tasks.project_id is NOT NULL as of
   * the multi-project migration, so an omitted value is rejected by the
   * database, not defaulted.
   */
  const handleNewExecTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftExecTitle.trim() || !draftExecDueDate.trim()) return;
    if (!execProjectId) {
      setExecTaskError('No project available. A Tier 1 operator must authorise one first.');
      return;
    }
    // Pre-submit duplicate check (project-scoped, case-insensitive, trimmed).
    // The real enforcement is createTask()'s own server-side check below —
    // this only saves a round trip for the common case.
    const dupeExecTask = findDuplicateTaskTitle(tasks, execProjectId, draftExecTitle);
    if (dupeExecTask) {
      setExecTaskError(`A task titled "${draftExecTitle.trim()}" already exists in this project (${dupeExecTask.id}).`);
      return;
    }

    setExecTaskError(null);
    setIsCreatingExecTask(true);
    // scope 'global' — the Vault creates top-level Executive Ops tasks, not
    // delegated sub-tasks. The Vault is already Tier 1 only, so this gate
    // should never fire here; it is declared so the server rule holds if the
    // Vault's own access ever widens.
    let result: Awaited<ReturnType<typeof createTask>>;
    try {
      result = await createTask({
      title: draftExecTitle.trim(),
      department: 'Executive Ops',
      priority: 'MEDIUM',
      assigneeId: draftExecAssignee || null,
      dueDate: draftExecDueDate,
      // Mandatory: tasks.project_id is NOT NULL. Preselected on load, so the
      // Vault's quick-add stays fast; the guard below refuses a blank.
      projectId: execProjectId,
      }, 'global');
    } catch (err: unknown) {
      setIsCreatingExecTask(false);
      console.error('[ExecutiveVault] createTask threw:', err instanceof Error ? err.message : String(err));
      setExecTaskError(
        err instanceof Error && err.message.startsWith('Unauthorized')
          ? 'Only Tier 1 executives may create executive tasks.'
          : 'The task could not be created. Please try again.'
      );
      return;
    }
    setIsCreatingExecTask(false);

    if ('error' in result) {
      setExecTaskError(result.error);
      return;
    }

    // Form state cleared only on confirmed success — a failed save keeps the
    // user's input so they can retry rather than silently losing it.
    setDraftExecTitle('');
    setDraftExecDueDate('');
    setDraftExecAssignee(execProfiles[0]?.id ?? '');
    setShowNewExecTask(false);
  };

  const handleUpdateExecTask = (updated: Task) => {
    onUpdateTask(updated);
    setSelectedExecTask(updated);
  };

  const handleDeleteExecTask = (id: string) => {
    onDeleteTask(id);
    setSelectedExecTask(null);
  };

  const filteredExecTasks = useMemo(() => {
    // assigneeId is nullable now — an unassigned task has no executive owner
    // by definition, so it is excluded rather than coerced.
    // The "assignee must be an executive" filter is gone: executiveUsers was
    // derived from the mock USERS roster (ids like 'u-dylan'), which can
    // never match a live profiles UUID — so it silently emptied this board
    // for every database-backed task. The department scope above is the
    // real boundary, and the Vault itself is already Tier 1-gated at both
    // the sidebar (L1) and mount (L2).
    let list = visibleExecTasks;
    if (execSearch.trim()) {
      const q = execSearch.toLowerCase();
      list = list.filter(tk => tk.title.toLowerCase().includes(q) || tk.id.toLowerCase().includes(q));
    }
    return list;
  }, [visibleExecTasks, execSearch]);

  // ── REVIEW BOTTLENECK — live server aggregate ───────────────────────────
  // Replaces `filteredExecTasks.filter(...)`, which counted only the Executive
  // Ops tasks already loaded on THIS screen and further narrowed by the local
  // search box — so the headline number shrank as the operator typed. A
  // "Review Bottleneck" on an executive dashboard means the company-wide
  // count, which only a server aggregate can supply.
  const [bottleneck, setBottleneck] = useState<ReviewBottleneck | null>(null);
  const [bottleneckError, setBottleneckError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchReviewBottleneck()
      .then(result => {
        if (cancelled) return;
        // Tier 2/3 receive a refusal by design — see fetchReviewBottleneck.
        if ('error' in result) setBottleneckError(result.error);
        else setBottleneck(result);
      })
      .catch(err => console.error('[ExecutiveVault] fetchReviewBottleneck threw:', err));
    return () => { cancelled = true; };
    // Re-runs when the task corpus changes identity, which is what the
    // revalidatePath('/', 'layout') in every task mutation produces.
  }, [tasks]);

  const reviewExecCount = bottleneck?.total ?? 0;


  // ── Compliance handlers — all network-backed ─────────────────────────
  // These three previously mutated the local array only, with a client-side
  // id (`c-${Date.now()}`); an obligation entered here vanished on refresh.
  // Note the local mutator below is deliberately NOT named
  // updateComplianceRecord — that identifier is now the imported Server
  // Action, and shadowing it would have silently turned every database write
  // into a local no-op.

  const addComplianceRecord = async () => {
    setComplianceBusy(true);
    setComplianceError(null);
    const result = await createComplianceRecord();
    if ('error' in result) setComplianceError(result.error);
    else await loadComplianceRecords();
    setComplianceBusy(false);
  };

  /** Updates the local mirror only — used for responsive typing. */
  const patchComplianceLocal = (id: string, field: keyof ComplianceRecord, value: string) => {
    setComplianceRecords(prev => prev.map(record => record.id === id ? { ...record, [field]: value } : record));
  };

  /** Writes one field to the database. Blur for free text, immediate for selects. */
  const persistCompliance = async (id: string, patch: UpdateComplianceRecordInput) => {
    setComplianceError(null);
    const result = await updateComplianceRecord(id, patch);
    if ('error' in result) {
      setComplianceError(result.error);
    }
    // Always re-sync: on failure to discard a value the database rejected,
    // on success to pick up the server's canonical two-decimal amount.
    await loadComplianceRecords();
  };

  const removeComplianceRecord = async (id: string) => {
    setComplianceBusy(true);
    setComplianceError(null);
    const result = await deleteComplianceRecord(id);
    if ('error' in result) setComplianceError(result.error);
    else await loadComplianceRecords();
    setComplianceBusy(false);
  };

  // `amount` is a canonical decimal string in state ('1250.50') but the cell
  // is a free-text input, so a partially-typed value ('6,1') is held in a
  // per-row draft until blur, at which point the Server Action parses it.
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});

  // ── CRM handlers — all network-backed ────────────────────────────────
  // The former versions of these three mutated the local array only: a deal
  // added here was a "sticky note" that vanished on refresh. The client-side
  // id generator (`d-${Date.now()}`) is gone; ids now come from the database.

  const addClientDeal = async () => {
    setCrmBusy(true);
    setCrmError(null);
    const result = await createClientDeal();
    if ('error' in result) setCrmError(result.error);
    else await loadClientDeals();
    setCrmBusy(false);
  };

  /** Updates the local mirror only — used for responsive typing. Persistence
   *  happens in persistClientDeal() on blur. */
  const patchClientDealLocal = (id: string, field: keyof ClientDeal, value: string) => {
    setClientDeals(prev => prev.map(record => record.id === id ? { ...record, [field]: value } : record));
  };

  /** Writes one field to the database. Called on blur for free-text inputs
   *  and immediately for selects (where there is no meaningful "done
   *  typing" moment). */
  const persistClientDeal = async (id: string, patch: UpdateClientDealInput) => {
    setCrmError(null);
    const result = await updateClientDeal(id, patch);
    if ('error' in result) {
      setCrmError(result.error);
      // Re-sync from the server so the UI cannot keep showing a value that
      // was rejected — the mirror must never diverge silently.
      await loadClientDeals();
    }
  };

  const removeClientDeal = async (id: string) => {
    setCrmBusy(true);
    setCrmError(null);
    const result = await deleteClientDeal(id);
    if ('error' in result) setCrmError(result.error);
    else await loadClientDeals();
    setCrmBusy(false);
  };

  /**
   * Persists a clearance / vault-access change. This previously mutated the
   * local array only — a security decision that looked applied and silently
   * evaporated on refresh, which is the most dangerous possible failure mode
   * for an access-control panel.
   *
   * The optimistic local patch is applied first for responsiveness, then
   * reconciled: on failure the mirror is reloaded from the server so the UI
   * can never keep displaying a permission the database refused.
   */
  const updateAccessRecord = async (id: string, field: 'clearance' | 'vaultAccess', value: string) => {
    setAccessError(null);
    setAccessBusyId(id);
    setAccessRecords(prev => prev.map(record => record.id === id ? { ...record, [field]: value } : record));

    const result = await updateUserAccess(
      id,
      field === 'clearance'
        ? { clearance: value }
        : { vaultAccess: value as VaultAccessStatus }
    );

    if ('error' in result) {
      setAccessError(result.error);
    }
    // Reload either way: on failure to discard the rejected optimistic value,
    // on success to confirm what the database actually stored.
    await loadAccessRecords();
    setAccessBusyId(null);
  };

  const t = {
    bg: dark ? 'bg-bgApp text-zinc-300' : 'bg-bgOffWhite text-zinc-600',
    card: dark ? 'bg-bgPanel border-zinc-800' : 'bg-white border-zinc-200 shadow-sm',
    text: dark ? 'text-white' : 'text-zinc-900',
    sub: dark ? 'text-zinc-500' : 'text-zinc-600',
    input: dark ? 'bg-bgInput border-zinc-800 text-white' : 'bg-zinc-300 border-zinc-400 text-zinc-900',
    row: dark ? 'border-zinc-800' : 'border-zinc-400',
    tab: dark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-600 hover:text-zinc-700',
    tabActive: dark ? 'text-white border-white' : 'text-zinc-900 border-zinc-900',
    badge: dark ? 'border-zinc-700 text-zinc-500' : 'border-zinc-300 text-zinc-500',
    badgeActive: dark ? 'bg-white text-black' : 'bg-zinc-900 text-white',
    banner: dark ? 'bg-bgPanel border-zinc-800' : 'bg-bgOffWhite border-zinc-400',
  };

  // L1 RBAC Enforcement — placed after every hook above has run
  // unconditionally (an early return before hook calls would violate the
  // Rules of Hooks), but before any JSX is produced: unlike every other
  // Tier-1-exclusive surface in this app (MissionBoard's DepartmentSwitcher/
  // Intelligence Ticker, Sidebar's vault nav item), ExecutiveVault
  // previously had no internal guard of its own — it relied entirely on the
  // caller only rendering it when currentView === 'vault', with no
  // isExecutive() check backing that up. This restores the same
  // structural-exclusion convention used everywhere else: the entire Vault
  // (financials, compliance, client intel, access control, and now the
  // Activity Matrix) never renders for a non-Tier-1 user, not merely
  // hidden via CSS.
  if (!isExecutive(currentUser)) return null;

  return (
    <div className={`relative flex-1 overflow-y-auto p-8 ${t.bg}`}>
      {/* Fixed ambient backdrop — pinned to the viewport (not scrolling
          with the vault's own content), pointer-events-none so the HTML UI
          on top stays fully interactive. Tier-1 exclusive by construction:
          this whole component (and therefore this layer) already returned
          null above for anyone else. */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <Suspense fallback={<div className="h-full w-full animate-pulse bg-zinc-950/80" aria-hidden />}>
          <ActivityMatrix auditLog={auditLog} dark={dark} isPaused={isTabTransitioning} />
        </Suspense>
      </div>

      {/* Explicit stacking wrapper for the rest of the Vault's real content.
          Necessary, not decorative: an unpositioned sibling paints BEHIND a
          `position: fixed` element regardless of z-index value — only an
          element that is itself positioned (relative + z-10, here) competes
          in the same stacking order as the fixed backdrop above it. */}
      <div className="relative z-10">
      <div className="flex items-center gap-3 mb-2">
        <div className={`p-2 rounded-lg border ${t.card}`}>
          <Lock size={18} />
        </div>
        <div>
          <h1 className={`text-3xl font-bold tracking-tight ${t.text}`}>Executive Vault</h1>
          <p className={`text-xs ${t.sub}`}>Tier 1 clearance. This subtree is never mounted for lower tiers.</p>
        </div>
      </div>

      <div className={`flex gap-1 border-b mb-8 mt-6 overflow-x-auto ${t.row}`}>
        {TABS.map(tabItem => (
          <button
            key={tabItem.id}
            onClick={() => {
              setIsTabTransitioning(true);
              setTab(tabItem.id);
            }}
            className={`flex items-center gap-2 px-4 py-3 text-xs font-medium whitespace-nowrap border-b-2 transition-colors -mb-px ${
              tab === tabItem.id ? t.tabActive : `${t.tab} border-transparent`
            }`}
          >
            <tabItem.icon size={14} />
            {tabItem.label}
          </button>
        ))}
      </div>

      {tab === 'treasury' && (
        <div className="space-y-8">
          <div>
            <p className={`text-[10px] font-bold tracking-widest uppercase mb-2 ${t.sub}`}>Global War Chest (All-Time)</p>
            {/* DP-FIND-50 — never coerce a failed fetch into GH₵0.00.
                warChest is useState(0), so an errored load previously still
                rendered a confident "GH₵0.00" headline with the error text
                below it. A director reading that top line sees a real balance
                of zero, not a failure. On error the figure is replaced by a
                muted dash and the reason; the number is shown ONLY when it
                was actually retrieved. */}
            {warChestError ? (
              <>
                <p className={`text-5xl font-mono font-bold tracking-tighter ${t.sub}`}>—</p>
                <p className="mt-1 text-xs font-medium text-rose-400">
                  Balance unavailable — {warChestError}
                </p>
              </>
            ) : (
              <>
                <p className={`text-5xl font-mono font-bold tracking-tighter ${t.text}`}>{ghs(warChest)}</p>
                {warChest === 0 && <p className={`mt-1 text-xs ${t.sub}`}>No settled transactions recorded.</p>}
              </>
            )}
          </div>

          {/* "Select Active Project" dropdown removed — PROJECTS was two
              fabricated projects with no backing table. Revenue-to-model
              mockup replaced by a live Distribution Run that writes
              payroll_runs / payroll_distributions. */}
          <div className={`rounded-xl border p-6 space-y-5 ${t.card}`}>
            <div>
              <h2 className={`text-sm font-semibold ${t.text}`}>New Distribution Run</h2>
              <p className={`mt-1 text-xs ${t.sub}`}>
                20% locks to the Corporate War Chest. Allocate up to 80% to operators — any unallocated balance stays in the Global War Chest as retained earnings.
              </p>
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1.5 ${t.sub}`}>Run Title</label>
              <input
                value={runTitle}
                onChange={e => { setRunTitle(e.target.value); setPayrollSuccess(null); }}
                maxLength={120}
                placeholder="Q3 Distribution"
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${t.input}`}
              />
            </div>

            <div>
              <label className={`block text-xs font-medium mb-1.5 ${t.sub}`}>Distributable Pool (GH₵)</label>
              <div className="relative">
                <span
                  className={`pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-sm font-medium ${t.sub}`}
                  aria-hidden="true"
                >
                  GH₵
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={poolInput}
                  onChange={e => { setPoolInput(e.target.value); setPayrollSuccess(null); }}
                  placeholder="0.00"
                  aria-label="Distributable pool in Ghanaian cedis"
                  className={`w-full rounded-xl border py-2.5 pl-14 pr-3.5 text-sm outline-none ${t.input}`}
                />
              </div>
            </div>

            <div className={`grid grid-cols-2 gap-3 rounded-xl border px-4 py-3 ${t.row}`}>
              <div>
                <p className={`text-[10px] font-bold tracking-widest uppercase ${t.sub}`}>Corporate War Chest</p>
                <p className={`mt-1 text-sm font-mono ${t.text}`}>{ghs(retentionCents / 100)}</p>
                <p className={`text-[10px] ${t.sub}`}>20% · LOCKED</p>
              </div>
              <div>
                <p className={`text-[10px] font-bold tracking-widest uppercase ${t.sub}`}>Available to Allocate</p>
                <p className={`mt-1 text-sm font-mono ${t.text}`}>{ghs(availableCents / 100)}</p>
                <p className={`text-[10px] ${t.sub}`}>80% of pool</p>
              </div>
            </div>
          </div>

          <div className={`rounded-xl border overflow-hidden ${t.card}`}>
            <div className={`grid grid-cols-[1.4fr_1fr_1fr] gap-4 px-6 py-3 text-[10px] font-bold tracking-widest uppercase ${t.sub} border-b ${t.row}`}>
              <span>Operator</span><span>Department</span><span>Amount (GH₵)</span>
            </div>
            {execProfiles.length === 0 && (
              <div className={`px-6 py-8 text-center text-sm ${t.sub}`}>
                No personnel records.
              </div>
            )}
            {execProfiles.map((p) => (
              <div key={p.id} className={`grid grid-cols-[1.4fr_1fr_1fr] gap-4 px-6 py-4 items-center border-b last:border-0 ${t.row}`}>
                <span className={`text-sm font-semibold ${t.text}`}>{p.full_name}</span>
                <span className={`text-sm ${t.sub}`}>{p.department ?? 'Unassigned'}</span>
                <div className="relative">
                  <span
                    className={`pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-xs font-medium ${t.sub}`}
                    aria-hidden="true"
                  >
                    GH₵
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={allocations[p.id] ?? ''}
                    onChange={e => {
                      setPayrollSuccess(null);
                      setAllocations(prev => ({ ...prev, [p.id]: e.target.value }));
                    }}
                    placeholder="0.00"
                    aria-label={`Allocation for ${p.full_name}`}
                    className={`w-full rounded-xl border py-2 pl-12 pr-3 text-sm font-mono outline-none ${t.input}`}
                  />
                </div>
              </div>
            ))}
            <div className={`flex flex-wrap items-center justify-between gap-3 px-6 py-4 ${t.row}`}>
              <p className={`text-xs ${canExecutePayroll ? 'text-emerald-400' : t.sub}`}>
                {poolCents === null || poolCents <= 0
                  ? 'Enter a pool to unlock allocation.'
                  : allocationCents.sum <= 0
                    ? 'Assign at least one operator allocation to unlock Execute.'
                    : remainderCents < 0
                      ? `Over-allocated by ${ghs(Math.abs(remainderCents) / 100)}.`
                      : remainderCents > 0
                        ? `${ghs(remainderCents / 100)} unallocated — stays in the War Chest as retained earnings.`
                        : 'Allocations use the full 80% pool.'}
              </p>
              <button
                type="button"
                onClick={() => void handleExecutePayroll()}
                disabled={!canExecutePayroll}
                className="rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isExecutingPayroll ? 'Executing…' : 'Execute Payroll'}
              </button>
            </div>
            {payrollError && <p className="px-6 pb-4 text-xs font-medium text-rose-400">{payrollError}</p>}
            {payrollSuccess && <p className="px-6 pb-4 text-xs font-medium text-emerald-400">{payrollSuccess}</p>}
          </div>

          <Suspense fallback={
            <div className="space-y-3" role="status" aria-label="Loading">
              <div className="h-10 w-48 animate-pulse rounded-xl border border-white/5 bg-zinc-900/70" />
              <div className="h-40 w-full animate-pulse rounded-xl border border-white/5 bg-zinc-900/70" />
            </div>
          }>
            <PayrollHistory dark={dark} refreshKey={payrollHistoryTick} pendingRuns={optimisticPendingRuns} />
          </Suspense>
        </div>
      )}

      {tab === 'clients' && (
        <div className={`rounded-xl border overflow-hidden ${t.card}`}>
          <div className={`grid grid-cols-[1.1fr_1fr_1fr_1fr_0.8fr_0.9fr] gap-4 px-6 py-3 text-[10px] font-bold tracking-widest uppercase ${t.sub} border-b ${t.row}`}>
            <span>Client</span><span>Deal</span><span>Last Contacted</span><span>Next Action</span><span>Stage</span><span>Owner</span>
          </div>
          {clientDeals.length === 0 && (
            <div className={`px-6 py-10 text-center text-sm ${t.sub}`}>
              No active client deals.
            </div>
          )}
          {clientDeals.map(record => {
            // Owner resolves against the LIVE profiles roster — matching on
            // the mock USERS array could never succeed now that owner_id is
            // a real profiles UUID.
            const ownerProfile = execProfiles.find(p => p.id === record.ownerId);
            return (
            <div key={record.id} className={`grid grid-cols-[1.1fr_1fr_1fr_1fr_0.8fr_0.9fr] gap-4 px-6 py-4 items-center border-b last:border-0 ${t.row}`}>
              {/* Free-text cells: edit the local mirror on change for
                  responsiveness, write to the database on blur. */}
              <input
                value={record.client}
                onChange={e => patchClientDealLocal(record.id, 'client', e.target.value)}
                onBlur={e => persistClientDeal(record.id, { client: e.target.value })}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Client"
              />
              <input
                value={record.deal}
                onChange={e => patchClientDealLocal(record.id, 'deal', e.target.value)}
                onBlur={e => persistClientDeal(record.id, { deal: e.target.value })}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Deal"
              />
              <input
                type="date"
                value={toDateInputValue(record.lastContacted)}
                onChange={e => {
                  const next = e.target.value;
                  patchClientDealLocal(record.id, 'lastContacted', next);
                  persistClientDeal(record.id, { lastContacted: next });
                }}
                className={`dp-date w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                aria-label="Last contacted"
              />
              <input
                value={record.nextAction}
                onChange={e => patchClientDealLocal(record.id, 'nextAction', e.target.value)}
                onBlur={e => persistClientDeal(record.id, { nextAction: e.target.value })}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Next action"
              />
              <div className="flex items-center gap-2">
                {/* Selects persist immediately — there is no "finished
                    typing" moment to wait for. */}
                <select
                  value={record.stage}
                  onChange={e => {
                    patchClientDealLocal(record.id, 'stage', e.target.value);
                    persistClientDeal(record.id, { stage: e.target.value });
                  }}
                  className={`dp-select w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                >
                  {STAGE_OPTIONS.map(option => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeClientDeal(record.id)}
                  disabled={crmBusy}
                  className={`text-zinc-400 hover:text-red-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex items-center gap-2">
                {/* Avatar takes the mock User shape; the live profile has no
                    initials/color columns, so it is rendered from the
                    resolved full_name instead of a fabricated User object. */}
                <div className={`w-8 h-8 rounded-full shrink-0 grid place-items-center text-[10px] font-bold ${dark ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-300 text-zinc-700'}`}>
                  {(ownerProfile?.full_name ?? '—').slice(0, 2).toUpperCase()}
                </div>
                <select
                  value={record.ownerId ?? ''}
                  onChange={e => {
                    patchClientDealLocal(record.id, 'ownerId', e.target.value);
                    persistClientDeal(record.id, { ownerId: e.target.value || null });
                  }}
                  className={`dp-select w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                >
                  {/* owner_id is ON DELETE SET NULL, so unowned is a real,
                      representable state and needs a selectable option. */}
                  <option value="">— Unowned —</option>
                  {execProfiles.map(p => (
                    <option key={p.id} value={p.id}>{p.full_name}</option>
                  ))}
                </select>
              </div>
            </div>
            );
          })}
          <div className="px-6 py-4">
            <button
              type="button"
              onClick={addClientDeal}
              disabled={crmBusy}
              className={`flex items-center gap-2 text-sm font-medium ${t.sub} hover:text-slate-900 dark:hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <Plus size={14} /> {crmBusy ? 'Saving…' : 'Add deal'}
            </button>
            {crmError && <p className="mt-2 text-xs font-medium text-rose-400">{crmError}</p>}
          </div>
        </div>
      )}

      {tab === 'compliance' && (
        <div className={`rounded-xl border overflow-hidden ${t.card}`}>
          <div className={`grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-4 px-6 py-3 text-[10px] font-bold tracking-widest uppercase ${t.sub} border-b ${t.row}`}>
            <span>Obligation</span>
            <span>Authority</span>
            <span>Due</span>
            <span>Amount (GH₵)</span>
            <span>Status</span>
          </div>
          {complianceRecords.length === 0 && (
            <div className={`px-6 py-10 text-center text-sm ${t.sub}`}>
              No compliance records pending.
            </div>
          )}
          {complianceRecords.map(record => (
            <div key={record.id} className={`grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-4 px-6 py-4 items-center border-b last:border-0 ${t.row}`}>
              <input
                value={record.obligation}
                onChange={e => patchComplianceLocal(record.id, 'obligation', e.target.value)}
                onBlur={e => persistCompliance(record.id, { obligation: e.target.value })}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Obligation name"
              />
              <input
                value={record.authority}
                onChange={e => patchComplianceLocal(record.id, 'authority', e.target.value)}
                onBlur={e => persistCompliance(record.id, { authority: e.target.value })}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Authority"
              />
              {/* due is a `date` column as of migration 20260818120000, so
                  the ISO guard and the amber "Legacy:" hint are gone with it —
                  the database now rejects anything that is not a real date, and
                  a workaround for a class of value that can no longer exist is
                  just noise for the next reader.
     
                  Clearing the field is now legitimate: NULL means "no deadline
                  recorded". The old onBlur refused to write an empty value
                  because doing so destroyed an unparseable legacy string; there
                  is nothing left to protect, and refusing would make a deadline
                  impossible to remove. */}
              <input
                type="date"
                value={record.due}
                onChange={e => patchComplianceLocal(record.id, 'due', e.target.value)}
                onBlur={e => {
                  if (e.target.value === record.due) return; // no-op write
                  persistCompliance(record.id, { due: e.target.value });
                }}
                className={`dp-date w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
              />

              {/* Amount is a canonical two-decimal string in state. The
                  draft holds the raw keystrokes while typing; blur sends
                  that string to the Server Action, which persists it as
                  text into numeric(12,2) — never as a JS float.
                  type="text" + inputMode="decimal" (not type="number"):
                  native step="0.01" validation is itself binary-float and
                  rejects legal values such as 0.07 / 1.29. Scale is
                  enforced in parseAmount. */}
              <input
                type="text"
                inputMode="decimal"
                step="0.01"
                min="0"
                autoComplete="off"
                aria-label="Amount in Ghanaian cedis"
                title={ghs(Number(record.amount))}
                value={amountDrafts[record.id] ?? ghs(Number(record.amount))}
                onFocus={() => {
                  setAmountDrafts(prev => (
                    prev[record.id] !== undefined
                      ? prev
                      : { ...prev, [record.id]: record.amount }
                  ));
                }}
                onChange={e => setAmountDrafts(prev => ({ ...prev, [record.id]: e.target.value }))}
                onBlur={async e => {
                  const raw = e.target.value;
                  setAmountDrafts(prev => {
                    const next = { ...prev };
                    delete next[record.id];
                    return next;
                  });
                  await persistCompliance(record.id, { amount: raw });
                }}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm font-mono tabular-nums outline-none ${t.input}`}
                placeholder="0.00"
              />
              <div className="flex items-center gap-2">
                <select
                  value={record.status}
                  onChange={e => {
                    patchComplianceLocal(record.id, 'status', e.target.value);
                    persistCompliance(record.id, { status: e.target.value });
                  }}
                  className={`dp-select w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                >
                  {STATUS_OPTIONS.map(option => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeComplianceRecord(record.id)}
                  disabled={complianceBusy}
                  className={`text-zinc-400 hover:text-red-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <X size={18} />
                </button>
              </div>
            </div>
          ))}
          <div className="px-6 py-4">
            <button
              type="button"
              onClick={addComplianceRecord}
              disabled={complianceBusy}
              className={`flex items-center gap-2 text-sm font-medium ${t.sub} hover:text-slate-900 dark:hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <Plus size={14} /> {complianceBusy ? 'Saving…' : 'Add obligation'}
            </button>
            {complianceError && <p className="mt-2 text-xs font-medium text-rose-400">{complianceError}</p>}
          </div>
        </div>
      )}

      {tab === 'access' && (
        <>
        <div className={`rounded-xl border overflow-hidden ${t.card}`}>
          <div className={`grid grid-cols-[1fr_1fr_1.5fr_1fr] gap-4 px-6 py-3 text-[10px] font-bold tracking-widest uppercase ${t.sub} border-b ${t.row}`}>
            <span>Member</span><span>Role</span><span>Clearance</span><span>Vault Access</span>
          </div>
          {accessRecords.length === 0 && (
            <div className={`px-6 py-10 text-center text-sm ${t.sub}`}>
              No personnel records. Provision an operator below to populate this roster.
            </div>
          )}
          {accessError && (
            <div className="px-6 py-3 text-xs font-medium text-rose-400">{accessError}</div>
          )}
          {accessRecords.map(record => {
            // public.profiles has no `color` column, so the avatar tint is
            // DERIVED deterministically from the row id — the same person
            // always gets the same colour across sessions and devices,
            // without storing a preference or falling back to a flat grey
            // for everyone. Palette is the warm, muted Humanist Depth set
            // (no harsh primaries).
            const userColor = AVATAR_TINTS[hashToIndex(record.id, AVATAR_TINTS.length)];
            return (
            <div key={record.id} className={`grid grid-cols-[1fr_1fr_1.5fr_1fr] gap-4 px-6 py-4 items-center border-b last:border-0 ${t.row}`}>
              <div className="flex items-center gap-3">
                {/* Avatar with initials fallback.
     
                    The initials circle is rendered UNDERNEATH the image rather
                    than as an either/or branch: if the signed URL expires or
                    the object 404s, the <img> simply disappears and the
                    initials are already in place. A conditional would leave an
                    empty hole in that case, because the failure happens after
                    React has committed.
     
                    The tint is derived from the row id (see above), so a
                    person keeps the same colour across sessions and devices
                    without storing a preference. */}
                <div className={`relative h-8 w-8 shrink-0 overflow-hidden rounded-full border ${dark ? 'border-white/10' : 'border-zinc-300'} ${userColor}`}>
                  <span className="absolute inset-0 flex items-center justify-center text-xs font-bold text-white">
                    {record.initials}
                  </span>
                  {record.avatarUrl && (
                    <OptimizedAvatar
                      src={record.avatarUrl}
                      alt=""
                      size={32}
                      fill
                      sizes="32px"
                      className="absolute inset-0"
                    />
                  )}
                </div>
                <span className={`text-sm font-semibold ${t.text}`}>{record.member}</span>
              </div>
              <span className={`text-sm ${t.sub}`}>{record.role}</span>
              {/* Both selects lock while this row's write is in flight —
                  without it, rapid changes could land out of order and leave
                  the panel showing a permission the database never stored. */}
              <select
                value={record.clearance}
                onChange={e => updateAccessRecord(record.id, 'clearance', e.target.value)}
                disabled={accessBusyId === record.id}
                className={`dp-select w-full rounded-xl border px-3.5 py-2 text-sm outline-none disabled:opacity-50 disabled:cursor-not-allowed ${t.input}`}
              >
                {/* The stored value may not be in CLEARANCE_OPTIONS (it is a
                    free text column). Surfacing it as an extra option keeps
                    the select controlled instead of silently displaying the
                    first entry while holding a different value. */}
                {!CLEARANCE_OPTIONS.includes(record.clearance) && (
                  <option value={record.clearance}>{record.clearance}</option>
                )}
                {CLEARANCE_OPTIONS.map(option => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
              <select
                value={record.vaultAccess}
                onChange={e => updateAccessRecord(record.id, 'vaultAccess', e.target.value)}
                disabled={accessBusyId === record.id}
                className={`dp-select w-full rounded-xl border px-3.5 py-2 text-sm font-bold outline-none disabled:opacity-50 disabled:cursor-not-allowed ${t.input}`}
              >
                {VAULT_ACCESS_OPTIONS.map(option => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </div>
            );
          })}
        </div>

        {/* DP-DIR-009 — Provision New Operator. Soft rounded corners + a
            gentle shadow per DP-SOP-DSN-001 Rev 2.0 (no rounded-none, no
            hard shadows) — the same soft-UI exception FinancialLedger.tsx
            already carves out from this app's default sharp-border
            language, applied here to this one new section rather than the
            rest of the Vault. */}
        <div className={`mt-6 rounded-2xl border p-6 shadow-sm ${t.card}`}>
          <div className="flex items-center gap-2 mb-1">
            <UserPlus size={16} className={t.sub} />
            <h3 className={`text-sm font-bold uppercase tracking-wide ${t.text}`}>Provision New Operator</h3>
          </div>
          <p className={`text-xs mb-5 ${t.sub}`}>Invite a new team member and assign their initial department and clearance tier.</p>
          <form onSubmit={handleProvisionSubmit} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${t.sub}`}>Display Name</label>
              <input
                type="text"
                required
                value={provisionName}
                onChange={e => setProvisionName(e.target.value)}
                placeholder="Rodney Mensah"
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${t.input}`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${t.sub}`}>Email</label>
              <input
                type="email"
                required
                value={provisionEmail}
                onChange={e => setProvisionEmail(e.target.value)}
                placeholder="operator@digitalpoint.com"
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${t.input}`}
              />
            </div>
            <div>
              <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${t.sub}`}>Department</label>
              <select
                value={provisionDepartment}
                onChange={e => {
                  const next = asDepartmentLabel(e.target.value);
                  if (next) setProvisionDepartment(next);
                }}
                className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${t.input}`}
              >
                {PROVISION_DEPARTMENTS.map(dept => (
                  <option key={dept} value={dept}>{dept}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${t.sub}`}>Tier</label>
              <select
                value={provisionTier}
                onChange={e => setProvisionTier(Number(e.target.value))}
                className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${t.input}`}
              >
                <option value={1}>Tier 1</option>
                <option value={2}>Tier 2</option>
                <option value={3}>Tier 3</option>
              </select>
            </div>
            <div className="sm:col-span-4 flex items-center justify-between gap-3 pt-1">
              <div>
                {provisionError && <p className="text-xs font-medium text-rose-400">{provisionError}</p>}
                {provisionSuccess && <p className="text-xs font-medium text-emerald-400">Invitation sent successfully.</p>}
              </div>
              <button
                type="submit"
                disabled={isProvisioning}
                className="shrink-0 flex items-center gap-2 rounded-xl bg-blue-600 text-white px-5 py-2.5 text-sm font-semibold shadow-sm hover:bg-blue-500 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isProvisioning && <Loader2 size={14} className="animate-spin" />}
                {isProvisioning ? 'Provisioning…' : 'Provision Operator'}
              </button>
            </div>
          </form>
        </div>
        </>
      )}

      {tab === 'ops' && (
        <div className={`flex-1 overflow-auto flex flex-col p-8 ${t.bg}`}>
          {/* Header */}
          {/* Project switcher removed — it listed two fabricated projects and
              scoped nothing (projectId is undefined on every live task, so
              the filter it once drove was already deleted). Search is now the
              only control here, so the header no longer needs
              justify-between to separate two items. */}
          <div className="flex items-center mb-6 gap-4">
            <div className="relative flex-1 max-w-xs">
              <Search size={16} className={`absolute left-3 top-1/2 -translate-y-1/2 ${t.sub}`} />
              <input
                value={execSearch}
                onChange={e => setExecSearch(e.target.value)}
                placeholder="Search tasks or IDs..."
                className={`w-full rounded-full border pl-9 pr-4 py-1.5 text-sm outline-none ${t.input}`}
              />
            </div>
          </div>

          {/* Review Bottleneck */}
          <div className={`flex items-center justify-between rounded-xl border p-5 mb-6 ${t.banner}`}>
            <div>
              <p className={`text-[10px] font-bold tracking-widest uppercase mb-1 ${t.sub}`}>Review Bottleneck</p>
              {bottleneckError ? (
                <p className={`text-sm font-medium ${t.sub}`}>{bottleneckError}</p>
              ) : bottleneck === null ? (
                <p className={`text-sm ${t.sub}`}>Loading review metrics…</p>
              ) : (
                <>
                  <p className={`text-2xl font-bold ${t.text}`}>{reviewExecCount} {reviewExecCount === 1 ? 'Task' : 'Tasks'} Pending</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {bottleneck.overdue > 0 && (
                      <span className="text-xs font-semibold text-rose-400">{bottleneck.overdue} overdue</span>
                    )}
                    {bottleneck.byDepartment.slice(0, 4).map(d => (
                      <span key={d.department} className={`text-[11px] ${t.sub}`}>
                        {d.department} <span className="font-mono font-semibold">{d.count}</span>
                      </span>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* A refused status write is stated. Without this the card silently
              snaps back and the operator has no idea whether they mis-dropped
              or the server refused. */}
          {execStatus.error && (
            <div className="mb-4 flex items-start justify-between gap-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3">
              <p className="text-sm font-medium text-rose-400">{execStatus.error}</p>
              <button
                type="button"
                onClick={execStatus.clearError}
                className="shrink-0 text-xs font-semibold uppercase tracking-wide text-rose-400 hover:text-rose-300"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Kanban */}
          <div className="flex gap-4 flex-1 overflow-x-auto pb-4">
            {STATUSES.map(col => {
              const columnTasks = filteredExecTasks.filter(tk => tk.status === col.key);
              return (
                <section
                  key={col.key}
                  onDragOver={e => { e.preventDefault(); setDragOverExecCol(col.key); }}
                  onDragLeave={() => setDragOverExecCol(prev => (prev === col.key ? null : prev))}
                  onDrop={e => { e.preventDefault(); handleDropOnExecColumn(col.key); }}
                  className={`flex-1 min-w-[220px] flex flex-col rounded-xl transition-colors duration-150 ${
                    dragOverExecCol === col.key ? (dark ? 'bg-zinc-900/40' : 'bg-zinc-100/70') : ''
                  }`}
                >
                  <header className="flex items-center justify-between mb-3 px-1">
                    <div className="flex items-center gap-2">
                      <col.icon size={14} className={t.sub} />
                      <h3 className={`text-sm font-semibold ${dark ? 'text-zinc-300' : 'text-zinc-700'}`}>{col.label}</h3>
                      <span className={`font-mono text-[11px] ${t.sub}`}>{columnTasks.length}</span>
                    </div>
                    {col.key === 'backlog' && (
                      <button
                        onClick={() => setShowNewExecTask(true)}
                        className={`text-xs font-medium ${t.sub} hover:text-slate-900 dark:hover:text-white transition-colors`}
                      >
                        + New Task
                      </button>
                    )}
                  </header>
                  <div className="grid gap-2">
                    {columnTasks.map(task => {
                      // Resolved against the live roster. The mock lookup
                      // could never match a real assignee_id UUID, so this
                      // always fell through to the empty-avatar branch.
                      const assigneeProfile = task.assigneeId
                        ? execProfiles.find(p => p.id === task.assigneeId)
                        : undefined;
                      const assignee = assigneeProfile
                        ? { name: assigneeProfile.full_name, initials: deriveInitials(assigneeProfile.full_name) }
                        : undefined;
                      const isDragging = draggedExecTaskId === task.id;
                      return (
                        <button
                          key={task.id}
                          draggable
                          onDragStart={e => {
                            e.dataTransfer.effectAllowed = 'move';
                            setDraggedExecTaskId(task.id);
                          }}
                          onDragEnd={() => {
                            setDraggedExecTaskId(null);
                            setDragOverExecCol(null);
                          }}
                          onClick={() => setSelectedExecTask(task)}
                          className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer hover:border-zinc-600 ${t.card} ${
                            isDragging ? 'opacity-50 border-dashed border-2 border-zinc-500' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <span className={`font-mono text-[11px] ${t.sub}`}>{task.id}</span>
                            <Avatar user={assignee} />
                          </div>
                          <p className={`text-[13px] font-medium leading-snug mb-2 ${t.text}`}>{task.title}</p>
                          <div className="flex items-center justify-between">
                            <StatusBadge status={task.status} dark={dark} />
                            {task.dueDate && <span className={`text-[11px] font-medium ${t.sub}`}>{fmtDate(task.dueDate)}</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          {selectedExecTask && (
            <TaskPanel
              task={selectedExecTask}
              tasks={tasks}
              currentUser={currentUser}
              dark={dark}
              showDelete={true}
              onClose={() => setSelectedExecTask(null)}
              onUpdate={handleUpdateExecTask}
              onDelete={handleDeleteExecTask}
            />
          )}
        </div>
      )}

      {/* Executive Ops New Task Modal */}
      {showNewExecTask && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-2xl border p-6 ${dark ? 'bg-bgPanel border-zinc-800' : 'bg-bgOffWhite border-zinc-400'}`}>
            <div className="mb-5">
              <h2 className={`text-xl font-bold ${t.text}`}>New Executive Task</h2>
              <p className={`text-xs ${t.sub}`}>Duke and Dylan only</p>
            </div>
            <form onSubmit={handleNewExecTask} className="space-y-4">
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Task Title</label>
                <input
                  autoFocus
                  value={draftExecTitle}
                  onChange={e => setDraftExecTitle(e.target.value)}
                  placeholder="What needs to be done?"
                  className={`w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                />
                {/* Live pre-submit duplicate check — see the same check inside
                    handleNewExecTask above. */}
                {(() => {
                  const liveDupe = findDuplicateTaskTitle(tasks, execProjectId, draftExecTitle);
                  return liveDupe ? (
                    <p className="mt-1.5 text-xs font-medium text-rose-400">
                      A task titled &quot;{draftExecTitle.trim()}&quot; already exists in this project ({liveDupe.id}).
                    </p>
                  ) : null;
                })()}
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Due Date <span className="text-[10px] font-medium text-zinc-500">(Required)</span></label>
                <input
                  type="date"
                  value={draftExecDueDate}
                  onChange={e => setDraftExecDueDate(e.target.value)}
                  className={`dp-date w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                />
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Project <span className="text-[10px] font-medium text-zinc-500">(Required)</span></label>
                <select
                  value={execProjectId}
                  onChange={e => setExecProjectId(e.target.value)}
                  className={`dp-select w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                >
                  {/* Mandatory, not optional: tasks.project_id is NOT NULL, so
                      a blank selection is refused by the database. The empty
                      option only ever appears when no project exists at all —
                      it explains the state rather than offering a choice. */}
                  {execProjects.length === 0 && <option value="">No projects authorised</option>}
                  {execProjects.map(p => (
                    <option key={p.id} value={p.id}>{p.display_key} — {p.title}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Assign To</label>
                <select
                  value={draftExecAssignee}
                  onChange={e => setDraftExecAssignee(e.target.value)}
                  className={`dp-select w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                >
                  {/* Live profiles, not the mock USERS roster — those ids
                      ('u-dylan') are not UUIDs and would be rejected by the
                      assignee_id foreign key. */}
                  {execProfiles.length === 0 && <option value="">No operators available</option>}
                  {execProfiles.map(p => (
                    <option key={p.id} value={p.id}>{p.full_name}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-between gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowNewExecTask(false);
                    setDraftExecTitle('');
                    setDraftExecDueDate('');
                    setDraftExecAssignee(execProfiles[0]?.id ?? '');
                    setExecTaskError(null);
                  }}
                  className={`rounded-2xl border px-5 py-3 text-sm transition-colors ${dark ? 'border-zinc-600 text-zinc-300 hover:bg-zinc-800/80' : 'border-zinc-400 text-zinc-700 hover:bg-zinc-300'}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingExecTask || !!findDuplicateTaskTitle(tasks, execProjectId, draftExecTitle)}
                  className={`rounded-2xl px-5 py-3 text-sm font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${dark ? 'bg-zinc-900 text-white hover:bg-zinc-800' : 'bg-zinc-100 text-black hover:bg-zinc-200'}`}
                >
                  {isCreatingExecTask ? 'Creating…' : 'Create Task'}
                </button>
              </div>
              {execTaskError && (
                <p className="text-xs font-medium text-rose-400">{execTaskError}</p>
              )}
            </form>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
