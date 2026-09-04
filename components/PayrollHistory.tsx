'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { fmtDate, ghs } from '../lib/data';
import { DEFAULT_PAYROLL_HISTORY_LIMIT } from '../lib/payroll.constants';
import {
  fetchPayrollHistory,
  type PayrollHistoryRun,
} from '../app/actions/payroll.actions';

interface PayrollHistoryProps {
  dark: boolean;
  /** Bump after a successful execute so this list refetches. */
  refreshKey: number;
  /** Optimistic ghost rows rendered ahead of confirmed history. */
  pendingRuns?: PayrollHistoryRun[];
}

function allocationSummary(run: PayrollHistoryRun): string {
  const lines = run.distributions ?? [];
  if (lines.length === 0) return run.isPending ? 'Awaiting server confirmation…' : 'No allocations recorded.';
  return lines
    .map(line => `${line.operatorName}: ${ghs(Number(line.amount))}`)
    .join(', ');
}

export default function PayrollHistory({ dark, refreshKey, pendingRuns = [] }: PayrollHistoryProps) {
  const t = {
    card: dark ? 'bg-bgPanel border-zinc-800' : 'bg-white border-slate-200/80 shadow-sm',
    row: dark ? 'border-zinc-800' : 'border-slate-200',
    text: dark ? 'text-white' : 'text-slate-900',
    sub: dark ? 'text-zinc-500' : 'text-slate-500',
  };

  const [runs, setRuns] = useState<PayrollHistoryRun[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await fetchPayrollHistory({ limit: DEFAULT_PAYROLL_HISTORY_LIMIT, offset: 0 });
      if ('error' in result) {
        setRuns([]);
        setHasMore(false);
        setError(result.error);
        return;
      }
      setRuns(result.runs);
      setHasMore(result.hasMore);
    } catch (err) {
      console.error('[PayrollHistory] fetchPayrollHistory threw:', err);
      setRuns([]);
      setHasMore(false);
      setError('Payroll history could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitial();
  }, [refreshKey, loadInitial]);

  const loadMore = useCallback(async () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    setError(null);
    try {
      const result = await fetchPayrollHistory({
        limit: DEFAULT_PAYROLL_HISTORY_LIMIT,
        offset: runs.length,
      });
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setRuns(prev => [...prev, ...result.runs]);
      setHasMore(result.hasMore);
    } catch (err) {
      console.error('[PayrollHistory] loadMore threw:', err);
      setError('More payroll history could not be loaded.');
    } finally {
      setIsLoadingMore(false);
    }
  }, [hasMore, isLoadingMore, runs.length]);

  const displayRuns = useMemo(() => {
    const confirmedIds = new Set(runs.map(run => run.id));
    const pendingOnly = pendingRuns.filter(run => !confirmedIds.has(run.id));
    return [...pendingOnly, ...runs];
  }, [pendingRuns, runs]);

  return (
    <div className={`rounded-xl border overflow-hidden ${t.card}`}>
      <div className={`px-6 py-4 border-b ${t.row}`}>
        <h2 className={`text-sm font-semibold ${t.text}`}>Payroll History</h2>
        <p className={`mt-1 text-xs ${t.sub}`}>Executed distribution runs. Read-only.</p>
      </div>

      <div className={`hidden sm:grid grid-cols-[0.9fr_1.2fr_0.9fr_0.9fr_1.6fr] gap-4 px-6 py-3 text-[10px] font-bold tracking-widest uppercase ${t.sub} border-b ${t.row}`}>
        <span>Date</span>
        <span>Title</span>
        <span>Total Pool</span>
        <span>Retention (20%)</span>
        <span>Allocations</span>
      </div>

      {isLoading && (
        <p className={`px-6 py-8 text-center text-sm ${t.sub}`} role="status">Loading payroll history…</p>
      )}

      {!isLoading && error && displayRuns.length === 0 && (
        <p className="px-6 py-8 text-center text-sm font-medium text-rose-400">{error}</p>
      )}

      {!isLoading && !error && displayRuns.length === 0 && (
        <p className={`px-6 py-8 text-center text-sm ${t.sub}`}>No executed distribution runs yet.</p>
      )}

      {!isLoading && displayRuns.map(run => (
        <div
          key={run.id}
          className={`grid grid-cols-1 sm:grid-cols-[0.9fr_1.2fr_0.9fr_0.9fr_1.6fr] gap-2 sm:gap-4 px-6 py-4 items-start border-b last:border-0 ${t.row} ${
            run.isPending ? 'animate-pulse bg-cyan-500/5' : ''
          }`}
        >
          <div>
            <p className={`sm:hidden text-[10px] font-bold tracking-widest uppercase ${t.sub}`}>Date</p>
            <p className={`text-sm font-mono ${t.text}`}>
              {run.isPending ? 'Pending…' : fmtDate(run.createdAt)}
            </p>
          </div>
          <div>
            <p className={`sm:hidden text-[10px] font-bold tracking-widest uppercase ${t.sub}`}>Title</p>
            <p className={`text-sm font-semibold ${t.text}`}>{run.title}</p>
          </div>
          <div>
            <p className={`sm:hidden text-[10px] font-bold tracking-widest uppercase ${t.sub}`}>Total Pool</p>
            <p className={`text-sm font-mono ${t.text}`}>{ghs(Number(run.totalDistributablePool))}</p>
          </div>
          <div>
            <p className={`sm:hidden text-[10px] font-bold tracking-widest uppercase ${t.sub}`}>Retention (20%)</p>
            <p className={`text-sm font-mono ${t.text}`}>{ghs(Number(run.corporateRetention))}</p>
          </div>
          <div>
            <p className={`sm:hidden text-[10px] font-bold tracking-widest uppercase ${t.sub}`}>Allocations</p>
            <p className={`text-sm ${t.sub}`}>{allocationSummary(run)}</p>
          </div>
        </div>
      ))}

      {!isLoading && error && displayRuns.length > 0 && (
        <p className="px-6 py-3 text-center text-xs font-medium text-rose-400">{error}</p>
      )}

      {!isLoading && hasMore && (
        <div className={`px-6 py-4 border-t ${t.row}`}>
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={isLoadingMore}
            className={`w-full rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              dark
                ? 'border-zinc-700 text-zinc-200 hover:border-zinc-500 hover:bg-zinc-800/60'
                : 'border-zinc-300 text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100'
            }`}
          >
            {isLoadingMore ? 'Loading more…' : 'Load More'}
          </button>
        </div>
      )}
    </div>
  );
}
