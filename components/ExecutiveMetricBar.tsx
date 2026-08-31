'use client';

import type { ExecutiveMetrics } from '../lib/data';

interface ExecutiveMetricBarProps {
  metrics: ExecutiveMetrics;
  dark: boolean;
}

/**
 * ExecutiveMetricBar — Tier 1 exclusive (Sprint 3).
 *
 * Purely presentational: renders whatever ExecutiveMetrics object it is
 * given. All numbers are derived upstream by deriveExecutiveMetrics() at
 * render time — this component holds no counters of its own.
 *
 * Renders as bare inline ticker items (no card/border wrapper of its own)
 * so the caller can embed it directly inside a single unified intelligence
 * strip alongside other ticker metrics.
 *
 * L1 RBAC Enforcement: the caller (MissionBoard) is responsible for only
 * mounting this component when isExecutive(currentUser) is true. It must
 * never be rendered — even conditionally hidden via CSS — for Tier 2.
 */
export default function ExecutiveMetricBar({ metrics, dark }: ExecutiveMetricBarProps) {
  const divider = dark ? 'border-zinc-800' : 'border-slate-200';
  const rule = dark ? 'bg-zinc-800/40' : 'bg-slate-200';
  const deptEntries = Object.entries(metrics.perDepartment);

  return (
    <>
      <div className={`h-3 w-px ${rule}`} />
      <div className="flex items-center gap-1.5">
        <span>Active (Proj):</span>
        <span className="font-mono font-bold text-blue-400 transition-colors duration-150">{metrics.totalActive}</span>
      </div>
      <div className={`h-3 w-px ${rule}`} />
      <div className="flex items-center gap-1.5">
        <span>Completed (Proj):</span>
        <span className="font-mono font-bold text-emerald-400 transition-colors duration-150">{metrics.totalCompleted}</span>
      </div>
      <div className={`h-3 w-px ${rule}`} />
      <div className="flex items-center gap-1.5">
        <span>Overdue (Proj):</span>
        <span className="font-mono font-bold text-amber-500 transition-colors duration-150">{metrics.overdueCount}</span>
      </div>
      {deptEntries.map(([dept, count]) => (
        <div key={dept} className={`flex items-center gap-1.5 border-l pl-3 transition-colors duration-150 ${divider}`}>
          <span>{dept}:</span>
          <span className={`font-mono font-bold transition-colors duration-150 ${dark ? 'text-zinc-300' : 'text-slate-700'}`}>{count}</span>
        </div>
      ))}
    </>
  );
}
