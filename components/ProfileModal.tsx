'use client';

import { useState } from 'react';
import type { User } from '../lib/types';
import { selectDirectory } from '../lib/data';
import { X } from 'lucide-react';

interface ProfileModalProps {
  user: User;
  dark: boolean;
  onClose: () => void;
  onUpdate: (user: User) => void;
}

export default function ProfileModal({ user, dark, onClose, onUpdate }: ProfileModalProps) {
  const [activeTab, setActiveTab]         = useState<'profile' | 'directory'>('profile');
  const [passwordFields, setPasswordFields] = useState({ current: '', next: '' });

  // Lightbox state — toggled by clicking the profile avatar
  const [showLightbox, setShowLightbox]   = useState(false);

  const directory      = selectDirectory(user);
  const canViewDirectory = directory !== null;

  const modal = dark ? 'bg-bgPanel border-zinc-700' : 'bg-white border-zinc-200';
  const input = dark ? 'bg-bgInput border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900';
  const label = dark ? 'text-zinc-500' : 'text-zinc-400';



  const handlePasswordChange = () => {
    setPasswordFields({ current: '', next: '' });
  };

  return (
    // Click-outside governor: the backdrop itself closes the modal;
    // stopPropagation on the panel below prevents clicks inside the modal
    // from bubbling up to this handler and closing it on every interaction.
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className={`w-full max-w-lg rounded-2xl border shadow-2xl max-h-[90vh] overflow-y-auto ${modal}`} onClick={e => e.stopPropagation()}>

        {/* ── Modal Header ──────────────────────────────────────────────────── */}
        <div className={`sticky top-0 z-10 flex items-center justify-between p-6 border-b ${dark ? 'bg-bgPanel border-zinc-800' : 'bg-white border-zinc-200'}`}>
          <h2 className={`text-sm font-bold tracking-[0.2em] uppercase ${dark ? 'text-white' : 'text-zinc-900'}`}>
            My Profile
          </h2>
          <button onClick={onClose} className={`${label} hover:text-white transition-colors`}>
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-6">

          {canViewDirectory && (
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === 'profile' ? 'directory' : 'profile')}
                className={`text-sm font-semibold uppercase tracking-[0.2em] py-2 border-b-2 transition-colors ${
                  activeTab === 'directory'
                    ? 'border-white text-white'
                    : 'border-transparent text-zinc-500 hover:text-white'
                }`}
              >
                Company Directory
              </button>
            </div>
          )}

          {/* ── Profile Tab ───────────────────────────────────────────────── */}
          {activeTab === 'profile' && (
            <>
              {/* ── Digital Business Card — Avatar + Read-only Identity Stack ── */}
              <div className="flex items-center gap-5">

                {/* Avatar — click to open lightbox */}
                <button
                  type="button"
                  onClick={() => setShowLightbox(true)}
                  title="View photo"
                  className="shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 transition-opacity hover:opacity-80"
                >
                  <img
                    src={user.avatarUrl ?? `/headshots/${user.name}.png`}
                    alt={user.name}
                    className="w-20 h-20 rounded-full object-cover"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
                    }}
                  />
                </button>

                {/* Identity stack — immutable display, not form inputs */}
                <div className="flex flex-col gap-1 min-w-0">
                  {/* Falls back to email only if `name` is ever empty — in
                      practice app/page.tsx's profile mapping already
                      guarantees a non-empty name (profile.full_name ||
                      user.email || 'Unknown User'), so this rarely if ever
                      engages, but it's a real, type-safe safeguard using
                      this app's actual User fields (name/email) rather
                      than a field that doesn't exist on the User this
                      component receives (`full_name` is public.profiles'
                      real column, verified directly against the live
                      schema, but app/page.tsx already maps it onto
                      User.name before it ever reaches this component —
                      `full_name` itself is never a prop here). */}
                  <div className={`text-xl font-bold leading-tight truncate ${dark ? 'text-white' : 'text-zinc-900'}`}>
                    {user.name || user.email}
                  </div>
                  <div className={`text-sm leading-snug ${dark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {user.role}
                  </div>
                  {/* Minimalist Department Indicator */}
                  <div className="mt-1.5 flex items-center gap-2 text-xs font-medium tracking-wide text-zinc-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                    <span>{user.department} Department</span>
                  </div>
                </div>

              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                    System Email
                  </label>
                  <div className={`text-sm border-b pb-2 ${dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200'}`}>
                    {user.email}
                  </div>
                </div>
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                    Emergency Contact
                  </label>
                  <input
                    value={user.emergencyContact || ''}
                    onChange={e => onUpdate({ ...user, emergencyContact: e.target.value })}
                    className={`w-full border-b pb-2 text-sm outline-none bg-transparent ${dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200'}`}
                  />
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                    Current Password
                  </label>
                  <input
                    type="password"
                    value={passwordFields.current}
                    onChange={e => setPasswordFields(prev => ({ ...prev, current: e.target.value }))}
                    disabled
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-not-allowed ${input}`}
                  />
                </div>
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                    New Password
                  </label>
                  <input
                    type="password"
                    value={passwordFields.next}
                    onChange={e => setPasswordFields(prev => ({ ...prev, next: e.target.value }))}
                    disabled
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none cursor-not-allowed ${input}`}
                  />
                </div>
                <button
                  type="button"
                  onClick={handlePasswordChange}
                  className="w-full rounded-2xl bg-white text-black py-3 text-sm font-semibold uppercase tracking-wide hover:bg-zinc-200 transition-colors"
                >
                  Update Password
                </button>
              </div>
            </>
          )}

          {/* ── Directory Tab ─────────────────────────────────────────────── */}
          {activeTab === 'directory' && directory && directory.length === 0 && (
            <div className={`rounded-2xl border p-6 text-center text-sm ${dark ? 'border-zinc-800 text-zinc-400' : 'border-zinc-200 text-zinc-500'}`}>
              No directory entries yet.
            </div>
          )}

          {activeTab === 'directory' && directory && directory.length > 0 && (
            <div className="space-y-4">
              {directory.map(directoryUser => (
                <div key={directoryUser.id} className={`rounded-2xl border p-4 ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                  <div className="flex items-center gap-4 mb-3">
                    <img
                      src={directoryUser.avatarUrl ?? `/headshots/${directoryUser.name}.png`}
                      alt={directoryUser.name}
                      className="rounded-full object-cover h-12 w-12"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
                      }}
                    />
                    <div>
                      <div className={`text-sm font-semibold ${dark ? 'text-white' : 'text-zinc-900'}`}>
                        {directoryUser.name}
                      </div>
                      <div className={`text-xs uppercase tracking-[0.2em] ${dark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                        {directoryUser.role}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1.2fr_1fr] gap-4">
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                        Department
                      </label>
                      <div className={`text-sm border-b pb-2 capitalize ${dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200'}`}>
                        {directoryUser.department}
                      </div>
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                        System Email
                      </label>
                      <div className={`text-sm border-b pb-2 ${dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200'}`}>
                        {directoryUser.email}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'directory' && !canViewDirectory && (
            <div className={`rounded-2xl border p-6 text-center text-sm ${dark ? 'border-zinc-800 text-zinc-400' : 'border-zinc-200 text-zinc-500'}`}>
              Only Executive Directors may view the company directory.
            </div>
          )}

        </div>
      </div>

      {/* ── Avatar Lightbox ───────────────────────────────────────────────────
          Clicking outside or the × button dismisses the lightbox.           */}
      {showLightbox && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-md flex items-center justify-center"
          onClick={e => {
            // Without stopping propagation here, this click would also
            // bubble up to the ProfileModal backdrop's own onClick={onClose}
            // below it in the tree (the lightbox is a sibling of the modal
            // panel, not nested inside it) and close the whole profile
            // modal along with the lightbox.
            e.stopPropagation();
            setShowLightbox(false);
          }}
        >
          <div
            className="relative animate-in fade-in zoom-in-95 duration-200"
            onClick={e => e.stopPropagation()}
          >
            <img
              src={user.avatarUrl ?? `/headshots/${user.name}.png`}
              alt={user.name}
              className="w-64 h-64 rounded-full object-cover shadow-2xl ring-1 ring-white/20"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
              }}
            />
            <button
              onClick={() => setShowLightbox(false)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-zinc-900 border border-zinc-700 flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
              aria-label="Close lightbox"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
