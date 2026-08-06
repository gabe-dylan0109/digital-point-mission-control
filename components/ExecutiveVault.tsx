'use client';

import { useState, useMemo, useEffect } from 'react';
import dynamic from 'next/dynamic';
import type { Task, TaskStatus } from '../lib/types';
import {
  PROJECTS, USERS, fmtDate, ghs, isExecutive,
  DEPARTMENT_LABELS, type AuditLogEntry, type ComplianceRecord, type ComplianceStatus,
} from '../lib/data';
import TaskPanel from './TaskPanel';
import type { User } from '../lib/types';
import { mintTaskId } from '../utils/taskUtils';
import { provisionOperator } from '../app/actions/admin.actions';
import { fetchFinancialOverview, TRANSACTION_TYPE } from '../app/actions/finance.actions';

// ExecutiveVault itself is a plain static import in app/page.tsx (unlike
// MissionBoard's TopologyGraph, which is already lazy-loaded there) — a
// regular `import ActivityMatrix` would pull the entire three.js/
// @react-three/fiber stack into every user's initial bundle, including
// Tier 2/3 staff who can never see the Vault. ssr:false is also required:
// three.js touches window/WebGL, which crashes during Next's server render.
const ActivityMatrix = dynamic(() => import('./ActivityMatrix'), { ssr: false });
import {
  Lock, Landmark, Scale, Users, KeyRound, Briefcase, X, Plus, CircleDashed, Timer, Eye, CheckCircle2, Search, ChevronDown,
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
const PROVISION_DEPARTMENTS = Object.values(DEPARTMENT_LABELS).filter(label => label !== DEPARTMENT_LABELS.unassigned);

type VaultTab = 'treasury' | 'compliance' | 'clients' | 'access' | 'ops';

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
  onAddTask: (t: Task) => void;
  onUpdateTask: (t: Task) => void;
  onDeleteTask: (id: string) => void;
}

export default function ExecutiveVault({ currentUser, dark, auditLog = [], tasks, onAddTask, onUpdateTask, onDeleteTask }: ExecutiveVaultProps) {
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

  const [project, setProject] = useState(PROJECTS[1].id);
  const [revenue, setRevenue] = useState(100000);

  type ClientStage = 'NEGOTIATION' | 'PENDING' | 'CLOSED';
  type VaultAccessStatus = 'GRANTED' | 'DENIED';

  interface ClientDealRecord {
    id: string;
    client: string;
    deal: string;
    lastContacted: string;
    nextAction: string;
    stage: ClientStage;
    ownerId: string;
  }

  interface AccessRecord {
    id: string;
    member: string;
    role: string;
    initials: string;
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
  const [complianceRecords, setComplianceRecords] = useState<ComplianceRecord[]>([]);
  const [clientDeals, setClientDeals] = useState<ClientDealRecord[]>([]);
  const [accessRecords, setAccessRecords] = useState<AccessRecord[]>([]);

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
  }, []);

  // DP-DIR-009 — Provision New Operator form state. Local useState + a plain
  // onSubmit handler, matching every other form in this app (FinancialLedger,
  // MissionBoard, TaskPanel) rather than useFormStatus/form actions.
  const [provisionEmail, setProvisionEmail] = useState('');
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
      const result = await provisionOperator(provisionEmail.trim(), provisionDepartment, provisionTier);
      if ('error' in result) {
        setProvisionError(result.error);
      } else {
        setProvisionSuccess(true);
        setProvisionEmail('');
        setProvisionDepartment(PROVISION_DEPARTMENTS[0]);
        setProvisionTier(3);
      }
    } catch (err) {
      setProvisionError(err instanceof Error ? err.message : 'Failed to provision operator.');
    }
    setIsProvisioning(false);
  };

  // Executive Ops state — Tier 1 users derived dynamically via isExecutive(),
  // the same canonical tier check used everywhere else, instead of a
  // hardcoded id list that would silently drift the moment a new Tier 1
  // user is added. Memoized with an empty dep array (USERS is a static
  // top-level import, never changes at runtime) so this keeps a stable
  // reference across renders — required for it to be safely listed as a
  // dependency of filteredExecTasks below without defeating its memoization.
  const executiveUsers = useMemo(() => USERS.filter(isExecutive).map(u => u.id), []);
  const [execProject, setExecProject] = useState(PROJECTS[0].id);
  const [execSearch, setExecSearch] = useState('');
  const [selectedExecTask, setSelectedExecTask] = useState<Task | null>(null);
  const [showNewExecTask, setShowNewExecTask] = useState(false);
  const [draftExecTitle, setDraftExecTitle] = useState('');
  const [draftExecDueDate, setDraftExecDueDate] = useState('');
  const [draftExecAssignee, setDraftExecAssignee] = useState('u-dylan');
  const [draggedExecTaskId, setDraggedExecTaskId] = useState<string | null>(null);
  const [dragOverExecCol, setDragOverExecCol] = useState<TaskStatus | null>(null);

  // Kanban board derives strictly from the global `tasks` prop — no local
  // shadow copy. Executive Ops tasks scoped to the currently viewed project,
  // same rule the old execTasks state applied.
  const visibleExecTasks = useMemo(
    () => tasks.filter(t => t.department === 'Executive Ops' && t.projectId === execProject),
    [tasks, execProject]
  );

  const handleDropOnExecColumn = (newStatus: TaskStatus) => {
    if (draggedExecTaskId) {
      const dragged = tasks.find(t => t.id === draggedExecTaskId);
      if (dragged) onUpdateTask({ ...dragged, status: newStatus });
    }
    setDraggedExecTaskId(null);
    setDragOverExecCol(null);
  };

  const handleNewExecTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftExecTitle.trim() || !draftExecDueDate.trim()) return;
    const newTask: Task = {
      id: mintTaskId(tasks, 'Executive Ops'),
      title: draftExecTitle,
      status: 'backlog',
      department: 'Executive Ops',
      assigneeId: draftExecAssignee,
      parentTaskId: null,
      dueDate: draftExecDueDate,
      // Must match the project currently being viewed (execProject), not a
      // hardcoded project — the Kanban board below filters strictly by
      // `t.projectId === execProject`, so a task minted under any other
      // project id would save correctly but render in zero visible columns.
      projectId: execProject,
    };
    onAddTask(newTask);
    setDraftExecTitle('');
    setDraftExecDueDate('');
    setDraftExecAssignee('u-dylan');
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
    let list = visibleExecTasks.filter(t => t.assigneeId !== null && executiveUsers.includes(t.assigneeId));
    if (execSearch.trim()) {
      const q = execSearch.toLowerCase();
      list = list.filter(tk => tk.title.toLowerCase().includes(q) || tk.id.toLowerCase().includes(q));
    }
    return list;
  }, [visibleExecTasks, execSearch, executiveUsers]);

  const reviewExecCount = useMemo(() => filteredExecTasks.filter(tk => tk.status === 'review').length, [filteredExecTasks]);


  const addComplianceRecord = () => {
    setComplianceRecords(prev => [
      ...prev,
      { id: `c-${Date.now()}`, obligation: '', authority: '', due: '', amount: '', status: 'UPCOMING' },
    ]);
  };

  const updateComplianceRecord = (id: string, field: keyof ComplianceRecord, value: string) => {
    setComplianceRecords(prev => prev.map(record => record.id === id ? { ...record, [field]: value } : record));
  };

  const removeComplianceRecord = (id: string) => {
    setComplianceRecords(prev => prev.filter(record => record.id !== id));
  };

  const addClientDeal = () => {
    setClientDeals(prev => [
      ...prev,
      { id: `d-${Date.now()}`, client: '', deal: '', lastContacted: '', nextAction: '', stage: 'NEGOTIATION', ownerId: currentUser.id },
    ]);
  };

  const updateClientDeal = (id: string, field: keyof ClientDealRecord, value: string) => {
    setClientDeals(prev => prev.map(record => record.id === id ? { ...record, [field]: value } : record));
  };

  const removeClientDeal = (id: string) => {
    setClientDeals(prev => prev.filter(record => record.id !== id));
  };

  const updateAccessRecord = (id: string, field: keyof AccessRecord, value: string) => {
    setAccessRecords(prev => prev.map(record => record.id === id ? { ...record, [field]: value } : record));
  };

  const t = {
    bg: dark ? 'bg-bgApp text-zinc-300' : 'bg-bgOffWhite text-zinc-600',
    card: dark ? 'bg-bgPanel border-zinc-800' : 'bg-bgOffWhite border-zinc-400',
    text: dark ? 'text-white' : 'text-zinc-900',
    sub: dark ? 'text-zinc-500' : 'text-zinc-400',
    input: dark ? 'bg-bgInput border-zinc-800 text-white' : 'bg-zinc-300 border-zinc-400 text-zinc-900',
    row: dark ? 'border-zinc-800' : 'border-zinc-400',
    tab: dark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-700',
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
        <ActivityMatrix auditLog={auditLog} dark={dark} isPaused={isTabTransitioning} />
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
          <h1 className={`text-2xl font-bold ${t.text}`}>Executive Vault</h1>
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
            <p className={`text-5xl font-mono font-bold tracking-tighter ${t.text}`}>{ghs(warChest)}</p>
            {warChestError
              ? <p className="mt-1 text-xs font-medium text-rose-400">{warChestError}</p>
              : warChest === 0 && <p className={`mt-1 text-xs ${t.sub}`}>No settled transactions recorded.</p>}
          </div>

          <div className={`rounded-xl border p-6 grid grid-cols-1 md:grid-cols-2 gap-6 ${t.card}`}>
            <div>
              <label className={`block text-xs font-medium mb-1.5 ${t.sub}`}>Select Active Project</label>
              <select
                value={project}
                onChange={e => setProject(e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-pointer ${t.input}`}
              >
                {PROJECTS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>
            <div>
              <label className={`block text-xs font-medium mb-1.5 ${t.sub}`}>Project Revenue (GH₵)</label>
              <input
                type="number"
                value={revenue}
                onChange={e => setRevenue(Number(e.target.value) || 0)}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${t.input}`}
              />
            </div>
          </div>

          <div className={`rounded-xl border overflow-hidden ${t.card}`}>
            <div className={`grid grid-cols-4 gap-4 px-6 py-3 text-[10px] font-bold tracking-widest uppercase ${t.sub} border-b ${t.row}`}>
              <span>Role</span><span>Share</span><span>Amount</span><span>Status</span>
            </div>
            {/* Corporate War Chest Constant */}
            <div className={`grid grid-cols-4 gap-4 px-6 py-4 items-center border-b ${t.row}`}>
              <span className={`text-sm font-semibold ${t.text}`}>Corporate War Chest</span>
              <span className={`text-sm font-mono ${t.sub}`}>20%</span>
              <span className={`text-sm font-mono ${t.text}`}>{ghs(Math.round(revenue * 0.20))}</span>
              <span className={`inline-flex w-fit px-3 py-1 rounded border text-[10px] font-bold tracking-wider ${t.badge}`}>LOCKED</span>
            </div>
            {/* Roster Users (Mapped Profit Shares) */}
            {USERS.map((u) => (
              <div key={u.id} className={`grid grid-cols-4 gap-4 px-6 py-4 items-center border-b last:border-0 ${t.row}`}>
                <span className={`text-sm font-semibold ${t.text}`}>{u.name} — {u.role}</span>
                <span className={`text-sm font-mono ${t.sub}`}>{u.profitShare || 0}%</span>
                <span className={`text-sm font-mono ${t.text}`}>{ghs(Math.round(revenue * (u.profitShare || 0) / 100))}</span>
                <span className={`inline-flex w-fit px-3 py-1 rounded border text-[10px] font-bold tracking-wider ${t.badge}`}>LOCKED</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'clients' && (
        <div className={`rounded-xl border overflow-hidden ${t.card}`}>
          <div className={`grid grid-cols-[1.1fr_1fr_1fr_1fr_0.8fr_0.9fr] gap-4 px-6 py-3 text-[10px] font-bold tracking-widest uppercase ${t.sub} border-b ${t.row}`}>
            <span>Client</span><span>Deal</span><span>Last Contacted</span><span>Next Action</span><span>Stage</span><span>Owner</span>
          </div>
          {clientDeals.length === 0 && (
            <div className={`px-6 py-10 text-center text-sm ${t.sub}`}>
              No active client deals. Session-local until a backing table exists.
            </div>
          )}
          {clientDeals.map(record => {
            const owner = USERS.find(u => u.id === record.ownerId);
            return (
            <div key={record.id} className={`grid grid-cols-[1.1fr_1fr_1fr_1fr_0.8fr_0.9fr] gap-4 px-6 py-4 items-center border-b last:border-0 ${t.row}`}>
              <input
                value={record.client}
                onChange={e => updateClientDeal(record.id, 'client', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Client"
              />
              <input
                value={record.deal}
                onChange={e => updateClientDeal(record.id, 'deal', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Deal"
              />
              <input
                value={record.lastContacted}
                onChange={e => updateClientDeal(record.id, 'lastContacted', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Last contacted"
              />
              <input
                value={record.nextAction}
                onChange={e => updateClientDeal(record.id, 'nextAction', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Next action"
              />
              <div className="flex items-center gap-2">
                <select
                  value={record.stage}
                  onChange={e => updateClientDeal(record.id, 'stage', e.target.value)}
                  className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                >
                  {STAGE_OPTIONS.map(option => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeClientDeal(record.id)}
                  className={`text-zinc-400 hover:text-red-400 transition-colors`}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <Avatar user={owner} />
                <select
                  value={record.ownerId}
                  onChange={e => updateClientDeal(record.id, 'ownerId', e.target.value)}
                  className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                >
                  {USERS.map(user => (
                    <option key={user.id} value={user.id}>{user.name}</option>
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
              className={`flex items-center gap-2 text-sm font-medium ${t.sub} hover:text-white transition-colors`}
            >
              <Plus size={14} /> Add deal
            </button>
          </div>
        </div>
      )}

      {tab === 'compliance' && (
        <div className={`rounded-xl border overflow-hidden ${t.card}`}>
          <div className={`grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-4 px-6 py-3 text-[10px] font-bold tracking-widest uppercase ${t.sub} border-b ${t.row}`}>
            <span>Obligation</span>
            <span>Authority</span>
            <span>Due</span>
            <span>Amount</span>
            <span>Status</span>
          </div>
          {complianceRecords.length === 0 && (
            <div className={`px-6 py-10 text-center text-sm ${t.sub}`}>
              No compliance records pending. Session-local until a backing table exists.
            </div>
          )}
          {complianceRecords.map(record => (
            <div key={record.id} className={`grid grid-cols-[2fr_1fr_1fr_1fr_1fr] gap-4 px-6 py-4 items-center border-b last:border-0 ${t.row}`}>
              <input
                value={record.obligation}
                onChange={e => updateComplianceRecord(record.id, 'obligation', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Obligation name"
              />
              <input
                value={record.authority}
                onChange={e => updateComplianceRecord(record.id, 'authority', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Authority"
              />
              <input
                value={record.due}
                onChange={e => updateComplianceRecord(record.id, 'due', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Due date"
              />
              <input
                value={record.amount}
                onChange={e => updateComplianceRecord(record.id, 'amount', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                placeholder="Amount"
              />
              <div className="flex items-center gap-2">
                <select
                  value={record.status}
                  onChange={e => updateComplianceRecord(record.id, 'status', e.target.value)}
                  className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
                >
                  {STATUS_OPTIONS.map(option => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeComplianceRecord(record.id)}
                  className={`text-zinc-400 hover:text-red-400 transition-colors`}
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
              className={`flex items-center gap-2 text-sm font-medium ${t.sub} hover:text-white transition-colors`}
            >
              <Plus size={14} /> Add obligation
            </button>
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
              No operator access logs. Provision an operator below to populate this roster.
            </div>
          )}
          {accessRecords.map(record => {
            const user = USERS.find(u => u.id === record.id);
            const userColor = user?.color || 'bg-zinc-500';
            return (
            <div key={record.id} className={`grid grid-cols-[1fr_1fr_1.5fr_1fr] gap-4 px-6 py-4 items-center border-b last:border-0 ${t.row}`}>
              <div className="flex items-center gap-3">
                <div className={`w-8 h-8 rounded-full ${userColor} flex items-center justify-center font-bold text-white text-xs`}>
                  {record.initials}
                </div>
                <span className={`text-sm font-semibold ${t.text}`}>{record.member}</span>
              </div>
              <span className={`text-sm ${t.sub}`}>{record.role}</span>
              <select
                value={record.clearance}
                onChange={e => updateAccessRecord(record.id, 'clearance', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm outline-none ${t.input}`}
              >
                {CLEARANCE_OPTIONS.map(option => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
              <select
                value={record.vaultAccess}
                onChange={e => updateAccessRecord(record.id, 'vaultAccess', e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2 text-sm font-bold outline-none ${t.input}`}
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
          <form onSubmit={handleProvisionSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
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
                onChange={e => setProvisionDepartment(e.target.value)}
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${t.input}`}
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
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${t.input}`}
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
                className="shrink-0 flex items-center gap-2 rounded-xl bg-indigo-600 text-white px-5 py-2.5 text-sm font-semibold shadow-sm hover:bg-indigo-500 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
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
        <div className={`flex-1 overflow-auto flex flex-col p-0 -mx-8 -my-8 px-8 py-8 ${t.bg}`}>
          {/* Header */}
          <div className="flex items-center justify-between mb-6 gap-4">
            <div className="relative">
              <select
                value={execProject}
                onChange={e => setExecProject(e.target.value)}
                className={`appearance-none rounded-full border pl-4 pr-10 py-2 text-sm font-medium outline-none cursor-pointer ${t.input}`}
              >
                {PROJECTS.map(p => (
                  <option key={p.id} value={p.id}>{p.tag} {p.label}</option>
                ))}
              </select>
              <ChevronDown size={14} className={`absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none ${t.sub}`} />
            </div>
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
              <p className={`text-2xl font-bold ${t.text}`}>{reviewExecCount} Tasks Pending</p>
            </div>
          </div>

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
                        className={`text-xs font-medium ${t.sub} hover:text-white transition-colors`}
                      >
                        + New Task
                      </button>
                    )}
                  </header>
                  <div className="grid gap-2">
                    {columnTasks.map(task => {
                      const assignee = USERS.find(u => u.id === task.assigneeId);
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
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Due Date <span className="text-[10px] font-medium text-zinc-500">(Required)</span></label>
                <input
                  type="date"
                  value={draftExecDueDate}
                  onChange={e => setDraftExecDueDate(e.target.value)}
                  className={`w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                />
              </div>
              <div>
                <label className={`block text-xs font-bold mb-2 ${t.sub}`}>Assign To</label>
                <select
                  value={draftExecAssignee}
                  onChange={e => setDraftExecAssignee(e.target.value)}
                  className={`w-full rounded-2xl border px-4 py-3 text-sm outline-none ${t.input}`}
                >
                  {USERS.filter(u => executiveUsers.includes(u.id)).map(u => (
                    <option key={u.id} value={u.id}>{u.name} — {u.role}</option>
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
                    setDraftExecAssignee('u-dylan');
                  }}
                  className={`rounded-2xl border px-5 py-3 text-sm transition-colors ${dark ? 'border-zinc-600 text-zinc-300 hover:bg-zinc-800/80' : 'border-zinc-400 text-zinc-700 hover:bg-zinc-300'}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`rounded-2xl px-5 py-3 text-sm font-semibold transition-colors ${dark ? 'bg-zinc-900 text-white hover:bg-zinc-800' : 'bg-zinc-100 text-black hover:bg-zinc-200'}`}
                >
                  Create Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
