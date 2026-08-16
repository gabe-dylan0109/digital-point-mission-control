'use client';

import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { User, ViewId } from '../lib/types';
import { isExecutive, tierAsString } from '../lib/data';

/**
 * This app has no Next.js routes for its views — `currentView` is a single
 * piece of React state in app/page.tsx (Sidebar just calls setCurrentView).
 * There is nothing for next/navigation's router to push to. "Navigating"
 * here means calling the same setter Sidebar already uses.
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

// Mirrors Sidebar.tsx's NAV_ITEMS visibility rules exactly — the palette
// must never offer (or let a keyboard shortcut reach) a view that Sidebar
// itself keeps structurally hidden for a given tier.
const ROUTES: CommandRoute[] = [
  { id: 'board', label: 'Go to Mission Board' },
  { id: 'ops', label: 'Go to Department Ops', hiddenForTier3: true },
  { id: 'armory', label: 'Go to Armory' },
  { id: 'timeline', label: 'Go to Timeline / Calendar' },
  { id: 'messages', label: 'Go to Messages' },
  { id: 'vault', label: 'Go to Executive Vault', execOnly: true },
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

export default function CommandPalette({ currentUser, dark, onNavigate }: CommandPaletteProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const exec = isExecutive(currentUser);
  const isTier3 = tierAsString(currentUser.tier).includes('Tier 3');

  const visibleRoutes = ROUTES.filter(route => {
    if (route.execOnly && !exec) return false;
    if (route.hiddenForTier3 && isTier3) return false;
    return true;
  });

  const results = visibleRoutes.filter(route => route.label.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(COMMAND_PALETTE_EVENT, { detail: isOpen }));
  }, [isOpen]);

  useEffect(() => {
    function handleKeydown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen(prev => !prev);
      } else if (e.key === 'Escape') {
        setIsOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      const id = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(id);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelect = (view: ViewId) => {
    onNavigate(view);
    setIsOpen(false);
  };

  // AESTHETIC OVERRIDE — solid, opaque, high-contrast, thick borders, zero
  // blur. This is a self-contained new overlay (nothing existing to stay
  // consistent with), so unlike prior tasks that asked for this same
  // brutalist doctrine as a retroactive reskin of already-soft components,
  // there's no established look here to contradict — implemented literally.
  const panelBg = dark ? 'bg-black border-zinc-500' : 'bg-bgOffWhite border-zinc-900';
  const textColor = dark ? 'text-white' : 'text-zinc-900';
  const subColor = 'text-zinc-500';
  const rowHover = dark ? 'hover:bg-zinc-900' : 'hover:bg-zinc-300';
  const rowBorder = dark ? 'border-zinc-800' : 'border-zinc-300';

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-32 px-4">
      {/* Strict flat overlay — bg-black/80, NO backdrop-blur. */}
      {/* Was bg-black/80 with NO backdrop-blur — the only overlay in the app
          with no glassmorphic treatment, and the heaviest scrim of the ten.
          Normalised to the bg-black/60 backdrop-blur-sm the other nine use. */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setIsOpen(false)} />

      <div className={`relative w-full max-w-lg rounded-none border-4 ${panelBg}`}>
        <div className={`flex items-center gap-3 border-b-4 px-4 py-3 ${dark ? 'border-zinc-500' : 'border-zinc-900'}`}>
          <Search size={16} className={subColor} />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Type a command or search..."
            className={`flex-1 bg-transparent text-sm outline-none font-mono ${textColor}`}
          />
          <span className={`text-[10px] font-mono uppercase tracking-widest ${subColor}`}>ESC</span>
        </div>

        <div className="max-h-80 overflow-y-auto">
          {results.length === 0 ? (
            <p className={`px-4 py-6 text-center text-xs font-mono ${subColor}`}>No matching commands.</p>
          ) : (
            results.map(route => (
              <button
                key={route.id}
                type="button"
                onClick={() => handleSelect(route.id)}
                className={`flex w-full items-center px-4 py-3 text-left text-sm font-mono border-b last:border-0 transition-colors ${textColor} ${rowHover} ${rowBorder}`}
              >
                {route.label}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
