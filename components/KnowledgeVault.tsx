'use client';

import { useMemo, useState } from 'react';
import type { User } from '../lib/types';
import { USERS, SOP_DOCUMENTS, selectVisibleSOPDocuments, type SOPDocument } from '../lib/data';
import { Search, FileText, ShieldAlert } from 'lucide-react';

interface KnowledgeVaultProps {
  currentUser?: User;
  dark: boolean;
}

const TIER_BADGE: Record<SOPDocument['clearanceTier'], string> = {
  'Tier 1': 'border-red-500/60 text-red-500',
  'Tier 2': 'border-amber-500/60 text-amber-500',
  'Tier 3': 'border-emerald-500/60 text-emerald-500',
};

/** Inline **bold** parsing only — the one inline style this wiki supports. */
function InlineText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('**') && part.endsWith('**')
          ? <strong key={i} className="font-bold">{part.slice(2, -2)}</strong>
          : <span key={i}>{part}</span>
      )}
    </>
  );
}

/**
 * Minimal markdown-lite renderer for SOP bodies: ```fenced``` code blocks,
 * blank-line-separated paragraphs, "- " list items, **bold** inline. No
 * external markdown library — kept dependency-free and predictable for a
 * small, fully-authored mock content set.
 */
export function SOPContent({ text, dark }: { text: string; dark: boolean }) {
  const blocks = useMemo(() => {
    const segments = text.split(/```/);
    return segments.map((segment, i) => {
      const isCode = i % 2 === 1;
      if (isCode) return { type: 'code' as const, text: segment.trim() };
      return { type: 'prose' as const, text: segment.trim() };
    }).filter(b => b.text.length > 0);
  }, [text]);

  return (
    <div className="space-y-4">
      {blocks.map((block, i) => {
        if (block.type === 'code') {
          return (
            <pre
              key={i}
              className={`rounded-xl border p-4 overflow-x-auto text-xs font-mono ${dark ? 'bg-black border-zinc-800 text-zinc-200' : 'bg-zinc-300 border-zinc-400 text-zinc-900'}`}
            >
              {block.text}
            </pre>
          );
        }
        const paragraphs = block.text.split(/\n\s*\n/);
        return (
          <div key={i} className="space-y-3">
            {paragraphs.map((para, j) => {
              const lines = para.split('\n').map(l => l.trim()).filter(Boolean);
              const isList = lines.length > 0 && lines.every(l => l.startsWith('- '));
              if (isList) {
                return (
                  <ul key={j} className="list-disc pl-5 space-y-1 text-sm leading-relaxed">
                    {lines.map((l, k) => (
                      <li key={k}><InlineText text={l.slice(2)} /></li>
                    ))}
                  </ul>
                );
              }
              return (
                <p key={j} className="text-sm leading-relaxed">
                  <InlineText text={lines.join(' ')} />
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export default function KnowledgeVault({ currentUser, dark }: KnowledgeVaultProps) {
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<'All' | SOPDocument['category']>('All');

  const t = {
    index: dark ? 'bg-bgPanel border-zinc-800' : 'bg-bgOffWhite border-zinc-400',
    reader: dark ? 'bg-bgPanel border-zinc-800' : 'bg-bgOffWhite border-zinc-400',
    row: dark ? 'border-zinc-800' : 'border-zinc-400',
    rowActive: dark ? 'bg-zinc-800' : 'bg-zinc-400',
    rowHover: dark ? 'hover:bg-zinc-800/60' : 'hover:bg-zinc-300',
    text: dark ? 'text-white' : 'text-zinc-900',
    sub: dark ? 'text-zinc-500' : 'text-zinc-600',
    input: dark ? 'bg-bgInput border-zinc-800 text-white' : 'bg-zinc-300 border-zinc-400 text-zinc-900',
  };

  const visibleDocs = useMemo(
    () => selectVisibleSOPDocuments(currentUser, SOP_DOCUMENTS),
    [currentUser]
  );

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleDocs.filter(d => {
      if (activeCategory !== 'All' && d.category !== activeCategory) return false;
      if (q && !d.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [visibleDocs, activeCategory, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, SOPDocument[]>();
    for (const doc of filteredDocs) {
      const list = map.get(doc.category) ?? [];
      list.push(doc);
      map.set(doc.category, list);
    }
    return map;
  }, [filteredDocs]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedDoc = useMemo(
    () => filteredDocs.find(d => d.id === selectedId) ?? filteredDocs[0] ?? null,
    [filteredDocs, selectedId]
  );
  const author = selectedDoc ? USERS.find(u => u.id === selectedDoc.author) : undefined;

  return (
    <div className="flex flex-col md:flex-row gap-4 flex-1 min-h-0">
      {/* ── Index (left) ─────────────────────────────────────────────── */}
      <div className={`md:w-72 shrink-0 rounded-xl border flex flex-col ${t.index}`}>
        <div className={`p-3 border-b space-y-2 ${t.row}`}>
          <div className={`relative`}>
            <Search size={14} className={`absolute left-3 top-1/2 -translate-y-1/2 ${t.sub}`} />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search SOPs..."
              className={`w-full rounded-lg border pl-8 pr-3 py-2 text-xs outline-none ${t.input}`}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['All', 'Engineering', 'Security', 'Operations'] as const).map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide transition-colors ${
                  activeCategory === cat
                    ? (dark ? 'bg-white text-black border-white' : 'bg-zinc-900 text-white border-zinc-900')
                    : `${t.sub} ${t.row} ${t.rowHover}`
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className={`flex-1 overflow-y-auto divide-y ${dark ? 'divide-zinc-800' : 'divide-zinc-400'}`}>
          {filteredDocs.length === 0 ? (
            <p className={`p-4 text-xs ${t.sub}`}>No SOPs match.</p>
          ) : (
            Array.from(grouped.entries()).map(([category, docs]) => (
              <div key={category}>
                <p className={`px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-widest ${t.sub}`}>{category}</p>
                {docs.map(doc => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => setSelectedId(doc.id)}
                    className={`w-full text-left px-3 py-2.5 flex items-start gap-2 transition-colors ${
                      selectedDoc?.id === doc.id ? t.rowActive : t.rowHover
                    }`}
                  >
                    <FileText size={14} className={`mt-0.5 shrink-0 ${t.sub}`} />
                    <span className={`text-xs font-medium leading-snug ${t.text}`}>{doc.title}</span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      </div>

      {/* ── Reader (right) ───────────────────────────────────────────── */}
      <div className={`flex-1 rounded-xl border p-6 overflow-y-auto ${t.reader}`}>
        {!selectedDoc ? (
          <div className={`h-full flex items-center justify-center text-sm ${t.sub}`}>
            <div className="flex items-center gap-2">
              <ShieldAlert size={16} />
              No SOP selected, or none visible at your clearance tier.
            </div>
          </div>
        ) : (
          <>
            <h2 className={`text-xl font-bold mb-3 ${t.text}`}>{selectedDoc.title}</h2>
            <div className="flex flex-wrap items-center gap-2 mb-6">
              <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${t.row} ${t.sub}`}>
                Author: {author?.name ?? 'Unknown'}
              </span>
              <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${t.row} ${t.sub}`}>
                Updated: {selectedDoc.lastUpdated}
              </span>
              <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${TIER_BADGE[selectedDoc.clearanceTier]}`}>
                {selectedDoc.clearanceTier} Clearance
              </span>
            </div>
            <SOPContent text={selectedDoc.content} dark={dark} />
          </>
        )}
      </div>
    </div>
  );
}
