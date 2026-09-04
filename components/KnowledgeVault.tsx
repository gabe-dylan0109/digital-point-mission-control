'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { fetchArmoryDocuments, type ArmoryDocumentRow } from '../app/actions/armory.actions';
import { DEPARTMENT_LABELS, toDepartmentSlug } from '../lib/data';
import { Search, FileText, ShieldAlert, Loader2 } from 'lucide-react';

interface KnowledgeVaultProps {
  dark: boolean;
}

/**
 * AUDIENCE TAGS replace the old "Tier N Clearance" pills.
 *
 * The clearance badge leaked the classification lattice into the UI — it told
 * an operator a document existed at a tier they could not reach, and said
 * nothing about who the document was FOR. The audience tag answers the
 * question a reader actually has: is this mine, or is it everyone's?
 *
 * Clearance is still enforced — by RLS (get_user_tier() <= minimum_tier) —
 * it is simply no longer advertised.
 */
function audienceTag(
  audience: 'global' | 'departmental' | undefined,
  department: string
): { label: string; className: string } {
  if (audience === 'global') {
    return {
      label: 'Global',
      className: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400',
    };
  }
  // Default to departmental: matches the column's own DEFAULT, so a row
  // fetched before the migration reads as restricted rather than public.
  return {
    label: `Internal: ${deptLabel(department)}`,
    className: 'border-cyan-500/50 bg-cyan-500/10 text-cyan-400',
  };
}

/**
 * Presentation-only. armory_documents.department is normalized to canonical
 * slugs by migration 20260807170000_normalize_armory_departments.sql, so the
 * raw stored value is now 'executive-ops', not 'Executive Operations'.
 * Grouping and filtering below still key off that raw slug — it is the stable
 * identity — but nothing user-facing may render it directly.
 *
 * Falls back to the raw value rather than 'Unassigned' when a department is
 * outside the union: a stray label is then visible in the UI as itself, which
 * is how it gets noticed and fixed, instead of being silently absorbed into a
 * bucket that looks deliberate.
 */
function deptLabel(department: string): string {
  const slug = toDepartmentSlug(department);
  return slug === 'unassigned' && department.trim() !== ''
    ? department
    : DEPARTMENT_LABELS[slug];
}

const OPERATOR_USER_MANUAL_TITLE = 'Command Center — Operator User Manual';

/** Presentation remap: the operator manual is a Comms & PR document. */
function vaultDepartment(doc: Pick<ArmoryDocumentRow, 'title' | 'department'>): string {
  if (doc.title === OPERATOR_USER_MANUAL_TITLE) return 'comms';
  return doc.department;
}

function formatUpdated(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
}

/**
 * SOPContent — renders an SOP/document body as full Markdown.
 *
 * Replaces a hand-rolled "markdown-lite" parser that understood only fenced
 * code, "- " bullets, **bold**, and blank-line paragraphs. Anything else in a
 * real document — headings, tables, links, ordered or nested lists,
 * blockquotes, inline code — rendered as raw literal text with the syntax
 * characters showing. armory_documents.content holds genuine authored
 * Markdown, so that was a visible correctness problem, not a cosmetic one.
 *
 * NOTE ON THE API: react-markdown v10 REMOVED the `className` prop — it is on
 * the library's removed-options list and THROWS at runtime if passed. The
 * prose classes therefore go on a wrapping element, which is the supported
 * pattern and renders identically.
 *
 * Signature is unchanged ({ text, dark }) so both call sites — this file's
 * reader pane and TaskPanel's Linked SOP preview — keep working untouched.
 */
export function SOPContent({ text, dark }: { text: string; dark: boolean }) {
  return (
    <div
      className={[
        'prose prose-sm max-w-none',
        dark ? 'prose-invert' : '',
        // Humanist Depth: soft rounded code surfaces rather than hard-edged
        // blocks, comfortable heading rhythm, warm muted rules and quote bars.
        'prose-headings:font-bold prose-headings:tracking-tight',
        'prose-p:leading-relaxed',
        'prose-a:font-medium prose-a:underline-offset-2',
        'prose-pre:rounded-xl prose-pre:border prose-pre:text-xs',
        dark
          ? 'prose-pre:bg-black prose-pre:border-zinc-800 prose-code:text-zinc-200 prose-blockquote:border-l-zinc-700'
          : 'prose-pre:bg-zinc-100 prose-pre:border-zinc-300 prose-code:text-zinc-800 prose-blockquote:border-l-zinc-300',
        'prose-code:font-mono prose-code:text-[0.85em]',
        'prose-table:text-sm prose-th:font-semibold',
        'prose-hr:border-dashed',
      ].filter(Boolean).join(' ')}
    >
      <ReactMarkdown>{text}</ReactMarkdown>
    </div>
  );
}

export default function KnowledgeVault({ dark }: KnowledgeVaultProps) {
  const [documents, setDocuments] = useState<ArmoryDocumentRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [activeDepartment, setActiveDepartment] = useState<'All' | string>('All');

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

  const loadDocuments = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const result = await fetchArmoryDocuments();
      if ('error' in result) {
        setLoadError(result.error);
      } else {
        setDocuments(result);
      }
    } catch (err) {
      // DP-FIND-63 — masked.
      console.error('[KnowledgeVault] loadDocuments threw:', err);
      setLoadError('Documents could not be loaded. Please try again.');
    }
    setIsLoading(false);
  }, []);

  // Called directly from this Client Component, same pattern as
  // FinancialLedger.tsx's fetchFinancialOverview — no tier/clearance
  // filtering happens here or needs to: RLS's get_user_tier() <=
  // minimum_tier check already restricted what came back over the wire.
  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  // Departments present in the live result set replace the old fixed
  // Engineering/Security/Operations category tabs — that field doesn't
  // exist on this table (deliberately, per this table's own "strict schema"
  // spec), so the tab set is now derived from whatever data actually exists
  // rather than a hardcoded list that could silently drift from it.
  const departments = useMemo(() => {
    const set = new Set(documents.map(d => vaultDepartment(d)));
    return Array.from(set).sort();
  }, [documents]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter(d => {
      if (activeDepartment !== 'All' && vaultDepartment(d) !== activeDepartment) return false;
      if (q && !d.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [documents, activeDepartment, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, ArmoryDocumentRow[]>();
    for (const doc of filteredDocs) {
      const key = vaultDepartment(doc);
      const list = map.get(key) ?? [];
      list.push(doc);
      map.set(key, list);
    }
    return map;
  }, [filteredDocs]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedDoc = useMemo(
    () => filteredDocs.find(d => d.id === selectedId) ?? filteredDocs[0] ?? null,
    [filteredDocs, selectedId]
  );

  if (isLoading) {
    return (
      <div className={`flex-1 rounded-xl border p-16 flex flex-col items-center justify-center gap-3 ${t.reader}`}>
        <Loader2 size={24} className={`animate-spin ${t.sub}`} />
        <p className={`text-sm ${t.sub}`}>Loading Knowledge Vault…</p>
      </div>
    );
  }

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
            {['All', ...departments].map(dept => (
              <button
                key={dept}
                type="button"
                onClick={() => setActiveDepartment(dept)}
                className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide transition-colors ${
                  activeDepartment === dept
                    ? (dark ? 'bg-white text-black border-white' : 'bg-zinc-900 text-white border-zinc-900')
                    : `${t.sub} ${t.row} ${t.rowHover}`
                }`}
              >
                {dept === 'All' ? 'All' : deptLabel(dept)}
              </button>
            ))}
          </div>
        </div>

        {loadError && (
          <div className={`p-3 border-b text-xs font-medium text-rose-400 flex items-center justify-between gap-2 ${t.row}`}>
            <span>{loadError}</span>
            <button type="button" onClick={loadDocuments} className="shrink-0 font-bold uppercase tracking-wide hover:text-rose-300 transition-colors">
              Retry
            </button>
          </div>
        )}

        <div className={`flex-1 overflow-y-auto divide-y ${dark ? 'divide-zinc-800' : 'divide-zinc-400'}`}>
          {filteredDocs.length === 0 ? (
            <p className={`p-4 text-xs ${t.sub}`}>No documents available.</p>
          ) : (
            Array.from(grouped.entries()).map(([department, docs]) => (
              <div key={department}>
                <p className={`px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-widest ${t.sub}`}>{deptLabel(department)}</p>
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
              No documents available, or none visible at your clearance tier.
            </div>
          </div>
        ) : (
          <>
            <h2 className={`text-xl font-bold mb-3 ${t.text}`}>{selectedDoc.title}</h2>
            {/* No author badge — armory_documents has no author/created_by
                column (deliberately, per this table's own strict schema),
                unlike the mock SOPDocument shape this replaced. Showing a
                fabricated "Author: Unknown" for every document would be
                exactly the kind of fake-data-standing-in-for-real-data this
                rewrite exists to remove. */}
            <div className="flex flex-wrap items-center gap-2 mb-6">
              <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${t.row} ${t.sub}`}>
                Updated: {formatUpdated(selectedDoc.updated_at)}
              </span>
              {(() => {
                const tag = audienceTag(selectedDoc.audience, vaultDepartment(selectedDoc));
                return (
                  <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${tag.className}`}>
                    {tag.label}
                  </span>
                );
              })()}
            </div>
            <SOPContent text={selectedDoc.content} dark={dark} />
          </>
        )}
      </div>
    </div>
  );
}
