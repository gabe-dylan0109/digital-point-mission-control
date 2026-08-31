"use client";

import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { createBrowserClient } from '@supabase/ssr';
import type { User, ViewId } from '../lib/types';
import { isExecutive, tierAsString } from '../lib/data';

/**
 * This app has no Next.js routes for its views — `currentView` is a single
 * piece of React state (Sidebar just calls setCurrentView). There is nothing
 * for next/navigation's router to push to. "Navigating" here means calling
 * the same setter Sidebar already uses.
 */
interface CommandPaletteProps {
  currentUser: User;
  dark: boolean;
  onNavigate: (view: ViewId) => void;
}

interface CommandRoute {
  id: ViewId;
  label: string;
  execOnly?: boolean;
  hiddenForTier3?: boolean;
}

type PaletteItem =
  | { kind: 'route'; key: string; label: string; view: ViewId }
  | { kind: 'task'; key: string; label: string; displayId: string };

interface ActiveTaskRow {
  id: string;
  display_id: string | null;
  title: string;
  status: string;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const TASK_FETCH_DEBOUNCE_MS = 300;
const TASK_RESULT_LIMIT = 8;

// Mirrors Sidebar.tsx's NAV_ITEMS visibility rules exactly — the palette
// must never offer (or let a keyboard shortcut reach) a view that Sidebar
// itself keeps structurally hidden for a given tier.
const ROUTES: CommandRoute[] = [
  { id: 'board', label: 'Go to Mission Board' },
  { id: 'ops', label: 'Go to Department Ops', hiddenForTier3: true },
  { id: 'armory', label: 'Go to Armory' },
  { id: 'timeline', label: 'Go to Timeline / Calendar' },
  { id: 'messages', label: 'Go to Messages' },
  { id: 'finance', label: 'Go to Financial Ledger', hiddenForTier3: true },
  { id: 'vault', label: 'Go to Executive Vault', execOnly: true },
  { id: 'recorder', label: 'Go to Flight Recorder', execOnly: true },
];

/**
 * Broadcast open/closed state on `window` via a plain CustomEvent rather
 * than a prop. CommandPalette mounts at the page root; ActivityMatrix
 * renders several components away, inside ExecutiveVault — which is not in
 * this task's file scope, so there is no prop path to thread an "is a
 * global modal open" flag through without touching an out-of-scope file.
 * A window-level event lets both ends stay within components already in
 * scope (CommandPalette.tsx dispatches, ActivityMatrix.tsx listens).
 */
export const COMMAND_PALETTE_EVENT = 'dp:command-palette-toggle';

function sanitizeIlike(raw: string): string {
  return raw.replace(/[%_,()\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function CommandPalette({ currentUser, dark, onNavigate }: CommandPaletteProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [taskHits, setTaskHits] = useState<ActiveTaskRow[]>([]);

  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const isOpenRef = useRef(false);
  const itemsRef = useRef<PaletteItem[]>([]);
  const activeIndexRef = useRef(0);
  const activateItemRef = useRef<(item: PaletteItem) => void>(() => undefined);

  const listboxId = useId();
  const titleId = useId();

  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ),
    []
  );

  const exec = isExecutive(currentUser);
  const isTier3 = tierAsString(currentUser.tier).includes('Tier 3');

  const visibleRoutes = useMemo(
    () => ROUTES.filter(route => {
      if (route.execOnly && !exec) return false;
      if (route.hiddenForTier3 && isTier3) return false;
      return true;
    }),
    [exec, isTier3]
  );

  const items = useMemo<PaletteItem[]>(() => {
    const needle = query.trim().toLowerCase();
    const routes: PaletteItem[] = visibleRoutes
      .filter(route => !needle || route.label.toLowerCase().includes(needle))
      .map(route => ({
        kind: 'route' as const,
        key: `route:${route.id}`,
        label: route.label,
        view: route.id,
      }));

    const tasks: PaletteItem[] = taskHits
      .filter((row): row is ActiveTaskRow & { display_id: string } => Boolean(row.display_id))
      .map(row => ({
        kind: 'task' as const,
        key: `task:${row.display_id}`,
        label: row.title,
        displayId: row.display_id,
      }));

    return [...routes, ...tasks];
  }, [visibleRoutes, query, taskHits]);

  isOpenRef.current = isOpen;
  itemsRef.current = items;
  activeIndexRef.current = activeIndex;

  const activateItem = useCallback((item: PaletteItem) => {
    if (item.kind === 'route') {
      onNavigate(item.view);
    } else {
      onNavigate('board');
      window.dispatchEvent(new CustomEvent('dp:open-task', { detail: { taskId: item.displayId } }));
    }
    setIsOpen(false);
  }, [onNavigate]);

  activateItemRef.current = activateItem;

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(COMMAND_PALETTE_EVENT, { detail: isOpen }));
  }, [isOpen]);

  useEffect(() => {
    function trapFocus(e: KeyboardEvent) {
      const root = dialogRef.current;
      if (!root) return;
      const focusable = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter(el => el.tabIndex !== -1 && !el.hasAttribute('disabled'));
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }

    function handleKeydown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        if (e.repeat) return;
        e.preventDefault();
        setIsOpen(prev => !prev);
        return;
      }

      if (!isOpenRef.current) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const count = itemsRef.current.length;
        if (count === 0) return;
        setActiveIndex(i => {
          if (e.key === 'ArrowDown') return (i + 1) % count;
          return (i - 1 + count) % count;
        });
        return;
      }

      if (e.key === 'Enter') {
        const item = itemsRef.current[activeIndexRef.current];
        if (!item) return;
        e.preventDefault();
        activateItemRef.current(item);
        return;
      }

      if (e.key === 'Tab') {
        trapFocus(e);
      }
    }

    window.addEventListener('keydown', handleKeydown, true);
    return () => window.removeEventListener('keydown', handleKeydown, true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    setQuery('');
    setActiveIndex(0);
    setTaskHits([]);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(id);
      previousFocusRef.current?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, taskHits]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, items]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      const sanitized = sanitizeIlike(query);
      let req = supabase
        .from('tasks')
        .select('id, display_id, title, status')
        .neq('status', 'deployed')
        .order('title', { ascending: true })
        .limit(TASK_RESULT_LIMIT);

      if (sanitized) {
        req = req.ilike('title', `%${sanitized}%`);
      }

      const { data, error } = await req.returns<ActiveTaskRow[]>();
      if (cancelled) return;
      if (error) {
        setTaskHits([]);
        return;
      }
      setTaskHits(data ?? []);
    }, TASK_FETCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [query, isOpen, supabase]);

  if (!isOpen) return null;

  const panelClass = dark
    ? 'bg-zinc-900 border border-white/10 shadow-2xl'
    : 'bg-slate-50 border border-slate-200/80 shadow-2xl';
  const textColor = dark ? 'text-zinc-100' : 'text-slate-900';
  const subColor = dark ? 'text-zinc-500' : 'text-slate-500';
  const inputBorder = dark ? 'border-white/10' : 'border-slate-200/80';
  const activeRow = dark ? 'bg-white/10 text-white' : 'bg-slate-200/80 text-slate-900';
  const idleRow = dark ? 'text-zinc-300 hover:bg-white/5' : 'text-slate-700 hover:bg-slate-100';
  const kbdClass = dark
    ? 'border border-white/10 bg-white/5 text-zinc-400'
    : 'border border-slate-200 bg-white text-slate-500';

  const activeItem = items[activeIndex] ?? null;

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[20vh] px-4">
      <div
        className="absolute inset-0 backdrop-blur-sm bg-black/20"
        onClick={() => setIsOpen(false)}
        aria-hidden="true"
      />

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative w-full max-w-lg overflow-hidden rounded-xl ${panelClass}`}
      >
        <h2 id={titleId} className="sr-only">Command palette</h2>

        <div className={`flex items-center gap-3 border-b px-4 py-3 ${inputBorder}`}>
          <Search size={16} className={subColor} aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search tasks or jump to a view…"
            className={`flex-1 bg-transparent text-sm outline-none ${textColor} placeholder:text-zinc-500`}
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeItem ? `${listboxId}-${activeItem.key}` : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <kbd className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${kbdClass}`}>ESC</kbd>
        </div>

        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label="Commands and tasks"
          className="max-h-80 overflow-y-auto py-2"
        >
          {items.length === 0 ? (
            <p className={`px-4 py-6 text-center text-xs ${subColor}`}>No matching commands or tasks.</p>
          ) : (
            items.map((item, index) => {
              const isActive = index === activeIndex;
              const prevKind = items[index - 1]?.kind;
              const heading = item.kind !== prevKind
                ? (item.kind === 'route' ? 'Navigation' : 'Active tasks')
                : null;
              return (
                <Fragment key={item.key}>
                  {heading && (
                    <p
                      role="presentation"
                      className={`px-4 pb-1 ${index === 0 ? 'pt-1' : 'pt-3'} text-[10px] font-semibold uppercase tracking-widest ${subColor}`}
                    >
                      {heading}
                    </p>
                  )}
                  <button
                    id={`${listboxId}-${item.key}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    data-active={isActive ? 'true' : undefined}
                    tabIndex={-1}
                    onMouseDown={e => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => activateItem(item)}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                      isActive ? activeRow : idleRow
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    {item.kind === 'task' && (
                      <span className={`shrink-0 font-mono text-[10px] ${subColor}`}>{item.displayId}</span>
                    )}
                  </button>
                </Fragment>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
