'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Radar, Search } from 'lucide-react';
import type { SystemLogEntry, User } from '../lib/types';
import { isExecutive } from '../lib/data';
import { fetchSystemLogs } from '../app/actions/system-log.actions';

interface OperationsLogProps {
  currentUser: User;
  dark: boolean;
}

function formatTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function shortId(id: string | null): string {
  if (!id) return '—';
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

function metadataEntries(metadata: Record<string, unknown> | null): [string, string][] {
  if (!metadata) return [];
  return Object.entries(metadata).map(([key, value]) => {
    if (value === null || value === undefined) return [key, '—'];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      return [key, String(value)];
    }
    try {
      return [key, JSON.stringify(value)];
    } catch {
      return [key, String(value)];
    }
  });
}

export default function OperationsLog({ currentUser, dark }: OperationsLogProps) {
  const [entries, setEntries] = useState<SystemLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const result = await fetchSystemLogs();
      if ('error' in result) {
        setLoadError(result.error);
        setEntries([]);
        return;
      }
      setEntries(result);
    } catch (err) {
      console.error('[OperationsLog] fetchSystemLogs threw:', err);
      setLoadError('The operations log could not be loaded. Please try again.');
      setEntries([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter(entry => {
      const haystack = [
        entry.action,
        entry.actorName ?? '',
        entry.actorId ?? '',
        entry.entityId ?? '',
        JSON.stringify(entry.metadata ?? {}),
      ].join(' ').toLowerCase();
      return haystack.includes(needle);
    });
  }, [entries, query]);

  // Structural exclusion, not CSS hide. Sidebar already omits the nav
  // item; DashboardShell refuses to mount this view; this is the third
  // door so a forced render still paints nothing.
  if (!isExecutive(currentUser)) return null;

  const t = {
    page: dark ? 'bg-bgApp text-zinc-300' : 'bg-bgOffWhite text-stone-700',
    title: dark ? 'text-white' : 'text-stone-900',
    sub: dark ? 'text-zinc-500' : 'text-stone-500',
    card: dark
      ? 'bg-zinc-900/40 border-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-md'
      : 'bg-white/90 border-stone-200/80 shadow-[0_8px_24px_rgba(28,25,23,0.08)]',
    input: dark
      ? 'bg-black/40 border-white/10 text-zinc-100 placeholder:text-zinc-600'
      : 'bg-white border-stone-200 text-stone-800 placeholder:text-stone-400',
    chip: dark
      ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/20'
      : 'bg-stone-800/5 text-stone-700 border-stone-200',
    meta: dark
      ? 'bg-black/40 text-zinc-400 border-white/5'
      : 'bg-stone-50 text-stone-600 border-stone-200/70',
    row: dark ? 'border-white/5 hover:bg-white/[0.03]' : 'border-stone-200/70 hover:bg-stone-50/80',
  };

  return (
    <div className={`relative flex-1 overflow-y-auto p-8 ${t.page}`}>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className={`rounded-xl border p-2.5 ${t.card}`}>
            <Radar size={18} />
          </div>
          <div>
            <h1 className={`text-3xl font-bold tracking-tight ${t.title}`}>Flight Recorder</h1>
            <p className={`mt-0.5 text-xs ${t.sub}`}>
              Operations log — Tier 1 clearance. This subtree is never mounted for lower tiers.
            </p>
          </div>
        </div>
        <label className={`relative flex min-w-[16rem] flex-1 items-center max-w-sm ${t.sub}`}>
          <Search size={14} className="pointer-events-none absolute left-3" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Filter actor, action, entity…"
            className={`w-full rounded-xl border py-2 pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/70 ${t.input}`}
          />
        </label>
      </div>

      {loadError && (
        <div className={`mb-6 flex items-center justify-between gap-4 rounded-2xl border px-4 py-3 ${dark ? 'border-rose-900/50 bg-rose-950/30' : 'bg-rose-50 border-rose-200'}`}>
          <p className="text-sm font-medium text-rose-400">{loadError}</p>
          <button
            type="button"
            onClick={load}
            className="shrink-0 text-xs font-bold uppercase tracking-wide text-rose-400 hover:text-rose-300 transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading ? (
        <div className={`flex flex-col items-center justify-center gap-3 rounded-2xl border p-16 ${t.card}`}>
          <Loader2 size={28} className={`animate-spin ${t.sub}`} />
          <p className={`text-sm ${t.sub}`}>Loading operations log…</p>
        </div>
      ) : visible.length === 0 ? (
        <div className={`rounded-2xl border p-16 text-center ${t.card}`}>
          <p className={`text-sm font-medium ${t.title}`}>
            {entries.length === 0 ? 'No operations recorded yet.' : 'No entries match this filter.'}
          </p>
          <p className={`mt-1 text-xs ${t.sub}`}>
            Authenticated operators may write to this ledger; only Tier 1 can read it.
          </p>
        </div>
      ) : (
        <div className={`overflow-x-auto rounded-2xl border ${t.card}`}>
          <div className={`grid min-w-[40rem] grid-cols-[10rem_minmax(8rem,1fr)_minmax(8rem,1fr)_7rem] gap-3 border-b px-5 py-3 text-[10px] font-bold uppercase tracking-widest ${t.sub} ${dark ? 'bg-black/20' : 'bg-stone-50/80'}`}>
            <span>Time</span>
            <span>Actor</span>
            <span>Action</span>
            <span>Entity</span>
          </div>
          <ul className="min-w-[40rem] divide-y divide-transparent">
            {visible.map(entry => {
              const meta = metadataEntries(entry.metadata);
              return (
                <li key={entry.id} className={`border-t px-5 py-4 ${t.row}`}>
                  <div className="grid grid-cols-[10rem_minmax(8rem,1fr)_minmax(8rem,1fr)_7rem] items-start gap-3">
                    <time
                      dateTime={entry.createdAt}
                      className={`font-mono text-xs tabular-nums ${t.sub}`}
                    >
                      {formatTimestamp(entry.createdAt)}
                    </time>
                    <div>
                      <p className={`text-sm font-medium ${t.title}`}>
                        {entry.actorName ?? 'Unknown operator'}
                      </p>
                      {entry.actorId && (
                        <p className={`mt-0.5 font-mono text-[10px] ${t.sub}`}>{shortId(entry.actorId)}</p>
                      )}
                    </div>
                    <span className={`inline-flex w-fit max-w-full truncate rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide ${t.chip}`}>
                      {entry.action}
                    </span>
                    <span className={`font-mono text-xs ${t.sub}`} title={entry.entityId ?? undefined}>
                      {shortId(entry.entityId)}
                    </span>
                  </div>
                  {meta.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 pl-[10rem]">
                      {meta.map(([key, value]) => (
                        <span
                          key={`${entry.id}-${key}`}
                          className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[10px] ${t.meta}`}
                        >
                          <span className={dark ? 'text-zinc-500' : 'text-stone-400'}>{key}</span>
                          <span className="truncate">{value}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
