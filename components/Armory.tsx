'use client';

import {
  fetchArmoryAssets, createArmoryAsset, deleteArmoryAsset,
} from '../app/actions/armory.actions';
import type { ArmoryAsset } from '../lib/types';
import type { User } from '../lib/types';
import { Package, Pin, Key, Database, ExternalLink, X, BookOpen } from 'lucide-react';
import { useState, useEffect, useCallback } from 'react';
import KnowledgeVault from './KnowledgeVault';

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

const ICON_MAP = {
  pin: Pin,
  key: Key,
  database: Database,
  external: ExternalLink,
};

export default function Armory({ dark }: ArmoryProps) {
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
    const result = await createArmoryAsset({
      title: assetLabel,
      subtitle: assetMetadata,
    });
    if ('error' in result) {
      setAssetError(result.error);
    } else {
      // Form cleared only on confirmed success — a failed save keeps the
      // user's input so they can retry rather than silently losing it.
      setShowNewAsset(false);
      setAssetLabel('');
      setAssetMetadata('');
      await loadAssets();
    }
    setAssetBusy(false);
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
    sub: dark ? 'text-zinc-500' : 'text-zinc-400',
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
        <KnowledgeVault dark={dark} />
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
          className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${dark ? 'border-zinc-700 text-zinc-200 hover:border-zinc-500 hover:text-white' : 'border-zinc-200 text-zinc-700 hover:border-zinc-400 hover:text-black'}`}
        >
          + New Asset
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {assets.map(asset => {
          const Icon = ICON_MAP[asset.icon];
          return (
            <a
              key={asset.id}
              href={asset.url || '#'}
              target={asset.url ? '_blank' : undefined}
              rel={asset.url ? 'noopener noreferrer' : undefined}
              className={`rounded-xl border p-6 transition-colors cursor-pointer group relative ${t.card}`}
            >
              {asset.icon === 'external' && (
                <ExternalLink size={14} className={`absolute top-4 right-4 ${t.sub} opacity-0 group-hover:opacity-100 transition-opacity`} />
              )}
              {/* Delete lives inside an <a>, so the click must be stopped
                  from both navigating and bubbling to the card's href. */}
              <button
                type="button"
                onClick={e => { e.preventDefault(); e.stopPropagation(); handleDeleteAsset(asset.id); }}
                disabled={assetBusy}
                aria-label={`Delete ${asset.title || 'asset'}`}
                className={`absolute bottom-4 right-4 ${t.sub} hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-30`}
              >
                <X size={14} />
              </button>
              <div className="flex items-start gap-3">
                <Icon size={16} className={t.sub} />
                <div>
                  <p className={`font-semibold mb-1 ${t.text}`}>{asset.title}</p>
                  <p className={`text-sm ${t.sub}`}>{asset.subtitle}</p>
                </div>
              </div>
            </a>
          );
        })}
      </div>

      {isLoadingAssets && (
        <p className={`text-sm mt-4 ${t.sub}`}>Loading assets…</p>
      )}
      {!isLoadingAssets && assets.length === 0 && (
        <p className={`text-sm mt-4 ${t.sub}`}>No shared assets yet.</p>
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
                className={`rounded-full p-2 transition-colors ${dark ? 'text-zinc-400 hover:bg-white/5 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}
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

              <div className={`rounded-3xl border-dashed border-2 p-8 text-center ${dark ? 'border-zinc-700 bg-bgDropzone text-zinc-400' : 'border-zinc-300 bg-zinc-50 text-zinc-500'}`}>
                <div className="mx-auto mb-3 h-10 w-10 rounded-full border border-zinc-500 grid place-items-center">
                  <Package size={18} className={dark ? 'text-zinc-400' : 'text-zinc-500'} />
                </div>
                <p className="font-semibold mb-1 text-sm">Drag & drop files here</p>
                <p className="text-xs">or click to browse</p>
              </div>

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
                {assetBusy ? 'Saving…' : 'Add Asset'}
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
