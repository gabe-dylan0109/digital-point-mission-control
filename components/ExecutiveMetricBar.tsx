'use client';

import type { ExecutiveMetrics } from '../lib/data';
import { Activity, CheckCircle2, AlertTriangle, LayoutGrid } from 'lucide-react';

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
 * L1 RBAC Enforcement: the caller (MissionBoard) is responsible for only
 * mounting this component when isExecutive(currentUser) is true. It must
 * never be rendered — even conditionally hidden via CSS — for Tier 2.
 */
export default function ExecutiveMetricBar({ metrics, dark }: ExecutiveMetricBarProps) {
  const t = {
    card: dark ? 'bg-[#121212] border-zinc-800' : 'bg-white border-zinc-200 shadow-sm',
    text: dark ? 'text-white' : 'text-zinc-900',
    sub: dark ? 'text-zinc-500' : 'text-zinc-400',
    divider: dark ? 'border-zinc-800' : 'border-zinc-200',
  };

  const deptEntries = Object.entries(metrics.perDepartment);

  return (
    <div className={`rounded-xl border p-3 mb-3 ${t.card}`}>
      <div className="grid grid-cols-3 gap-3 mb-2">
        <div className="flex items-center gap-2">
          <div className={`p-1.5 rounded-lg ${dark ? 'bg-blue-500/10' : 'bg-blue-100'}`}>
            <Activity size={14} className={dark ? 'text-blue-400' : 'text-blue-600'} />
          </div>
          <div>
            <p className={`text-[9px] font-bold tracking-tight uppercase mb-0 ${t.sub}`}>Active</p>
            <p className={`font-mono text-lg font-bold tracking-tight ${t.text}`}>{metrics.totalActive}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className={`p-1.5 rounded-lg ${dark ? 'bg-emerald-500/10' : 'bg-emerald-100'}`}>
            <CheckCircle2 size={14} className={dark ? 'text-emerald-400' : 'text-emerald-600'} />
          </div>
          <div>
            <p className={`text-[9px] font-bold tracking-tight uppercase mb-0 ${t.sub}`}>Completed</p>
            <p className={`font-mono text-lg font-bold tracking-tight ${t.text}`}>{metrics.totalCompleted}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className={`p-1.5 rounded-lg ${dark ? 'bg-amber-500/10' : 'bg-amber-100'}`}>
            <AlertTriangle size={14} className={dark ? 'text-amber-400' : 'text-amber-600'} />
          </div>
          <div>
            <p className={`text-[9px] font-bold tracking-tight uppercase mb-0 ${t.sub}`}>Overdue</p>
            <p className={`font-mono text-lg font-bold tracking-tight ${t.text}`}>{metrics.overdueCount}</p>
          </div>
        </div>
      </div>

      {deptEntries.length > 0 && (
        <div className={`flex items-center gap-2 pt-2 border-t flex-wrap ${t.divider}`}>
          <LayoutGrid size={12} className={t.sub} />
          {deptEntries.map(([dept, count]) => (
            <span
              key={dept}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-xs font-medium ${dark ? 'border-zinc-800 text-zinc-300' : 'border-zinc-200 text-zinc-700'}`}
            >
              {dept}
              <span className={`font-mono font-bold ${t.text}`}>{count}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
