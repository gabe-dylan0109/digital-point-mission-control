'use client';

import {
  fetchArmoryAssets, createArmoryAsset, deleteArmoryAsset,
} from '../app/actions/armory.actions';
import type { ArmoryAsset } from '../lib/types';
import type { User } from '../lib/types';
import { Package, Pin, Key, Database, ExternalLink, X, BookOpen, FileCheck2, Download, Loader2 } from 'lucide-react';
import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import dynamic from 'next/dynamic';
import { safeHref } from '../lib/safe-url';
import { ModuleSkeleton } from './skeletons';

const KnowledgeVault = dynamic(() => import('./KnowledgeVault'), {
  loading: () => <ModuleSkeleton variant="table" />,
});

interface ArmoryProps {
  dark: boolean;
  /**
   * Still accepted (DashboardShell.tsx passes it) but no longer forwarded
   * to KnowledgeVault — that component's clearance filtering moved
   * server-side (RLS's get_user_tier() <= minimum_tier, see
   * supabase/migrations/20260803145338_armory_assets.sql), so it no longer
   * needs currentUser at all. Kept in this interface rather than removed,
   * since removing it would ripple into DashboardShell.tsx's call site,
   * outside this task's file scope.
   */
  currentUser?: User;
}

type ArmoryTab = 'assets' | 'vault';

/** Mirrors ARMORY_MAX_FILE_BYTES in armory.actions.ts and file_size_limit on the bucket. */
const MAX_FILE_BYTES = 26214400; // 25 MiB

/**
 * Must match allowed_mime_types on armory_assets
 * (migration 20260808120000_hardening_wave_1.sql) and ARMORY_ALLOWED_MIME
 * in armory.actions.ts. Client-side only — the server and bucket re-check.
 */
const ALLOWED_MIME = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/csv',
  'application/zip', 'application/x-zip-compressed',
]);

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', csv: 'text/csv', zip: 'application/zip',
};

const MIME_REJECT =
  'That file type is not allowed. Upload a PDF, Office document, CSV, ZIP, or common image (PNG, JPEG, WebP, GIF).';

function resolveClientMime(file: File): string {
  const fromType = file.type.trim().toLowerCase();
  if (fromType) return fromType;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return EXT_TO_MIME[ext] ?? '';
}

const ICON_MAP = {
  pin: Pin,
  key: Key,
  database: Database,
  external: ExternalLink,
};

/**
 * Forces a save-to-disk instead of in-tab navigation.
 *
 * The HTML `download` attribute is IGNORED by every browser for cross-origin
 * URLs — a documented security restriction. Supabase Storage sits on a
 * different origin, so `<a download>` alone would simply open the file (or
 * navigate away from the app) rather than download it.
 *
 * Supabase honours a `download` query parameter on public AND signed URLs by
 * responding with `Content-Disposition: attachment`, which browsers do obey
 * cross-origin. The attribute is kept as well: it is what makes same-origin
 * and blob URLs behave, and it is harmless where ignored.
 *
 * External links (Figma, Notion) are returned untouched — appending a query
 * parameter to a third-party URL could break its own routing, and those are
 * pages to open, not files to save.
 */
function downloadHref(url: string): string {
  if (!/supabase\.(co|in)\//i.test(url)) return url;
  return url + (url.includes('?') ? '&' : '?') + 'download=';
}

export default function Armory({ dark }: ArmoryProps) {
  /**
   * DP-FIND-92 — forced download without leaving the ERP session.
   *
   * The plain `<a download>` was unreliable here for two reasons:
   *   1. `download` is IGNORED cross-origin, and Supabase Storage is a
   *      different origin — so the browser navigated to the file instead of
   *      saving it, tearing the operator out of the app mid-task.
   *   2. `target="_blank"` mitigated that only by opening a tab that then
   *      sat on a raw storage URL.
   *
   * Fetching to a Blob and handing the browser an object URL makes the
   * download SAME-ORIGIN from its point of view, so `download` is honoured
   * and no navigation occurs at all.
   *
   * CORS: Supabase Storage returns permissive CORS headers on signed URLs, so
   * the fetch succeeds. If a future asset host does not, the catch below
   * falls back to opening the link — degraded, but never a dead button.
   */
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const handleDownload = async (assetId: string, url: string, filename: string) => {
    setDownloadingId(assetId);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename || 'asset';
      document.body.appendChild(a);
      a.click();
      a.remove();

      // Released on the next tick — revoking synchronously can cancel the
      // download in some browsers before it has started reading the blob.
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      // Never a dead button: fall back to opening the asset rather than
      // failing silently.
      console.error('[Armory] blob download failed, falling back to open:', err);
      window.open(url, '_blank', 'noopener,noreferrer');
    } finally {
      setDownloadingId(null);
    }
  };

  const [armoryTab, setArmoryTab] = useState<ArmoryTab>('assets');
  // DB-backed mirror of public.armory_assets — populated only by
  // loadAssets(); every mutation goes through a Server Action first. This
  // replaces a useState seeded from the ARMORY_ASSETS mock array, where a
  // newly added asset lived purely in memory and vanished on refresh.
  const [assets, setAssets] = useState<ArmoryAsset[]>([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [assetBusy, setAssetBusy] = useState(false);

  const [showNewAsset, setShowNewAsset] = useState(false);
  const [assetLabel, setAssetLabel] = useState('');
  const [assetMetadata, setAssetMetadata] = useState('');
  // Replaces the non-functional drag-and-drop zone. createArmoryAsset already
  // accepts a `url` string and armory_assets already has the column — the
  // form was simply never passing the key, so every asset created here was
  // stored with url: null and its card rendered a dead href="#".
  const [assetUrl, setAssetUrl] = useState('');

  // ── Drag-and-drop upload state ────────────────────────────────────────────
  const [assetFile, setAssetFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const acceptFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setAssetError('File exceeds the 25 MB limit.');
      return;
    }
    if (!ALLOWED_MIME.has(resolveClientMime(file))) {
      setAssetError(MIME_REJECT);
      return;
    }
    setAssetError(null);
    setAssetFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    // Only the first file — armory_assets stores one url per row, so accepting
    // a multi-file drop would silently discard all but one.
    acceptFile(e.dataTransfer.files?.[0]);
  };

  const loadAssets = useCallback(async () => {
    const result = await fetchArmoryAssets();
    if ('error' in result) {
      setAssetError(result.error);
    } else {
      setAssetError(null);
      setAssets(result);
    }
    setIsLoadingAssets(false);
  }, []);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  const handleCreateAsset = async () => {
    if (!assetLabel.trim()) return;
    setAssetBusy(true);
    setAssetError(null);
    // FormData, not a plain object: a File cannot cross the Server Action
    // boundary inside a normal object, but Next.js serializes it natively
    // inside FormData. Keys here must match what createArmoryAsset reads.
    const payload = new FormData();
    payload.set('title', assetLabel);
    payload.set('subtitle', assetMetadata);
    // Both modes stay open. With a file, the server uploads it and stores the
    // resulting storage path; without one, the typed url is stored as-is, so an
    // asset that lives in Figma or Notion can still be registered.
    if (assetFile) {
      payload.set('file', assetFile);
      // File.type is often empty after the Server Action hop on Windows /
      // some browsers. Send the MIME the picker already knew so the server
      // can set Content-Type for the bucket allow-list.
      payload.set('fileMime', resolveClientMime(assetFile));
    } else {
      payload.set('url', assetUrl);
    }

    try {
      const result = await createArmoryAsset(payload);
      if ('error' in result) {
        setAssetError(result.error);
      } else {
        // Form cleared only on confirmed success — a failed save keeps the
        // user's input so they can retry rather than silently losing it.
        setShowNewAsset(false);
        setAssetLabel('');
        setAssetMetadata('');
        setAssetUrl('');
        setAssetFile(null);
        await loadAssets();
      }
    } catch (err) {
      console.error('[Armory] createArmoryAsset threw:', err);
      const message = err instanceof Error ? err.message : '';
      setAssetError(
        /body exceeded|too large|413/i.test(message)
          ? 'File is too large to upload. Maximum is 25 MB.'
          : 'The asset could not be saved. Please try again.'
      );
    } finally {
      setAssetBusy(false);
    }
  };

  const handleDeleteAsset = async (id: string) => {
    setAssetBusy(true);
    setAssetError(null);
    const result = await deleteArmoryAsset(id);
    if ('error' in result) setAssetError(result.error);
    else await loadAssets();
    setAssetBusy(false);
  };

  const t = {
    bg: dark ? 'bg-bgApp text-zinc-300' : 'bg-zinc-50 text-zinc-600',
    card: dark ? 'bg-bgPanel border-zinc-800 hover:border-zinc-600' : 'bg-white border-zinc-200 hover:border-zinc-300',
    text: dark ? 'text-white' : 'text-zinc-900',
    sub: dark ? 'text-zinc-500' : 'text-zinc-600',
  };

  return (
    <div className={`flex-1 overflow-y-auto p-8 flex flex-col ${t.bg}`}>
      <h1 className={`text-3xl font-bold tracking-tight mb-6 ${t.text}`}>The Armory</h1>

      {/* Sub-tab navigation — Shared Assets vs Knowledge Vault */}
      <div className={`flex items-center gap-1 mb-6 border-b ${dark ? 'border-zinc-800' : 'border-zinc-400'}`}>
        <button
          type="button"
          onClick={() => setArmoryTab('assets')}
          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold uppercase tracking-wide border-b-2 -mb-px transition-colors duration-150 ${
            armoryTab === 'assets'
              ? (dark ? 'border-white text-white' : 'border-zinc-900 text-zinc-900')
              : `border-transparent ${t.sub} ${dark ? 'hover:text-zinc-300' : 'hover:text-zinc-900'}`
          }`}
        >
          <Package size={13} /> Shared Assets
        </button>
        <button
          type="button"
          onClick={() => setArmoryTab('vault')}
          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold uppercase tracking-wide border-b-2 -mb-px transition-colors duration-150 ${
            armoryTab === 'vault'
              ? (dark ? 'border-white text-white' : 'border-zinc-900 text-zinc-900')
              : `border-transparent ${t.sub} ${dark ? 'hover:text-zinc-300' : 'hover:text-zinc-900'}`
          }`}
        >
          <BookOpen size={13} /> Knowledge Vault
        </button>
      </div>

      {armoryTab === 'vault' ? (
        <Suspense fallback={<ModuleSkeleton variant="table" />}>
          <KnowledgeVault dark={dark} />
        </Suspense>
      ) : (
      <>
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Package size={20} className={t.sub} />
          <div>
            <p className={`font-semibold ${t.text}`}>The Armory</p>
            <p className={`text-sm ${t.sub}`}>Shared asset repository — libraries, guidelines and sealed credentials.</p>
          </div>
        </div>
        <button
          onClick={() => setShowNewAsset(true)}
          className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${dark ? 'border-zinc-700 text-zinc-200 hover:border-zinc-500 hover:text-slate-900 dark:hover:text-white' : 'border-zinc-200 text-zinc-700 hover:border-zinc-400 hover:text-black'}`}
        >
          + New Asset
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {assets.map(asset => {
          const Icon = ICON_MAP[asset.icon];
          return (
            // The card was an <a> wrapping the whole tile. A download link
            // cannot live inside it — nested anchors are invalid HTML and
            // browsers resolve them unpredictably. The card is now a <div>,
            // with the title as the "open" link and Download as its own
            // anchor, so both actions are real, focusable elements.
            <div
              key={asset.id}
              className={`rounded-xl border p-6 shadow-sm transition-colors group relative flex flex-col ${t.card}`}
            >
              <button
                type="button"
                onClick={() => handleDeleteAsset(asset.id)}
                disabled={assetBusy}
                aria-label={`Delete ${asset.title || 'asset'}`}
                className={`absolute top-4 right-4 ${t.sub} hover:text-red-400 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity disabled:opacity-30`}
              >
                <X size={14} />
              </button>

              <div className="flex items-start gap-3 pr-6">
                <Icon size={16} className={`${t.sub} shrink-0 mt-0.5`} />
                <div className="min-w-0">
                  {safeHref(asset.url) ? (
                    <a
                      href={safeHref(asset.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`font-semibold mb-1 block truncate hover:underline underline-offset-2 ${t.text}`}
                    >
                      {asset.title}
                    </a>
                  ) : (
                    <p className={`font-semibold mb-1 truncate ${t.text}`}>{asset.title}</p>
                  )}
                  <p className={`text-sm ${t.sub} break-words`}>{asset.subtitle}</p>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-current/10 flex items-center gap-2">
                {safeHref(asset.url) ? (
                  <button
                    type="button"
                    onClick={() => handleDownload(
                      asset.id,
                      downloadHref(safeHref(asset.url)!),
                      asset.title || 'asset'
                    )}
                    disabled={downloadingId === asset.id}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${dark ? 'border-zinc-700 text-zinc-200 hover:border-zinc-500 hover:text-slate-900 dark:hover:text-white' : 'border-zinc-300 text-zinc-700 hover:border-zinc-500 hover:text-black'}`}
                  >
                    <Download size={13} />
                    {downloadingId === asset.id ? 'Downloading…' : 'Download'}
                  </button>
                ) : (
                  // No link to download. Stated, rather than rendering a
                  // Download button that would resolve to href="#".
                  <span className={`text-xs ${t.sub}`}>No file or link attached.</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* iPad-optimised states. Both were single unstyled <p> tags flush-left
          under the grid — on a 1024px tablet that reads as a stray caption
          rather than the view's state. p-12/py-16 and centre-alignment give
          them the presence the surface deserves at that size. */}
      {isLoadingAssets && (
        <div className="flex flex-col items-center justify-center gap-4 p-12 py-16">
          <Loader2 size={28} className="animate-spin text-cyan-500" aria-hidden="true" />
          <p className={`text-sm font-medium ${t.sub}`} role="status">Loading assets…</p>
        </div>
      )}
      {!isLoadingAssets && assets.length === 0 && (
        <div className={`mt-4 flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-12 py-16 text-center ${dark ? 'border-zinc-800' : 'border-zinc-300'}`}>
          <Package size={30} className={t.sub} aria-hidden="true" />
          <p className={`text-base font-semibold ${t.text}`}>No shared assets yet</p>
          <p className={`max-w-sm text-sm ${t.sub}`}>
            Upload a document or link a resource to make it available to your department.
          </p>
        </div>
      )}
      {assetError && (
        <p className="text-sm mt-4 font-medium text-rose-400">{assetError}</p>
      )}

      {showNewAsset && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className={`w-full max-w-md rounded-3xl border p-6 ${dark ? 'bg-bgModal border-zinc-800' : 'bg-white border-zinc-200'}`}>
            <div className="flex items-start justify-between gap-4 mb-6">
              <div>
                <h2 className={`text-xl font-semibold ${t.text}`}>Add Armory Asset</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowNewAsset(false)}
                className={`rounded-full p-2 transition-colors ${dark ? 'text-zinc-400 hover:bg-white/5 hover:text-slate-900 dark:hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-5">
              <div>
                <label className={`block text-xs font-semibold mb-2 ${t.sub}`}>Label</label>
                <input
                  value={assetLabel}
                  onChange={e => setAssetLabel(e.target.value)}
                  placeholder="Enter asset label"
                  className={`w-full rounded-3xl border px-4 py-3 text-sm outline-none ${dark ? 'bg-bgPanel border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900'}`}
                />
              </div>

              {/* Drag-and-drop upload — now genuinely wired: the drop handler
                  captures a real File, it travels to the Server Action inside
                  FormData, and lands in the armory_assets Storage bucket. The
                  hidden <input type="file"> is the keyboard/click fallback, so
                  the zone is not drag-only (drag-and-drop is inaccessible to
                  keyboard users on its own). */}
              <div>
                <label className={`block text-xs font-semibold mb-2 ${t.sub}`}>File</label>
                <div
                  onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  aria-label="Upload asset file"
                  className={`rounded-3xl border-dashed border-2 p-8 text-center cursor-pointer transition-colors ${
                    isDragging
                      ? 'border-blue-500 bg-blue-500/10 text-cyan-400'
                      : assetFile
                        ? 'border-emerald-500/60 ' + (dark ? 'bg-emerald-500/5 text-zinc-300' : 'bg-emerald-50 text-zinc-600')
                        : (dark ? 'border-zinc-700 bg-bgDropzone text-zinc-400' : 'border-zinc-300 bg-zinc-50 text-zinc-500')
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/png,image/jpeg,image/webp,image/gif,text/plain,text/csv,application/zip"
                    onChange={e => acceptFile(e.target.files?.[0])}
                    disabled={assetBusy}
                    className="hidden"
                  />
                  <div className="mx-auto mb-3 h-10 w-10 rounded-full border border-current grid place-items-center">
                    {assetFile ? <FileCheck2 size={18} /> : <Package size={18} />}
                  </div>
                  {assetFile ? (
                    <>
                      <p className="font-semibold mb-1 text-sm break-all">{assetFile.name}</p>
                      <p className="text-xs">{(assetFile.size / 1024 / 1024).toFixed(2)} MB — click to replace</p>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold mb-1 text-sm">Drag &amp; drop a file here</p>
                      <p className="text-xs">or click to browse — 25 MB maximum</p>
                    </>
                  )}
                </div>
                {assetFile && (
                  <button
                    type="button"
                    onClick={() => setAssetFile(null)}
                    disabled={assetBusy}
                    className={`mt-2 text-xs font-medium underline disabled:opacity-40 ${t.sub}`}
                  >
                    Remove file
                  </button>
                )}
              </div>

              {/* URL is only meaningful without a file — with one, the stored
                  url IS the uploaded object's public URL, so leaving this
                  editable would imply a choice the server does not offer. */}
              {!assetFile && (
                <div>
                  <label className={`block text-xs font-semibold mb-2 ${t.sub}`}>Asset URL</label>
                  <input
                    type="url"
                    value={assetUrl}
                    onChange={e => setAssetUrl(e.target.value)}
                    placeholder="https://..."
                    className={`w-full rounded-3xl border px-4 py-3 text-sm outline-none ${dark ? 'bg-bgPanel border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900'}`}
                  />
                  <p className={`mt-1.5 text-xs ${t.sub}`}>
                    For assets hosted elsewhere. Optional — or drop a file above to host it here.
                  </p>
                </div>
              )}

              <div>
                <label className={`block text-xs font-semibold mb-2 ${t.sub}`}>Metadata</label>
                <input
                  value={assetMetadata}
                  onChange={e => setAssetMetadata(e.target.value)}
                  placeholder="Add tags or notes"
                  className={`w-full rounded-3xl border px-4 py-3 text-sm outline-none ${dark ? 'bg-bgPanel border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900'}`}
                />
              </div>

              <button
                type="button"
                onClick={handleCreateAsset}
                disabled={assetBusy || !assetLabel.trim()}
                className={`w-full rounded-3xl py-3 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${dark ? 'bg-zinc-900 text-white hover:bg-zinc-800' : 'bg-zinc-100 text-black hover:bg-zinc-200'}`}
              >
                {/* The two busy states are distinguished deliberately: a binary
                    upload can take many seconds, and "Saving…" on a stalled
                    25 MB transfer reads as a hang. */}
                {assetBusy
                  ? (assetFile ? 'Uploading to secure vault…' : 'Saving…')
                  : 'Add Asset'}
              </button>
              {assetError && (
                <p className="text-xs font-medium text-rose-400">{assetError}</p>
              )}
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}
