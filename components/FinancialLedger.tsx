'use client';

import { useState, useEffect, useCallback, useMemo, type FormEvent } from 'react';
import type { User } from '../lib/types';
import { tierAsString, ghs } from '../lib/data';
import {
  fetchFinancialOverview,
  createFinancialEntry,
  updateFinancialStatus,
  updateFinancialDescription,
  type FinancialOverview,
  type FinancialRow,
} from '../app/actions/finance.actions';
// Value import — must NOT come from the 'use server' module, where it would
// resolve to a Server Action proxy rather than the object. See
// lib/finance.constants.ts.
import { TRANSACTION_TYPE, isEntryOverdue } from '../lib/finance.constants';
import { exportFinancialsToCsv } from '../lib/export';
import { fetchProjects, type ProjectRow } from '../app/actions/project.actions';
import { Plus, X, BarChart3, PieChart, Loader2, AlertTriangle, Download, Search, Pencil, Check } from 'lucide-react';

interface FinancialLedgerProps {
  dark: boolean;
  currentUser: User;
}

/**
 * DP-FIND-09 — storable statuses only. 'Overdue' is derived at render time
 * from isEntryOverdue(), never selected and never persisted.
 */
type LedgerStatus = 'Paid' | 'Pending';
/** What a badge can DISPLAY — includes the derived state. */
type DisplayStatus = LedgerStatus | 'Overdue';

const STATUS_STYLES: Record<DisplayStatus, string> = {
  Paid: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  Pending: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  Overdue: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
};

// DP-FIND-58 — `department` carries a canonical Department SLUG. '' means
// global, which the server stores as NULL and RLS shows to Tier 1 only.
const EMPTY_INVOICE_FORM = { description: '', client: '', amount: '', status: 'Pending' as LedgerStatus, dueDate: '', paymentDueDate: '', department: '' };
const EMPTY_EXPENSE_FORM = { item: '', vendor: '', amount: '', status: 'Pending' as LedgerStatus, expenseDate: '', paymentDueDate: '', department: '' };

/** Slug + label pairs. Slugs match the CHECK constraint; labels are shown. */
const LEDGER_DEPARTMENTS: { slug: string; label: string }[] = [
  { slug: 'software', label: 'Software' },
  { slug: 'design', label: 'Design' },
  { slug: 'data', label: 'Data' },
  { slug: 'comms', label: 'Comms & PR' },
  { slug: 'executive-ops', label: 'Executive Ops' },
];

function StatusPill({ status }: { status: DisplayStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${STATUS_STYLES[status]}`}>
      {status}
    </span>
  );
}

/**
 * UAT-020 — the sole correction affordance on a ledger row. Edits `category`
 * (invoice Description / expense Item) and nothing else. Amount, dates,
 * counterparty and status stay read-only on this cell.
 */
function CorrectableDescription({
  row,
  subtitle,
  authorized,
  text,
  sub,
  input,
  onSaved,
}: {
  row: FinancialRow;
  subtitle: string;
  authorized: boolean;
  text: string;
  sub: string;
  input: string;
  onSaved: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(row.category ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = () => {
    setDraft(row.category ?? '');
    setError(null);
    setEditing(true);
  };

  const cancel = () => {
    setEditing(false);
    setError(null);
    setDraft(row.category ?? '');
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const next = draft.trim();
    if (!next) {
      setError('Description is required.');
      return;
    }
    if (next === (row.category ?? '').trim()) {
      setEditing(false);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await updateFinancialDescription(row.id, next);
      if ('error' in result) {
        setError(result.error);
      } else {
        setEditing(false);
        await onSaved();
      }
    } catch (err: unknown) {
      console.error('[FinancialLedger] updateFinancialDescription threw:', err instanceof Error ? err.message : String(err));
      setError('The description could not be updated.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-w-0">
      {editing ? (
        <form onSubmit={save} className="space-y-1">
          <div className="flex items-center gap-1">
            <input
              value={draft}
              onChange={e => { setError(null); setDraft(e.target.value); }}
              onKeyDown={e => { if (e.key === 'Escape') cancel(); }}
              disabled={busy}
              autoFocus
              aria-label="Correct description"
              className={`min-w-0 flex-1 rounded-lg border px-2 py-1 text-sm outline-none focus:border-cyan-400/60 ${input}`}
            />
            <button
              type="submit"
              disabled={busy}
              aria-label="Save description"
              title="Save"
              className="shrink-0 rounded-md p-1 text-emerald-400 transition-opacity hover:opacity-80 disabled:opacity-40"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            </button>
            <button
              type="button"
              onClick={cancel}
              disabled={busy}
              aria-label="Cancel description correction"
              title="Cancel"
              className={`shrink-0 rounded-md p-1 transition-colors disabled:opacity-40 ${sub} hover:text-rose-400`}
            >
              <X size={13} />
            </button>
          </div>
          {error && <p className="text-[11px] font-medium text-rose-400">{error}</p>}
        </form>
      ) : (
        <div className="flex items-center gap-1.5 min-w-0">
          <p className={`text-sm font-semibold truncate ${text}`}>{row.category || 'Uncategorised'}</p>
          {authorized && (
            <button
              type="button"
              onClick={start}
              aria-label="Correct description"
              title="Correct description"
              className={`shrink-0 rounded-md p-0.5 transition-colors ${sub} hover:text-cyan-400`}
            >
              <Pencil size={12} />
            </button>
          )}
        </div>
      )}
      <p className={`text-xs truncate ${sub}`}>{subtitle}</p>
    </div>
  );
}

// Currency formatting is NOT defined locally any more — this file used to
// carry its own Intl formatter (zero decimals) while lib/data.ts carried a
// different one (bare `₵`), so the Ledger and the Executive Vault disagreed
// on how to render the same amount. Both now use lib/data.ts's ghs().

// AUDIT FIX (unguarded parsers): both of these fed `new Date(...)` straight
// into toLocaleDateString(). An unparseable value yields an Invalid Date,
// which does NOT throw — it renders the literal text "Invalid Date" into the
// UI, a silent failure that looks like real content. monthLabel was the
// worse of the two: its result is used as a Map key for the cash-flow
// chart, so a bad date would have produced an "Invalid Date" bar sitting
// alongside the real months.
function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
}

function monthLabel(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Unknown';
  return parsed.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}

export default function FinancialLedger({ dark, currentUser }: FinancialLedgerProps) {
  const [overview, setOverview] = useState<FinancialOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [chartMode, setChartMode] = useState<'bar' | 'pie'>('bar');

  /**
   * Live projects, replacing the semi-dead public.project_budgets panel.
   * project_budgets had no relation to anything; projects.total_budget is a
   * real column on a table tasks now hang off, so these figures finally
   * describe something the rest of the app agrees with.
   */
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchProjects()
      .then(result => {
        if (cancelled) return;
        setProjects('error' in result ? [] : result);
      })
      .catch(err => console.error('[FinancialLedger] fetchProjects threw:', err))
      .finally(() => { if (!cancelled) setProjectsLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const [showAddModal, setShowAddModal] = useState(false);
  const [entryType, setEntryType] = useState<'invoice' | 'expense'>('invoice');
  const [invoiceForm, setInvoiceForm] = useState(EMPTY_INVOICE_FORM);
  const [expenseForm, setExpenseForm] = useState(EMPTY_EXPENSE_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Same tierAsString-based check every other tier gate in this codebase
  // uses (see isExecutive/lib/data.ts) — Sidebar.tsx already keeps Tier 3
  // off this view's nav entirely, but the "+ Add Entry" trigger is gated
  // here too as defense in depth, and finance.actions.ts independently
  // re-checks on the server since a client-side hide is not an
  // authorization boundary.
  // DP-FIND-91 — READ is now Tier 1 + Tier 2 (financials_select_scoped), but
  // WRITE remains Tier 1 ONLY (financials_write_tier1, re-asserted by
  // assertFinanceAuthorized in finance.actions.ts).
  //
  // This previously admitted Tier 2, which produced the worst failure mode:
  // the "+ Add Entry" button appeared, the modal opened, the operator filled
  // it in, and the insert was then refused by RLS. An affordance must not
  // promise an action the database will reject.
  const isFinanceAuthorized = tierAsString(currentUser.tier).includes('Tier 1');

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const result = await fetchFinancialOverview();
      if ('error' in result) {
        setLoadError(result.error);
      } else {
        setOverview(result);
      }
    } catch (err) {
      // DP-FIND-63 — a thrown exception here is a framework/network fault,
      // not an operator-actionable one. Its message (and stack) go to the
      // console; the UI gets an opaque line.
      console.error('[FinancialLedger] loadOverview threw:', err);
      setLoadError('Financial data could not be loaded. Please try again.');
    }
    setIsLoading(false);
  }, []);

  // finance.actions.ts's fetchFinancialOverview is called directly from
  // this Client Component rather than fetched server-side in app/page.tsx
  // and prop-drilled through DashboardShell — neither of those two files is
  // in this task's scope, and Server Actions are directly callable from
  // client code (the same pattern LoginPage.tsx and MissionBoard.tsx
  // already use for loginUser/createTask). Tradeoff versus the tasks/
  // app/page.tsx pattern: this view shows a brief loading state on first
  // mount instead of arriving pre-rendered with data, since there's no SSR
  // hand-off for it.
  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  // Memoized (not just `?? []`) so the fallback empty array is referentially
  // stable across renders — otherwise every render hands the useMemo hooks
  // below a "new" array and defeats their memoization (react-hooks/
  // exhaustive-deps flags exactly this).
  //
  // public.invoices and public.expenses no longer exist; both are now rows
  // in public.financials discriminated by transaction_type. The two derived
  // arrays below preserve the existing Accounts Receivable / Accounts
  // Payable sections exactly, with no layout change.
  const allFinancials: FinancialRow[] = useMemo(() => overview?.financials ?? [], [overview]);

  /**
   * Exports what is CURRENTLY on screen — allFinancials, i.e. the rows RLS
   * actually returned to this operator. Deliberately not a re-fetch: an
   * export that pulled a wider set than the view would hand a Tier 2 operator
   * rows the ledger just withheld from them.
   */
  const handleExport = useCallback(() => {
    exportFinancialsToCsv(allFinancials, isEntryOverdue);
  }, [allFinancials]);


  /**
   * DP-FIND-53 — single source of truth for "is this entry submittable",
   * mirroring exactly what handleSubmit re-checks before writing. Derived
   * rather than stored so it cannot drift out of sync with the fields.
   */
  const isEntryValid = useMemo(() => {
    const raw = entryType === 'invoice' ? invoiceForm.amount : expenseForm.amount;
    const amount = parseFloat(raw);
    if (!Number.isFinite(amount) || amount <= 0) return false;
    return entryType === 'invoice'
      ? Boolean(invoiceForm.description.trim() && invoiceForm.client.trim())
      : Boolean(expenseForm.item.trim() && expenseForm.vendor.trim());
  }, [entryType, invoiceForm, expenseForm]);

  const [search, setSearch] = useState('');
  /** Row currently being mutated, so only its own control shows a spinner. */
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  /**
   * Case-insensitive match across id, title/entity, category and amount.
   *
   * Amount is matched against the RAW numeric string, not the formatted
   * 'GH₵1,200.00': an operator typing "1200" would otherwise match nothing,
   * because the rendered form contains a comma they did not type. Both forms
   * are tested so either input works.
   */
  const matchesSearch = useCallback((row: FinancialRow): boolean => {
    const q = search.trim().toLowerCase();
    if (!q) return true;

    const amount = Number(row.amount);
    const haystack = [
      row.id,
      row.entity_name,
      row.category ?? '',
      String(row.amount),
      Number.isFinite(amount) ? amount.toFixed(2) : '',
      row.status,
    ];
    return haystack.some(field => field.toLowerCase().includes(q));
  }, [search]);

  // Search narrows the two TABLES only — deliberately not the KPI totals or
  // the export. A "Total Paid" figure that silently changed as someone typed
  // in a search box would be actively misleading, and the export already
  // documents that it emits what RLS returned, not what is filtered on screen.
  const invoices = useMemo(
    () => allFinancials.filter(f => f.transaction_type === TRANSACTION_TYPE.receivable && matchesSearch(f)),
    [allFinancials, matchesSearch]
  );
  const expenses = useMemo(
    () => allFinancials.filter(f => f.transaction_type === TRANSACTION_TYPE.payable && matchesSearch(f)),
    [allFinancials, matchesSearch]
  );

  /**
   * Flips an entry between Pending and Paid.
   *
   * No optimistic update: this is financial state, and briefly showing an
   * amount as Paid when the server refused is a worse failure here than a
   * moment's latency. The overview is reloaded from the server on success.
   */
  const handleToggleStatus = useCallback(async (row: FinancialRow) => {
    setStatusError(null);
    setStatusBusyId(row.id);
    const next = row.status === 'Paid' ? 'Pending' : 'Paid';
    try {
      const result = await updateFinancialStatus(row.id, next);
      if ('error' in result) setStatusError(result.error);
      else await loadOverview();
    } catch (err: unknown) {
      console.error('[FinancialLedger] updateFinancialStatus threw:', err instanceof Error ? err.message : String(err));
      setStatusError('The status could not be updated.');
    } finally {
      setStatusBusyId(null);
    }
  }, [loadOverview]);

  // "Cash flow" = money that has actually moved, not what's merely
  // invoiced/billed — Pending and Overdue invoices are receivables, not yet
  // received revenue, so only Paid rows feed these totals.
  const revenueTotal = useMemo(
    () => invoices.filter(i => i.status === 'Paid').reduce((sum, i) => sum + Number(i.amount), 0),
    [invoices]
  );
  const expenseTotal = useMemo(
    () => expenses.filter(e => e.status === 'Paid').reduce((sum, e) => sum + Number(e.amount), 0),
    [expenses]
  );
  const netCashFlow = revenueTotal - expenseTotal;

  // Bar-chart mode groups live Paid rows by month instead of the old
  // hardcoded 6-month mock array — there's no monthly-aggregate column in
  // the live schema, and this scales naturally as real entries accumulate
  // rather than assuming exactly 6 months of history exist.
  const monthlyData = useMemo(() => {
    const map = new Map<string, { revenue: number; expenses: number; order: number }>();
    invoices.filter(i => i.status === 'Paid').forEach(i => {
      const dateStr = i.due_date ?? i.created_at;
      const key = monthLabel(dateStr);
      const order = new Date(dateStr).getTime();
      const entry = map.get(key) ?? { revenue: 0, expenses: 0, order };
      entry.revenue += Number(i.amount);
      map.set(key, entry);
    });
    expenses.filter(e => e.status === 'Paid').forEach(e => {
      const dateStr = e.due_date ?? e.created_at;
      const key = monthLabel(dateStr);
      const order = new Date(dateStr).getTime();
      const entry = map.get(key) ?? { revenue: 0, expenses: 0, order };
      entry.expenses += Number(e.amount);
      map.set(key, entry);
    });
    return Array.from(map.entries())
      .map(([month, v]) => ({ month, ...v }))
      .sort((a, b) => a.order - b.order);
  }, [invoices, expenses]);

  const maxCashFlow = Math.max(1, ...monthlyData.flatMap(m => [m.revenue, m.expenses]));

  const pieTotal = revenueTotal + expenseTotal;
  const revenuePct = pieTotal > 0 ? (revenueTotal / pieTotal) * 100 : 0;

  const card = dark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200 shadow-sm';
  const cardBg = dark ? 'bg-zinc-900' : 'bg-white';
  const text = dark ? 'text-white' : 'text-zinc-900';
  const sub = dark ? 'text-zinc-400' : 'text-zinc-500';
  const rowBorder = dark ? 'border-zinc-800' : 'border-zinc-100';
  const headText = dark ? 'text-zinc-500' : 'text-zinc-600';
  const modal = dark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200';
  const input = dark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900';
  const label = dark ? 'text-zinc-500' : 'text-zinc-600';

  const resetForms = () => {
    setInvoiceForm(EMPTY_INVOICE_FORM);
    setExpenseForm(EMPTY_EXPENSE_FORM);
    setEntryType('invoice');
    setSubmitError(null);
  };

  /**
   * DP-FIND-55 (state destruction) — carry shared fields across the
   * Invoice/Expense toggle.
   *
   * invoiceForm and expenseForm are separate state objects, so flipping the
   * toggle swapped in the OTHER form's values and silently abandoned whatever
   * had been typed. Amount, status and date are conceptually the same field
   * on both sides — only the two identity fields genuinely differ
   * (description/client vs item/vendor) and those are correctly left alone.
   *
   * The date field is named differently per side (dueDate vs expenseDate) but
   * means the same thing to the user, so it is mapped across rather than
   * dropped on a name mismatch.
   */
  const switchEntryType = (next: 'invoice' | 'expense') => {
    if (next === entryType) return;
    // DP-FIND-55 (stale errors) — a pinned error from the previous attempt
    // must not survive a context switch; it would read as a complaint about
    // the form now on screen.
    setSubmitError(null);

    if (next === 'expense') {
      setExpenseForm(prev => ({
        ...prev,
        amount: invoiceForm.amount,
        status: invoiceForm.status,
        expenseDate: invoiceForm.dueDate,
        paymentDueDate: invoiceForm.paymentDueDate,
        department: invoiceForm.department,
      }));
    } else {
      setInvoiceForm(prev => ({
        ...prev,
        amount: expenseForm.amount,
        status: expenseForm.status,
        dueDate: expenseForm.expenseDate,
        paymentDueDate: expenseForm.paymentDueDate,
        department: expenseForm.department,
      }));
    }
    setEntryType(next);
  };

  /**
   * DP-FIND-55 (stale errors) — every field edit clears the pinned server
   * error. Without this, a rejection stayed on screen while the user
   * corrected the very field it referred to, so the message contradicted the
   * form's current contents until the next submit.
   */
  const patchInvoice = (patch: Partial<typeof EMPTY_INVOICE_FORM>) => {
    setSubmitError(null);
    setInvoiceForm(prev => ({ ...prev, ...patch }));
  };

  const patchExpense = (patch: Partial<typeof EMPTY_EXPENSE_FORM>) => {
    setSubmitError(null);
    setExpenseForm(prev => ({ ...prev, ...patch }));
  };

  const closeModal = () => {
    setShowAddModal(false);
    resetForms();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const amountValue =
      entryType === 'invoice' ? parseFloat(invoiceForm.amount) : parseFloat(expenseForm.amount);
    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      setSubmitError('Enter a valid amount greater than 0.');
      return;
    }
    if (entryType === 'invoice' && (!invoiceForm.description.trim() || !invoiceForm.client.trim())) {
      setSubmitError('Description and client are required.');
      return;
    }
    if (entryType === 'expense' && (!expenseForm.item.trim() || !expenseForm.vendor.trim())) {
      setSubmitError('Item and vendor are required.');
      return;
    }

    setSubmitting(true);
    try {
      // Both branches now write to the single public.financials table,
      // discriminated by transaction_type. The invoice/expense toggle in
      // the modal is preserved exactly — it selects the type rather than
      // choosing between two tables.
      const result =
        entryType === 'invoice'
          ? await createFinancialEntry({
              transactionType: TRANSACTION_TYPE.receivable,
              category: invoiceForm.description.trim(),
              entityName: invoiceForm.client.trim(),
              amount: amountValue,
              status: invoiceForm.status,
              dueDate: invoiceForm.dueDate || undefined,
              paymentDueDate: invoiceForm.paymentDueDate || undefined,
              department: invoiceForm.department || null,
            })
          : await createFinancialEntry({
              transactionType: TRANSACTION_TYPE.payable,
              category: expenseForm.item.trim(),
              entityName: expenseForm.vendor.trim(),
              amount: amountValue,
              status: expenseForm.status,
              dueDate: expenseForm.expenseDate || undefined,
              paymentDueDate: expenseForm.paymentDueDate || undefined,
              department: expenseForm.department || null,
            });

      if ('error' in result) {
        setSubmitError(result.error);
        setSubmitting(false);
        return;
      }

      closeModal();
      // createFinancialEntry calls revalidatePath('/'), but this
      // component's data arrives via a direct client-side Server Action
      // call rather than a server-rendered prop, so route revalidation
      // alone won't refresh it — an explicit refetch is what actually
      // brings the new row onto screen.
      await loadOverview();
    } catch (err) {
      // DP-FIND-63 — same reasoning. The modal stays open with a generic
      // message; the real cause is in the server/browser console.
      console.error('[FinancialLedger] handleSubmit threw:', err);
      setSubmitError('An unexpected error occurred. Your entry was not saved.');
    }
    setSubmitting(false);
  };

  return (
    <div className={`flex-1 overflow-y-auto p-8 ${dark ? 'bg-zinc-950 text-zinc-300' : 'bg-zinc-50 text-zinc-600'}`}>
      {/*
        Deliberate departure from the app's industrial-concrete/brutalist
        language, per this module's own design-language exception: vibrant
        gradients, soft shadows, rounded cards, and saturated status colors
        instead of sharp borders and muted monochrome.
      */}
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className={`text-3xl font-bold tracking-tight ${text}`}>Financial Ledger</h1>
          <p className={`text-sm mt-1 ${sub}`}>Cash flow, receivables, payables, and project burn rate — Tier 1 &amp; Tier 2 visibility.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
        {/* Export is available to EVERY operator who can see the ledger, not
            just Tier 1: it exports exactly the rows already on their screen,
            so it discloses nothing they are not already reading. Gating it
            behind isFinanceAuthorized would withhold a plain copy of data
            the viewer already has. */}
        <button
          type="button"
          onClick={handleExport}
          disabled={allFinancials.length === 0}
          title={allFinancials.length === 0 ? 'No entries to export' : 'Download the visible ledger as CSV'}
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
            dark ? 'border-zinc-700 text-zinc-200 hover:border-zinc-500 hover:text-slate-900 dark:hover:text-white' : 'border-zinc-300 text-zinc-700 hover:border-zinc-500 hover:text-black'
          }`}
        >
          <Download size={16} />
          Export CSV
        </button>
        {isFinanceAuthorized && (
          <button
            onClick={() => setShowAddModal(true)}
            className="shrink-0 flex items-center gap-2 rounded-xl bg-gradient-to-br from-blue-600 to-blue-500 text-white px-4 py-2.5 text-sm font-semibold shadow-lg shadow-blue-500/20 hover:from-blue-500 hover:to-cyan-400 transition-colors"
          >
            <Plus size={16} />
            Add Entry
          </button>
        )}
        </div>
      </div>

      {loadError && (
        <div className={`rounded-2xl border p-4 mb-6 flex items-center justify-between gap-4 ${dark ? 'bg-rose-950/30 border-rose-900/50' : 'bg-rose-50 border-rose-200'}`}>
          <p className="text-sm font-medium text-rose-400">{loadError}</p>
          <button
            onClick={loadOverview}
            className="shrink-0 text-xs font-bold uppercase tracking-wide text-rose-400 hover:text-rose-300 transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading ? (
        <div className={`rounded-2xl border p-16 flex flex-col items-center justify-center gap-3 ${card}`}>
          <Loader2 size={28} className={`animate-spin ${sub}`} />
          <p className={`text-sm ${sub}`}>Loading financial data…</p>
        </div>
      ) : !overview ? (
        /* DP-FIND-50 — the ledger below is NOT rendered when the fetch
           produced nothing. Previously the error banner appeared but the full
           ledger still rendered underneath it, deriving every figure from
           `overview?.x ?? []` — so a failed load painted GH₵0.00 revenue,
           GH₵0.00 expenses and empty tables that are indistinguishable from a
           genuinely empty but healthy ledger. Absent data is now stated as
           absent; zero is reserved for a real zero. */
        <div className={`rounded-2xl border border-dashed p-16 flex flex-col items-center justify-center gap-3 text-center ${card}`}>
          <AlertTriangle size={28} className="text-rose-400" />
          <p className={`text-sm font-semibold ${text}`}>Financial data unavailable</p>
          <p className={`text-xs max-w-sm ${sub}`}>
            No figures are shown because none could be retrieved. This is not a zero balance —
            the ledger could not be read.
          </p>
          <button
            onClick={loadOverview}
            className="mt-2 rounded-full border border-rose-500/40 px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-rose-400 hover:bg-rose-500/10 transition-colors"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* ── Cash Flow Overview ─────────────────────────────────────── */}
          <div className={`rounded-2xl border p-6 mb-6 ${card}`}>
            <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
              <h2 className={`text-lg font-bold ${text}`}>Cash Flow Overview</h2>
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-4 text-xs font-semibold">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> <span className={sub}>Revenue</span></span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> <span className={sub}>Expenses</span></span>
                </div>
                <div className={`flex items-center rounded-lg border p-0.5 ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                  <button
                    onClick={() => setChartMode('bar')}
                    aria-label="Bar chart view"
                    className={`p-1.5 rounded-md transition-colors ${chartMode === 'bar' ? (dark ? 'bg-zinc-800 text-white' : 'bg-zinc-200 text-zinc-900') : sub}`}
                  >
                    <BarChart3 size={15} />
                  </button>
                  <button
                    onClick={() => setChartMode('pie')}
                    aria-label="Pie / distribution view"
                    className={`p-1.5 rounded-md transition-colors ${chartMode === 'pie' ? (dark ? 'bg-zinc-800 text-white' : 'bg-zinc-200 text-zinc-900') : sub}`}
                  >
                    <PieChart size={15} />
                  </button>
                </div>
              </div>
            </div>

            {chartMode === 'bar' ? (
              monthlyData.length === 0 ? (
                <p className={`text-sm text-center py-14 ${sub}`}>No paid activity yet — cash flow will chart here once invoices or expenses are marked Paid.</p>
              ) : (
                <div className="flex items-end justify-between gap-3 h-48">
                  {monthlyData.map(m => (
                    <div key={m.month} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                      <div className="w-full flex items-end justify-center gap-1 flex-1">
                        <div
                          className="w-1/2 rounded-t-md bg-gradient-to-t from-emerald-600 to-emerald-400"
                          style={{ height: `${(m.revenue / maxCashFlow) * 100}%` }}
                          title={`Revenue: ${ghs(m.revenue)}`}
                        />
                        <div
                          className="w-1/2 rounded-t-md bg-gradient-to-t from-rose-600 to-rose-400"
                          style={{ height: `${(m.expenses / maxCashFlow) * 100}%` }}
                          title={`Expenses: ${ghs(m.expenses)}`}
                        />
                      </div>
                      <span className={`text-[11px] font-bold uppercase tracking-wide ${headText}`}>{m.month}</span>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <div className="flex flex-col sm:flex-row items-center gap-8 py-4">
                <div className="relative w-40 h-40 shrink-0">
                  <div
                    className="absolute inset-0 rounded-full"
                    style={{
                      background:
                        pieTotal > 0
                          ? `conic-gradient(#10b981 0% ${revenuePct}%, #f43f5e ${revenuePct}% 100%)`
                          : dark ? '#27272a' : '#e4e4e7',
                    }}
                  />
                  <div className={`absolute inset-[18%] rounded-full flex flex-col items-center justify-center ${cardBg}`}>
                    <span className={`text-xl font-bold ${text}`}>{pieTotal > 0 ? `${Math.round(revenuePct)}%` : '—'}</span>
                    <span className={`text-[9px] uppercase tracking-wide ${headText}`}>Revenue Share</span>
                  </div>
                </div>
                <div className="flex-1 w-full space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm font-semibold"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> <span className={text}>Revenue</span></span>
                    <span className={`text-sm font-bold truncate tabular-nums shrink-0 ${text}`}>{ghs(revenueTotal)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm font-semibold"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> <span className={text}>Expenses</span></span>
                    <span className={`text-sm font-bold truncate tabular-nums shrink-0 ${text}`}>{ghs(expenseTotal)}</span>
                  </div>
                  <div className={`flex items-center justify-between pt-3 border-t ${rowBorder}`}>
                    <span className={`text-sm font-semibold ${text}`}>Net Cash Flow</span>
                    <span className={`text-sm font-bold truncate tabular-nums shrink-0 ${netCashFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{ghs(netCashFlow)}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ── Ledger search ──────────────────────────────────────────
              Frosted panel with a cyan focus ring; appearance-none strips the
              OS search-field chrome (the WebKit clear button and inset shadow)
              that would otherwise override the border styling entirely. */}
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-sm min-w-0">
              <Search size={15} className={`absolute left-3.5 top-1/2 -translate-y-1/2 ${sub}`} />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => { if (e.key === 'Escape') setSearch(''); }}
                placeholder="Search entity, category, ID or amount…"
                className={`w-full appearance-none rounded-2xl border py-2.5 pl-10 pr-9 text-sm outline-none backdrop-blur-xl transition-colors ${
                  dark
                    ? 'border-white/10 bg-white/5 text-white placeholder-zinc-500 focus:border-cyan-400/60 focus:bg-white/10'
                    : 'border-zinc-300 bg-white/70 text-zinc-900 placeholder-zinc-400 focus:border-cyan-500/60 focus:bg-white'
                }`}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className={`absolute right-3 top-1/2 -translate-y-1/2 transition-colors ${sub} hover:text-cyan-400`}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {search && (
              <span className={`text-xs ${sub}`}>
                {invoices.length + expenses.length} of {allFinancials.length} entries
              </span>
            )}
          </div>

          {/* Status-write failures are stated, not swallowed — a silently
              unchanged pill reads as a missed click. */}
          {statusError && (
            <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-rose-400" />
              <p className="text-xs font-medium text-rose-300">{statusError}</p>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            {/* ── Accounts Receivable ──────────────────────────────────── */}
            <div className={`rounded-2xl border p-6 ${card}`}>
              <h2 className={`text-lg font-bold mb-4 ${text}`}>Accounts Receivable</h2>
              {invoices.length === 0 ? (
                <p className={`text-sm text-center py-8 ${sub}`}>
                  {search ? 'No invoices match this search.' : 'No invoices yet.'}
                </p>
              ) : (
                <div className="space-y-1">
                  <div className={`grid grid-cols-[2fr_1fr_1fr] gap-3 pb-2 text-[10px] font-bold uppercase tracking-widest border-b ${rowBorder} ${headText}`}>
                    <span>Invoice</span><span className="text-right">Amount</span><span className="text-right">Status</span>
                  </div>
                  {invoices.map(inv => (
                    <div key={inv.id} className={`grid grid-cols-[2fr_1fr_1fr] gap-3 items-center py-3 border-b last:border-0 ${rowBorder}`}>
                      <CorrectableDescription
                        row={inv}
                        subtitle={`${inv.entity_name} · Due ${formatDate(inv.due_date)}`}
                        authorized={isFinanceAuthorized}
                        text={text}
                        sub={sub}
                        input={input}
                        onSaved={loadOverview}
                      />
                      <span className={`text-sm font-bold text-right truncate tabular-nums ${text}`} title={ghs(Number(inv.amount))}>{ghs(Number(inv.amount))}</span>
                      <div className="flex justify-end">
                        {/* Tier 1 only. Non-executives keep the read-only pill —
                            isFinanceAuthorized gates the affordance, while
                            updateFinancialStatus and RLS are the real boundary.
                            The DERIVED 'Overdue' label is still shown, but the
                            toggle writes the STORABLE status underneath it, so
                            clicking an overdue entry marks it Paid rather than
                            trying to persist a computed state. */}
                        {isFinanceAuthorized ? (
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(inv)}
                            disabled={statusBusyId === inv.id}
                            title={inv.status === 'Paid' ? 'Mark as Pending' : 'Mark as Paid'}
                            className="rounded-full transition-opacity hover:opacity-75 disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
                          >
                            {statusBusyId === inv.id
                              ? <Loader2 size={14} className="animate-spin text-cyan-400" />
                              : <StatusPill status={isEntryOverdue(inv.status, inv.payment_due_date) ? 'Overdue' : inv.status} />}
                          </button>
                        ) : (
                          <StatusPill status={isEntryOverdue(inv.status, inv.payment_due_date) ? 'Overdue' : inv.status} />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ── Accounts Payable ─────────────────────────────────────── */}
            <div className={`rounded-2xl border p-6 ${card}`}>
              <h2 className={`text-lg font-bold mb-4 ${text}`}>Accounts Payable</h2>
              {expenses.length === 0 ? (
                <p className={`text-sm text-center py-8 ${sub}`}>
                  {search ? 'No expenses match this search.' : 'No expenses yet.'}
                </p>
              ) : (
                <div className="space-y-1">
                  <div className={`grid grid-cols-[2fr_1fr_1fr] gap-3 pb-2 text-[10px] font-bold uppercase tracking-widest border-b ${rowBorder} ${headText}`}>
                    <span>Expense</span><span className="text-right">Amount</span><span className="text-right">Status</span>
                  </div>
                  {expenses.map(exp => (
                    <div key={exp.id} className={`grid grid-cols-[2fr_1fr_1fr] gap-3 items-center py-3 border-b last:border-0 ${rowBorder}`}>
                      <CorrectableDescription
                        row={exp}
                        subtitle={`${exp.entity_name} · ${formatDate(exp.due_date)}`}
                        authorized={isFinanceAuthorized}
                        text={text}
                        sub={sub}
                        input={input}
                        onSaved={loadOverview}
                      />
                      <span className={`text-sm font-bold text-right truncate tabular-nums ${text}`} title={ghs(Number(exp.amount))}>{ghs(Number(exp.amount))}</span>
                      <div className="flex justify-end">
                        {/* Tier 1 only. Non-executives keep the read-only pill —
                            isFinanceAuthorized gates the affordance, while
                            updateFinancialStatus and RLS are the real boundary.
                            The DERIVED 'Overdue' label is still shown, but the
                            toggle writes the STORABLE status underneath it, so
                            clicking an overdue entry marks it Paid rather than
                            trying to persist a computed state. */}
                        {isFinanceAuthorized ? (
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(exp)}
                            disabled={statusBusyId === exp.id}
                            title={exp.status === 'Paid' ? 'Mark as Pending' : 'Mark as Paid'}
                            className="rounded-full transition-opacity hover:opacity-75 disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
                          >
                            {statusBusyId === exp.id
                              ? <Loader2 size={14} className="animate-spin text-cyan-400" />
                              : <StatusPill status={isEntryOverdue(exp.status, exp.payment_due_date) ? 'Overdue' : exp.status} />}
                          </button>
                        ) : (
                          <StatusPill status={isEntryOverdue(exp.status, exp.payment_due_date) ? 'Overdue' : exp.status} />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ── Project Budgets — LIVE, TIER 1 ONLY ─────────────────────────
              Now backed by public.projects.total_budget rather than the
              orphaned public.project_budgets table. That table had no relation
              to anything, so its figures described nothing; projects is the
              table tasks now hang off, so these budgets sit on the same
              hierarchy the board renders.

              Still Tier 1 only (isFinanceAuthorized), matching
              financials_write_tier1 — budget totals are command information.
              Note projects_select_scoped ALSO scopes this: a Tier 1 caller
              receives every project, so the panel is complete for the only
              audience that can see it. */}
          {isFinanceAuthorized && (
          <div className={`rounded-2xl border p-6 mb-6 shadow-md ${card}`}>
            <div className="flex items-baseline justify-between mb-5 gap-4">
              <h2 className={`text-lg font-bold ${text}`}>Project Budgets</h2>
              <span className={`text-[10px] font-bold uppercase tracking-widest ${sub}`}>Tier 1 only</span>
            </div>

            {projectsLoading ? (
              <p className={`text-sm text-center py-8 ${sub}`}>Loading projects…</p>
            ) : projects.length === 0 ? (
              <div className={`rounded-xl border border-dashed py-10 px-6 text-center ${dark ? 'border-zinc-800' : 'border-zinc-300'}`}>
                <p className={`text-sm font-medium ${sub}`}>No projects authorised yet.</p>
                <p className={`mt-1 text-xs ${sub}`}>Create one from the Mission Board.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {projects.map(p => {
                  // NULL and 0 are DIFFERENT states and must not be conflated:
                  // NULL means no budget has been agreed, 0 means a real nil
                  // allocation. Rendering NULL as GH₵0.00 would assert a
                  // decision nobody made.
                  const hasBudget = p.total_budget !== null && p.total_budget !== undefined;
                  const amount = hasBudget ? Number(p.total_budget) : 0;
                  const safeAmount = Number.isFinite(amount) ? amount : 0;

                  return (
                    <div
                      key={p.id}
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border p-4 ${dark ? 'border-zinc-800 bg-zinc-950/40' : 'border-zinc-200 bg-zinc-50/60'}`}
                    >
                      <span className="font-mono text-[11px] text-cyan-400">{p.display_key}</span>
                      <span className={`text-sm font-semibold tracking-tight ${text}`}>{p.title}</span>
                      <span className={`text-[11px] ${sub}`}>{p.department}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        p.status === 'ACTIVE'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : p.status === 'ON_HOLD'
                            ? 'bg-amber-500/15 text-amber-400'
                            : p.status === 'CANCELLED'
                              ? 'bg-rose-500/15 text-rose-400'
                              : `${dark ? 'bg-zinc-800' : 'bg-zinc-200'} ${sub}`
                      }`}>
                        {p.status.replace('_', ' ')}
                      </span>
                      <span className={`ml-auto truncate tabular-nums font-mono text-sm font-semibold ${hasBudget ? text : sub}`}>
                        {hasBudget ? ghs(safeAmount) : 'N/A'}
                      </span>
                    </div>
                  );
                })}

                {/* Total across projects that actually HAVE a budget. Projects
                    with none are excluded rather than counted as zero, so the
                    figure means "committed", not "committed plus unknown". */}
                <div className={`flex items-center justify-between border-t pt-3 ${dark ? 'border-zinc-800' : 'border-zinc-300'}`}>
                  <span className={`text-[10px] font-bold uppercase tracking-widest ${sub}`}>
                    Total allocated ({projects.filter(p => p.total_budget !== null).length} of {projects.length})
                  </span>
                  <span className={`truncate tabular-nums font-mono text-sm font-bold ${text}`}>
                    {ghs(projects.reduce((sum, p) => sum + (Number(p.total_budget) || 0), 0))}
                  </span>
                </div>
              </div>
            )}
          </div>
          )}


        </>
      )}

      {/* ── Add Entry Modal ──────────────────────────────────────────────── */}
      {showAddModal && isFinanceAuthorized && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={closeModal}>
          <div className={`w-full max-w-md rounded-2xl border shadow-2xl max-h-[90vh] overflow-y-auto ${modal}`} onClick={e => e.stopPropagation()}>
            <div className={`sticky top-0 z-10 flex items-center justify-between p-6 border-b ${dark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200'}`}>
              <h2 className={`text-sm font-bold tracking-[0.2em] uppercase ${text}`}>Add Entry</h2>
              <button onClick={closeModal} className={`${label} hover:text-slate-900 dark:hover:text-white transition-colors`}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5">
              <div className={`flex items-center rounded-xl border p-1 ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <button
                  type="button"
                  onClick={() => switchEntryType('invoice')}
                  className={`flex-1 rounded-lg py-2 text-xs font-bold uppercase tracking-wide transition-colors ${entryType === 'invoice' ? 'bg-blue-600 text-white' : sub}`}
                >
                  Invoice
                </button>
                <button
                  type="button"
                  onClick={() => switchEntryType('expense')}
                  className={`flex-1 rounded-lg py-2 text-xs font-bold uppercase tracking-wide transition-colors ${entryType === 'expense' ? 'bg-blue-600 text-white' : sub}`}
                >
                  Expense
                </button>
              </div>

              {entryType === 'invoice' ? (
                <div className="space-y-4">
                  <div>
                    <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Description</label>
                    <input
                      value={invoiceForm.description}
                      onChange={e => patchInvoice({ description: e.target.value })}
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Client</label>
                    <input
                      value={invoiceForm.client}
                      onChange={e => patchInvoice({ client: e.target.value })}
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Amount (GH₵)</label>
                      <input
                        type="number" min="0" step="0.01"
                        value={invoiceForm.amount}
                        onChange={e => patchInvoice({ amount: e.target.value })}
                        className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Due Date</label>
                      <input
                        type="date"
                        value={invoiceForm.dueDate}
                        onChange={e => patchInvoice({ dueDate: e.target.value })}
                        className={`dp-date w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                      />
                    </div>
                    <div>
                      {/* DP-FIND-09 — settlement deadline, DISTINCT from the
                          date above. This is the only input the derived
                          Overdue badge reads; conflating the two is what let
                          one column mean two different things. */}
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Payment Due</label>
                      <input
                        type="date"
                        value={invoiceForm.paymentDueDate}
                        onChange={e => patchInvoice({ paymentDueDate: e.target.value })}
                        className={`dp-date w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Status</label>
                    <select
                      value={invoiceForm.status}
                      onChange={e => patchInvoice({ status: e.target.value as LedgerStatus })}
                      className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                    >
                      {/* DP-FIND-09 — 'Overdue' is NOT selectable. It is
                          derived from the payment date at render time, so
                          offering it here would let a manual flag contradict
                          the calendar. */}
                      <option value="Pending">Pending</option>
                      <option value="Paid">Paid</option>
                    </select>
                  </div>

                {/* DP-FIND-58 — department scoping. Global (NULL) is
                    visible to Tier 1 only; a named department is additionally
                    visible to that department's Tier 2/3 operators. Stores the
                    canonical SLUG, displays the label. */}
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Department</label>
                  <select
                    value={invoiceForm.department}
                    onChange={e => patchInvoice({ department: e.target.value })}
                    className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                  >
                    <option value="">Global</option>
                    {LEDGER_DEPARTMENTS.map(d => (
                      <option key={d.slug} value={d.slug}>{d.label}</option>
                    ))}
                  </select>
                </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Item</label>
                    <input
                      value={expenseForm.item}
                      onChange={e => patchExpense({ item: e.target.value })}
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Vendor</label>
                    <input
                      value={expenseForm.vendor}
                      onChange={e => patchExpense({ vendor: e.target.value })}
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Amount (GH₵)</label>
                      <input
                        type="number" min="0" step="0.01"
                        value={expenseForm.amount}
                        onChange={e => patchExpense({ amount: e.target.value })}
                        className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                      />
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Expense Date</label>
                      <input
                        type="date"
                        value={expenseForm.expenseDate}
                        onChange={e => patchExpense({ expenseDate: e.target.value })}
                        className={`dp-date w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                      />
                    </div>
                    <div>
                      {/* DP-FIND-09 — when payment is DUE, as opposed to the
                          expense date above (when it was incurred). */}
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Payment Due</label>
                      <input
                        type="date"
                        value={expenseForm.paymentDueDate}
                        onChange={e => patchExpense({ paymentDueDate: e.target.value })}
                        className={`dp-date w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Status</label>
                    <select
                      value={expenseForm.status}
                      onChange={e => patchExpense({ status: e.target.value as LedgerStatus })}
                      className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                    >
                      {/* DP-FIND-09 — 'Overdue' is NOT selectable. It is
                          derived from the payment date at render time, so
                          offering it here would let a manual flag contradict
                          the calendar. */}
                      <option value="Pending">Pending</option>
                      <option value="Paid">Paid</option>
                    </select>
                  </div>

                {/* DP-FIND-58 — department scoping. Global (NULL) is
                    visible to Tier 1 only; a named department is additionally
                    visible to that department's Tier 2/3 operators. Stores the
                    canonical SLUG, displays the label. */}
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>Department</label>
                  <select
                    value={expenseForm.department}
                    onChange={e => patchExpense({ department: e.target.value })}
                    className={`dp-select w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${input}`}
                  >
                    <option value="">Global</option>
                    {LEDGER_DEPARTMENTS.map(d => (
                      <option key={d.slug} value={d.slug}>{d.label}</option>
                    ))}
                  </select>
                </div>
                </div>
              )}

              {submitError && (
                <p className="text-xs font-medium text-rose-400">{submitError}</p>
              )}

              {/* DP-FIND-53 — bound to validation, not just the in-flight
                  flag. Previously enabled whenever `submitting` was false, so
                  an empty or invalid form was submittable and failed only
                  after a round trip. The same predicate the submit handler
                  enforces is now evaluated up front (isEntryValid), so the
                  control states its availability instead of accepting a click
                  it will reject. The handler's checks are deliberately kept —
                  a disabled attribute is a UI affordance, never a validation
                  boundary. */}
              <button
                type="submit"
                disabled={!isEntryValid || submitting}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-blue-600 text-white py-3 text-sm font-semibold uppercase tracking-wide hover:bg-blue-500 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {submitting && <Loader2 size={14} className="animate-spin" />}
                {submitting ? 'Saving…' : 'Save Entry'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
