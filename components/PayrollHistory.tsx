'use client';

import { useEffect, useState } from 'react';
import { fmtDate, ghs } from '../lib/data';
import { fetchPayrollHistory, type PayrollHistoryRun } from '../app/actions/payroll.actions';

interface PayrollHistoryProps {
  dark: boolean;
  /** Bump after a successful execute so this list refetches. */
  refreshKey: number;
}

function allocationSummary(run: PayrollHistoryRun): string {
  const lines = run.distributions ?? [];
  if (lines.length === 0) return 'No allocations recorded.';
  return lines
    .map(line => `${line.operatorName}: ${ghs(Number(line.amount))}`)
    .join(', ');
}

export default function PayrollHistory({ dark, refreshKey }: PayrollHistoryProps) {
  const t = {
    card: dark ? 'bg-bgPanel border-zinc-800' : 'bg-white border-slate-200/80 shadow-sm',
    row: dark ? 'border-zinc-800' : 'border-slate-200',
    text: dark ? 'text-white' : 'text-slate-900',
    sub: dark ? 'text-zinc-500' : 'text-slate-500',
  };

  const [runs, setRuns] = useState<PayrollHistoryRun[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    fetchPayrollHistory()
      .then(result => {
        if (cancelled) return;
        if (!result || !Array.isArray(result)) {
          setRuns([]);
          setError(
            result && typeof result === 'object' && 'error' in result
              ? String((result as { error: string }).error)
              : 'Payroll history could not be loaded.'
          );
          return;
        }
        setError(null);
        setRuns(result);
      })
      .catch(err => {
        if (cancelled) return;
        console.error('[PayrollHistory] fetchPayrollHistory threw:', err);
        setRuns([]);
        setError('Payroll history could not be loaded.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => { cancelled = true; };
  }, [refreshKey]);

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

      {!isLoading && error && (
        <p className="px-6 py-8 text-center text-sm font-medium text-rose-400">{error}</p>
      )}

      {!isLoading && !error && runs.length === 0 && (
        <p className={`px-6 py-8 text-center text-sm ${t.sub}`}>No executed distribution runs yet.</p>
      )}

      {!isLoading && !error && runs.map(run => (
        <div
          key={run.id}
          className={`grid grid-cols-1 sm:grid-cols-[0.9fr_1.2fr_0.9fr_0.9fr_1.6fr] gap-2 sm:gap-4 px-6 py-4 items-start border-b last:border-0 ${t.row}`}
        >
          <div>
            <p className={`sm:hidden text-[10px] font-bold tracking-widest uppercase ${t.sub}`}>Date</p>
            <p className={`text-sm font-mono ${t.text}`}>{fmtDate(run.createdAt)}</p>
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
    </div>
  );
}
