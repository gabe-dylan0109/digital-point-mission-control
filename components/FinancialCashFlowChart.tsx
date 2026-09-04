'use client';

import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Sector,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { PieSectorDataItem } from 'recharts/types/polar/Pie';
import { AreaChart as AreaChartIcon, BarChart3, PieChart as PieChartIcon } from 'lucide-react';
import { ghs } from '../lib/data';

export interface MonthlyCashFlowPoint {
  month: string;
  revenue: number;
  expenses: number;
}

type ChartType = 'area' | 'bar' | 'pie';

interface FinancialCashFlowChartProps {
  monthlyData: MonthlyCashFlowPoint[];
  revenueTotal: number;
  expenseTotal: number;
  netCashFlow: number;
  dark: boolean;
}

function WarmTooltip({
  active,
  payload,
  label,
  dark,
}: {
  active?: boolean;
  payload?: { dataKey?: string; name?: string; value?: number; color?: string }[];
  label?: string;
  dark: boolean;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div
      className={`rounded-2xl border px-4 py-3 shadow-xl backdrop-blur-xl ${
        dark
          ? 'border-white/10 bg-zinc-900/85 text-zinc-100 shadow-black/40'
          : 'border-zinc-200/80 bg-white/90 text-zinc-900 shadow-zinc-300/50'
      }`}
    >
      {label ? (
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-amber-200/90">
          {label}
        </p>
      ) : null}
      <div className="space-y-1.5 text-sm">
        {payload.map(entry => (
          <p key={String(entry.dataKey ?? entry.name)} className="flex items-center justify-between gap-6 tabular-nums">
            <span className="capitalize text-zinc-400">{entry.name ?? entry.dataKey}</span>
            <span className="font-semibold">{ghs(Number(entry.value ?? 0))}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

function renderActivePieSector(props: PieSectorDataItem, dark: boolean) {
  const { cx = 0, cy = 0, innerRadius = 0, outerRadius = 0, startAngle = 0, endAngle = 0, fill } = props;
  return (
    <Sector
      cx={cx}
      cy={cy}
      innerRadius={innerRadius}
      outerRadius={Number(outerRadius) + 6}
      startAngle={startAngle}
      endAngle={endAngle}
      fill={fill}
      stroke={dark ? '#18181b' : '#fafafa'}
      strokeWidth={2}
    />
  );
}

export default function FinancialCashFlowChart({
  monthlyData,
  revenueTotal,
  expenseTotal,
  netCashFlow,
  dark,
}: FinancialCashFlowChartProps) {
  const [chartType, setChartType] = useState<ChartType>('area');
  const [activePieIndex, setActivePieIndex] = useState(0);

  const text = dark ? 'text-white' : 'text-zinc-900';
  const sub = dark ? 'text-zinc-400' : 'text-zinc-500';
  const card = dark
    ? 'border-white/5 bg-gradient-to-b from-zinc-900/90 to-zinc-950/90 shadow-black/40'
    : 'border-zinc-200/80 bg-gradient-to-b from-white to-zinc-50/90 shadow-zinc-300/40';

  const pieTotal = revenueTotal + expenseTotal;
  const pieData = [
    { name: 'Revenue', value: revenueTotal, fill: 'url(#revenuePieGradient)' },
    { name: 'Expenses', value: expenseTotal, fill: 'url(#expensePieGradient)' },
  ];

  const toggleClass = (active: boolean) =>
    active
      ? dark
        ? 'bg-zinc-800 text-white shadow-md'
        : 'bg-zinc-200 text-zinc-900 shadow-sm'
      : sub;

  const chartBody =
    chartType === 'pie' ? (
      <div className="flex flex-col items-center gap-8 py-2 sm:flex-row">
        <div
          className={`relative h-52 w-52 shrink-0 rounded-full p-1 shadow-xl ${
            dark ? 'shadow-black/50' : 'shadow-zinc-300/60'
          }`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <defs>
                <linearGradient id="revenuePieGradient" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#34d399" stopOpacity={0.95} />
                  <stop offset="100%" stopColor="#059669" stopOpacity={0.75} />
                </linearGradient>
                <linearGradient id="expensePieGradient" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#fb7185" stopOpacity={0.95} />
                  <stop offset="100%" stopColor="#e11d48" stopOpacity={0.75} />
                </linearGradient>
              </defs>
              <Tooltip content={<WarmTooltip dark={dark} />} />
              <Pie
                data={pieData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={58}
                outerRadius={88}
                paddingAngle={3}
                stroke={dark ? '#18181b' : '#fafafa'}
                strokeWidth={2}
                activeIndex={activePieIndex}
                activeShape={(props: PieSectorDataItem) => renderActivePieSector(props, dark)}
                onMouseEnter={(_, index) => setActivePieIndex(index)}
              />
            </PieChart>
          </ResponsiveContainer>
          <div
            className={`pointer-events-none absolute inset-[22%] flex flex-col items-center justify-center rounded-full border shadow-inner ${
              dark ? 'border-white/5 bg-zinc-950/80' : 'border-zinc-100 bg-white/95'
            }`}
          >
            <span className={`text-2xl font-bold tabular-nums ${text}`}>
              {pieTotal > 0 ? `${Math.round((revenueTotal / pieTotal) * 100)}%` : '—'}
            </span>
            <span className={`text-[9px] uppercase tracking-widest ${sub}`}>Revenue Share</span>
          </div>
        </div>
        <div className="w-full flex-1 space-y-4 rounded-3xl border border-white/5 bg-white/[0.03] p-5 shadow-lg backdrop-blur-sm">
          <div className="flex items-center justify-between">
            <span className={`flex items-center gap-2 text-sm font-semibold ${text}`}>
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.45)]" />
              Revenue
            </span>
            <span className={`text-sm font-bold tabular-nums ${text}`}>{ghs(revenueTotal)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className={`flex items-center gap-2 text-sm font-semibold ${text}`}>
              <span className="h-2.5 w-2.5 rounded-full bg-rose-400 shadow-[0_0_12px_rgba(251,113,133,0.45)]" />
              Expenses
            </span>
            <span className={`text-sm font-bold tabular-nums ${text}`}>{ghs(expenseTotal)}</span>
          </div>
          <div className={`flex items-center justify-between border-t pt-4 ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
            <span className={`text-sm font-semibold ${text}`}>Net Cash Flow</span>
            <span className={`text-sm font-bold tabular-nums ${netCashFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {ghs(netCashFlow)}
            </span>
          </div>
        </div>
      </div>
    ) : monthlyData.length === 0 ? (
      <p className={`py-14 text-center text-sm ${sub}`}>
        No paid activity yet — cash flow will chart here once invoices or expenses are marked Paid.
      </p>
    ) : (
      <ResponsiveContainer width="100%" height={280}>
        {chartType === 'area' ? (
          <AreaChart data={monthlyData} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="revenueAreaGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34d399" stopOpacity={0.45} />
                <stop offset="100%" stopColor="#059669" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="expenseAreaGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fb7185" stopOpacity={0.4} />
                <stop offset="100%" stopColor="#e11d48" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid
              strokeDasharray="4 8"
              vertical={false}
              stroke={dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}
            />
            <XAxis
              dataKey="month"
              tick={{ fill: dark ? '#a1a1aa' : '#71717a', fontSize: 11, fontWeight: 600 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tickFormatter={value => ghs(Number(value))}
              width={72}
              tick={{ fill: dark ? '#71717a' : '#a1a1aa', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<WarmTooltip dark={dark} />} />
            <Legend
              verticalAlign="top"
              height={36}
              formatter={value => (
                <span className={`text-xs font-medium ${sub}`}>{value}</span>
              )}
            />
            <Area
              type="monotone"
              dataKey="revenue"
              name="Revenue"
              stroke="#34d399"
              strokeWidth={2.5}
              fill="url(#revenueAreaGradient)"
              dot={{ r: 3, strokeWidth: 0, fill: '#6ee7b7' }}
              activeDot={{ r: 5, stroke: '#ecfdf5', strokeWidth: 2 }}
            />
            <Area
              type="monotone"
              dataKey="expenses"
              name="Expenses"
              stroke="#fb7185"
              strokeWidth={2.5}
              fill="url(#expenseAreaGradient)"
              dot={{ r: 3, strokeWidth: 0, fill: '#fda4af' }}
              activeDot={{ r: 5, stroke: '#fff1f2', strokeWidth: 2 }}
            />
          </AreaChart>
        ) : (
          <BarChart data={monthlyData} margin={{ top: 12, right: 12, left: 0, bottom: 0 }} barGap={6}>
            <CartesianGrid
              strokeDasharray="4 8"
              vertical={false}
              stroke={dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'}
            />
            <XAxis
              dataKey="month"
              tick={{ fill: dark ? '#a1a1aa' : '#71717a', fontSize: 11, fontWeight: 600 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tickFormatter={value => ghs(Number(value))}
              width={72}
              tick={{ fill: dark ? '#71717a' : '#a1a1aa', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<WarmTooltip dark={dark} />} />
            <Legend
              verticalAlign="top"
              height={36}
              formatter={value => (
                <span className={`text-xs font-medium ${sub}`}>{value}</span>
              )}
            />
            <Bar
              dataKey="revenue"
              name="Revenue"
              fill="#34d399"
              radius={[10, 10, 0, 0]}
              style={{ filter: dark ? 'drop-shadow(0 6px 14px rgba(52,211,153,0.25))' : 'drop-shadow(0 4px 10px rgba(52,211,153,0.2))' }}
            />
            <Bar
              dataKey="expenses"
              name="Expenses"
              fill="#fb7185"
              radius={[10, 10, 0, 0]}
              style={{ filter: dark ? 'drop-shadow(0 6px 14px rgba(251,113,133,0.25))' : 'drop-shadow(0 4px 10px rgba(251,113,133,0.2))' }}
            />
          </BarChart>
        )}
      </ResponsiveContainer>
    );

  return (
    <div className={`rounded-3xl border p-6 shadow-xl ${card}`}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className={`text-lg font-bold ${text}`}>Cash Flow Overview</h2>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-4 text-xs font-semibold">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.35)]" />
              <span className={sub}>Revenue</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.35)]" />
              <span className={sub}>Expenses</span>
            </span>
          </div>
          <div
            className={`flex items-center rounded-2xl border p-0.5 backdrop-blur-sm ${
              dark ? 'border-zinc-800 bg-white/5' : 'border-zinc-200 bg-white/70'
            }`}
          >
            <button
              type="button"
              onClick={() => setChartType('area')}
              aria-label="Area chart view"
              className={`rounded-xl p-1.5 transition-colors ${toggleClass(chartType === 'area')}`}
            >
              <AreaChartIcon size={15} />
            </button>
            <button
              type="button"
              onClick={() => setChartType('bar')}
              aria-label="Bar chart view"
              className={`rounded-xl p-1.5 transition-colors ${toggleClass(chartType === 'bar')}`}
            >
              <BarChart3 size={15} />
            </button>
            <button
              type="button"
              onClick={() => setChartType('pie')}
              aria-label="Pie chart view"
              className={`rounded-xl p-1.5 transition-colors ${toggleClass(chartType === 'pie')}`}
            >
              <PieChartIcon size={15} />
            </button>
          </div>
        </div>
      </div>
      {chartBody}
    </div>
  );
}
