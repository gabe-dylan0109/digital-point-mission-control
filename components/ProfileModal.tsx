'use client';

import { useState, useMemo, useRef, useEffect } from 'react';
import Image from 'next/image';
import { createBrowserClient } from '@supabase/ssr';
import type { User } from '../lib/types';
import { isExecutive } from '../lib/data';
import { updateProfile, fetchDirectory, type DirectoryRow } from '../app/actions/profile.actions';
import { getSignedAvatarUrls } from '../app/actions/armory.actions';
import { X, Loader2, Upload } from 'lucide-react';

interface ProfileModalProps {
  user: User;
  dark: boolean;
  onClose: () => void;
  onUpdate: (user: User) => void;
}

/**
 * next/image with a state-driven error fallback. The old raw <img> tags used
 * `onError` to reassign `e.currentTarget.src` to a transparent 1px GIF —
 * that mutation pattern doesn't work with next/image, which owns its own
 * src/srcset internally. Swapping to a rendered initials chip on error is
 * both compatible and better UX than an invisible pixel.
 *
 * Every avatar src in this app currently resolves to a LOCAL /headshots/*
 * path (app/page.tsx sets currentUser.avatarUrl to undefined, and the
 * remaining seed users use local paths), so no next.config.mjs
 * images.remotePatterns entry is needed today. That changes the moment
 * avatars are served from Supabase Storage — see the chat summary.
 */
function Avatar({
  src,
  alt,
  size,
  initials,
  className = '',
}: {
  src: string;
  alt: string;
  size: number;
  initials: string;
  className?: string;
}) {
  const [errored, setErrored] = useState(false);

  if (errored) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-full bg-zinc-800 text-zinc-300 grid place-items-center font-bold shrink-0 ${className}`}
      >
        {initials}
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      onError={() => setErrored(true)}
      className={`rounded-full object-cover ${className}`}
    />
  );
}

/**
 * Avatar upload ceiling — 50 MiB. Must equal file_size_limit on the `avatars`
 * bucket (migration 20260807210000_secure_armory_expand_avatars.sql).
 */
const AVATAR_MAX_BYTES = 52428800;

/**
 * Must match allowed_mime_types on the `avatars` bucket
 * (migration 20260808120000_hardening_wave_1.sql). SVG is excluded
 * deliberately — see the check in handleAvatarSelect.
 */
const AVATAR_ALLOWED_MIME = ['image/png', 'image/jpeg', 'image/webp'];

function deriveInitials(name: string): string {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');
  return initials || '??';
}

export default function ProfileModal({ user, dark, onClose, onUpdate }: ProfileModalProps) {
  const [activeTab, setActiveTab]         = useState<'profile' | 'directory'>('profile');

  // Lightbox state — toggled by clicking the profile avatar
  const [showLightbox, setShowLightbox]   = useState(false);

  // ── Display name (public.profiles.full_name) ──────────────────────────
  // Seeded from the live currentUser this modal already receives as a prop
  // — app/page.tsx resolved it server-side from the real profiles row, so
  // no separate client-side fetch-on-mount is needed to "default to the
  // user's actual data"; it already is that data.
  const [displayName, setDisplayName] = useState(user.name);
  const [emergencyContact, setEmergencyContact] = useState(user.emergencyContact ?? '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);

  // ── Avatar (Supabase Storage `avatars` bucket) ────────────────────────
  // Holds the pending public URL after a successful upload. It is not
  // persisted until "Save Profile" runs — so an upload followed by closing
  // the modal changes nothing on the profile row (the orphaned object stays
  // in the bucket, overwritten on the next upload since the path is stable).
  // avatarUrl is the DISPLAY value (a short-lived signed URL, or a local
  // /headshots fallback). avatarPath is the PERSISTED value — the storage
  // path. They are deliberately separate: signing produces a URL that expires,
  // so writing it to profiles.avatar_url would rot within the hour.
  // avatarPath stays null until an upload happens this session, which is also
  // what lets the save omit the column entirely and leave it unchanged.
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatarUrl ?? null);
  const [avatarPath, setAvatarPath] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Password change (Supabase Auth) ───────────────────────────────────
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordChanged, setPasswordChanged] = useState(false);

  // Browser-side client, used only for auth.updateUser() — the password
  // change is an Auth operation against the caller's own live session, so
  // it belongs on the browser SDK rather than a Server Action. Same
  // construction DashboardShell.tsx already uses for signOut().
  const supabase = useMemo(
    () => createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    ),
    []
  );

  // DP-FIND-84 — live directory, replacing selectDirectory()'s stub (which
  // returned a literal [] for executives, so the tab was permanently empty).
  // Visibility is decided by RLS on public.profiles, not here.
  const [directory, setDirectory] = useState<DirectoryRow[] | null>(null);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const canViewDirectory = isExecutive(user);

  useEffect(() => {
    if (!canViewDirectory) return;
    let cancelled = false;
    fetchDirectory()
      .then(result => {
        if (cancelled) return;
        if ('error' in result) { setDirectoryError(result.error); setDirectory([]); }
        else { setDirectoryError(null); setDirectory(result); }
      })
      .catch(err => {
        if (cancelled) return;
        console.error('[ProfileModal] fetchDirectory threw:', err);
        setDirectoryError('The directory could not be loaded.');
        setDirectory([]);
      });
    return () => { cancelled = true; };
  }, [canViewDirectory]);

  const modal = dark ? 'bg-bgPanel border-zinc-700' : 'bg-white border-zinc-200';
  const input = dark ? 'bg-bgInput border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900';
  const label = dark ? 'text-zinc-500' : 'text-zinc-600';

  const handleAvatarSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    // Clear the input's value immediately (the File reference above is
    // already captured, so this is safe). Without it, <input type="file">
    // only fires onChange when the selection CHANGES — so picking the same
    // file again after a rejection ("too large", "not an image") or a failed
    // upload would silently do nothing, leaving the user clicking with no
    // feedback and no way to retry short of picking a different file.
    inputEl.value = '';

    setAvatarError(null);
    setProfileSaved(false);

    // DP-FIND-46: an exact allow-list, not `startsWith('image/')`. That prefix
    // check admitted image/svg+xml — an XML document that can carry <script>,
    // i.e. a stored-XSS payload served from a trusted origin. Matches
    // allowed_mime_types on the bucket, which is the real enforcement point.
    if (!AVATAR_ALLOWED_MIME.includes(file.type)) {
      setAvatarError('Please choose a PNG, JPEG, or WebP image.');
      return;
    }
    // 50 MB, matching file_size_limit on the `avatars` bucket as set by
    // migration 20260807210000_secure_armory_expand_avatars.sql. Raised from
    // 2 MB so headshots can be uploaded uncompressed at full resolution.
    //
    // This check exists for fast, readable feedback — it is NOT the
    // enforcement point. The bucket re-checks server-side, so a client that
    // bypassed this still cannot exceed the ceiling. The two values must be
    // kept in step: a client cap ABOVE the bucket's would let a user wait out
    // a long upload only to receive an opaque 413 at the end.
    if (file.size > AVATAR_MAX_BYTES) {
      setAvatarError('Image must be 50MB or smaller.');
      return;
    }

    setIsUploadingAvatar(true);

    // Path is <uid>/avatar.<ext> — the leading folder must equal auth.uid()
    // to satisfy the storage RLS policies in migration
    // 20260806124838_profile_avatar_contact.sql.
    //
    // Extension is derived from the file's MIME type, not its filename.
    // Filename extensions are attacker/user-controlled and frequently wrong
    // (a .jpeg that is really a PNG, or "photo" with no extension at all);
    // file.type is what the browser actually sniffed, and it is the same
    // value passed as contentType below, so path and stored metadata can
    // never disagree. It also collapses the .jpg/.jpeg spelling variants
    // that would otherwise produce two distinct objects for one user.
    //
    // Upsert on a stable path means re-uploading the SAME image type
    // overwrites in place. Switching type (PNG then JPEG) does leave the
    // previous object behind — harmless storage residue, not a correctness
    // or access issue, since profiles.avatar_url only ever points at the
    // most recent one.
    const MIME_EXT: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/gif': 'gif',
      'image/avif': 'avif',
    };
    const ext = MIME_EXT[file.type] ?? 'png';
    const path = `${user.id}/avatar.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, file, { upsert: true, contentType: file.type });

    if (uploadError) {
      setIsUploadingAvatar(false);
      setAvatarError(uploadError.message);
      return;
    }

    // DP-FIND-46: the avatars bucket is PRIVATE, so getPublicUrl() no longer
    // resolves. The STORAGE PATH is what gets persisted to
    // profiles.avatar_url — a signed URL cannot be stored because it expires,
    // whereas the path does not. Signed URLs are minted per read.
    setAvatarPath(path);

    // Preview only. Signed separately from the persisted value so the new
    // photo appears immediately instead of after a save + refetch.
    const signed = await getSignedAvatarUrls([path]);
    // Cache-buster: the object path is intentionally stable across
    // re-uploads, so without a changing query string the browser would keep
    // serving the previous image from cache.
    const preview = signed[path];
    setAvatarUrl(preview ? `${preview}&v=${Date.now()}` : null);
    setIsUploadingAvatar(false);
  };

  const handleSaveProfile = async () => {
    setProfileError(null);
    setProfileSaved(false);
    setIsSavingProfile(true);
    try {
      const result = await updateProfile({
        fullName: displayName,
        // The PATH, not the signed display URL. `undefined` when no upload
        // happened this session — JSON.stringify drops undefined keys, so the
        // column is omitted from the UPDATE and keeps its current value
        // rather than being blanked.
        avatarUrl: avatarPath ?? undefined,
        emergencyContact,
      });
      if ('error' in result) {
        setProfileError(result.error);
      } else {
        setProfileSaved(true);
        // Sync the in-memory User so the Sidebar/board reflect the changes
        // immediately, without waiting on the revalidatePath round trip.
        onUpdate({
          ...user,
          name: displayName.trim(),
          avatarUrl: avatarUrl ?? undefined,
          emergencyContact: emergencyContact.trim(),
        });
      }
    } catch (err) {
      // DP-FIND-63 — masked.
      console.error('[ProfileModal] updateProfile threw:', err);
      setProfileError('Your profile could not be saved. Please try again.');
    }
    setIsSavingProfile(false);
  };

  // UX Integrity: while an upload or a profile write is in flight, every
  // input in the profile form is frozen — not just the submit button. A
  // disabled button alone still lets a user edit the display name mid-save,
  // which would silently discard that edit (the payload was captured when
  // the request started) or re-open the form dirty against a value that was
  // never sent. Freezing the inputs makes the in-flight state honest.
  const isProfileBusy = isSavingProfile || isUploadingAvatar;

  // Any of the three fields differing from the persisted User marks the form
  // dirty — previously this only tracked the display name, which would have
  // left the Save button disabled after changing only the avatar or contact.
  const isDirty =
    displayName.trim() !== user.name ||
    // A new upload is the signal, not a URL comparison: avatarUrl is now a
    // signed URL that differs on every mint, so comparing it would report the
    // form as permanently dirty.
    avatarPath !== null ||
    emergencyContact.trim() !== (user.emergencyContact ?? '');

  const handlePasswordChange = async () => {
    setPasswordError(null);
    setPasswordChanged(false);

    // Supabase's own default minimum is 6 characters; checked here so the
    // user gets an immediate, specific message instead of a round-trip
    // rejection.
    if (newPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }

    setIsChangingPassword(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setIsChangingPassword(false);

    if (error) {
      setPasswordError(error.message);
      return;
    }
    setPasswordChanged(true);
    setNewPassword('');
    setConfirmPassword('');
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
          <button onClick={onClose} className={`${label} hover:text-slate-900 dark:hover:text-white transition-colors`}>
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
                    : 'border-transparent text-zinc-500 hover:text-slate-900 dark:hover:text-white'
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
                  <Avatar
                    // Renders the pending upload immediately, before it has
                    // been persisted by "Save Profile".
                    src={avatarUrl ?? `/headshots/${user.name}.png`}
                    alt={user.name}
                    size={80}
                    initials={deriveInitials(displayName || user.name)}
                    className="text-lg"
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
                    {/* DP-FIND-85: never fall back to the email here. The
                        header is a display-name slot; showing an identifier in
                        it is exactly the leak. */}
                    {displayName?.trim() || user.name || 'Unnamed Operator'}
                  </div>
                  <div className={`text-sm leading-snug ${dark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {user.role}
                  </div>
                  {/* Minimalist Department Indicator */}
                  <div className="mt-1.5 flex items-center gap-2 text-xs font-medium tracking-wide text-zinc-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                    <span>{user.department} Department</span>
                  </div>

                  {/* Avatar upload — the file input itself stays visually
                      hidden (browsers don't allow styling it) and is driven
                      by this button via the ref. */}
                  <div className="mt-2 flex items-center gap-3">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png, image/jpeg, image/webp"
                      onChange={handleAvatarSelect}
                      disabled={isProfileBusy}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isProfileBusy}
                      className={`flex items-center gap-1.5 text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${dark ? 'text-cyan-400 hover:text-cyan-300' : 'text-blue-600 hover:text-blue-500'}`}
                    >
                      {isUploadingAvatar
                        ? <><Loader2 size={12} className="animate-spin" /> Uploading…</>
                        : <><Upload size={12} /> Change photo</>}
                    </button>
                  </div>
                  {avatarError && <p className="mt-1 text-xs font-medium text-rose-400">{avatarError}</p>}
                </div>

              </div>

              {/* ── Display Name ─────────────────────────────────────── */}
              <div className="space-y-2">
                <label className={`block text-[10px] font-bold tracking-wider uppercase ${label}`}>
                  Display Name
                </label>
                <input
                  value={displayName}
                  onChange={e => { setDisplayName(e.target.value); setProfileSaved(false); }}
                  disabled={isProfileBusy}
                  placeholder="Your full name"
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none disabled:opacity-60 disabled:cursor-not-allowed ${input}`}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                    System Email
                  </label>
                  {/* DP-FIND-92 — break-all, not truncate. An email is more
                      useful wrapped than elided: `operations.director@…` tells
                      the reader nothing. break-all wraps at any character so a
                      long address stays fully readable without widening the
                      modal. */}
                  <div className={`text-sm border-b pb-2 break-all ${dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200'}`}>
                    {user.email}
                  </div>
                </div>
                <div>
                  {/* Now persisted to public.profiles.emergency_contact via
                      the same "Save Profile" action as the other fields —
                      no longer session-only. */}
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                    Emergency Contact
                  </label>
                  <input
                    value={emergencyContact}
                    onChange={e => { setEmergencyContact(e.target.value); setProfileSaved(false); }}
                    disabled={isProfileBusy}
                    placeholder="+233 …"
                    className={`w-full border-b pb-2 text-sm outline-none bg-transparent disabled:opacity-60 disabled:cursor-not-allowed ${dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200'}`}
                  />
                </div>
              </div>

              {/* Single save for all three persisted fields (display name,
                  avatar, emergency contact) — placed after the last of them
                  rather than beside the first, so it doesn't read as
                  belonging only to the field above it. */}
              <div className="flex items-center justify-between gap-3">
                <div className="min-h-[1rem]">
                  {profileError && <p className="text-xs font-medium text-rose-400">{profileError}</p>}
                  {profileSaved && <p className="text-xs font-medium text-emerald-400">Profile updated.</p>}
                </div>
                <button
                  type="button"
                  onClick={handleSaveProfile}
                  disabled={isProfileBusy || !displayName.trim() || !isDirty}
                  className="shrink-0 flex items-center gap-2 rounded-xl bg-blue-600 text-white px-4 py-2 text-sm font-semibold hover:bg-blue-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSavingProfile && <Loader2 size={14} className="animate-spin" />}
                  {isSavingProfile ? 'Saving…' : 'Save Profile'}
                </button>
              </div>

              {/* ── Change Password ─────────────────────────────────────
                  The old disabled "Current Password" field has been removed
                  rather than wired up: supabase.auth.updateUser({ password })
                  authenticates via the caller's existing session and never
                  verifies a supplied current password. Collecting one and
                  silently ignoring it would imply a re-authentication check
                  that does not happen. "Confirm New Password" replaces it —
                  a field that does real validation work. */}
              <div className={`space-y-4 pt-2 border-t ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                    New Password
                  </label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={e => { setNewPassword(e.target.value); setPasswordChanged(false); }}
                    disabled={isChangingPassword}
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none disabled:opacity-60 disabled:cursor-not-allowed ${input}`}
                  />
                </div>
                <div>
                  <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={e => { setConfirmPassword(e.target.value); setPasswordChanged(false); }}
                    disabled={isChangingPassword}
                    autoComplete="new-password"
                    className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none disabled:opacity-60 disabled:cursor-not-allowed ${input}`}
                  />
                </div>

                {passwordError && <p className="text-xs font-medium text-rose-400">{passwordError}</p>}
                {passwordChanged && <p className="text-xs font-medium text-emerald-400">Password updated successfully.</p>}

                <button
                  type="button"
                  onClick={handlePasswordChange}
                  disabled={isChangingPassword || !newPassword || !confirmPassword}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-white text-black py-3 text-sm font-semibold uppercase tracking-wide hover:bg-zinc-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isChangingPassword && <Loader2 size={14} className="animate-spin" />}
                  {isChangingPassword ? 'Updating…' : 'Update Password'}
                </button>
              </div>
            </>
          )}

          {/* ── Directory Tab ─────────────────────────────────────────────── */}
          {/* Loading — distinct from empty. Without this, the moment before
              the fetch resolves is indistinguishable from "nobody exists". */}
          {activeTab === 'directory' && directory === null && !directoryError && (
            <div className={`rounded-2xl border p-6 text-center text-sm ${dark ? 'border-zinc-800 text-zinc-400' : 'border-zinc-200 text-zinc-500'}`}>
              Loading directory…
            </div>
          )}

          {/* Failure — explicitly NOT the empty state. "We could not read the
              directory" and "the directory is empty" are opposite facts. */}
          {activeTab === 'directory' && directoryError && (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 text-center text-sm text-rose-400">
              {directoryError}
            </div>
          )}

          {activeTab === 'directory' && !directoryError && directory && directory.length === 0 && (
            <div className={`rounded-2xl border p-6 text-center text-sm ${dark ? 'border-zinc-800 text-zinc-400' : 'border-zinc-200 text-zinc-500'}`}>
              No directory entries yet.
            </div>
          )}

          {activeTab === 'directory' && !directoryError && directory && directory.length > 0 && (
            <div className="space-y-4">
              {directory.map(directoryUser => (
                <div key={directoryUser.id} className={`rounded-2xl border p-4 ${dark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                  <div className="flex items-center gap-4 mb-3">
                    <Avatar
                      src={directoryUser.avatar_url ?? `/headshots/${directoryUser.full_name}.png`}
                      alt={directoryUser.full_name}
                      size={48}
                      initials={deriveInitials(directoryUser.full_name)}
                      className="text-xs"
                    />
                    <div>
                      <div className={`text-sm font-semibold ${dark ? 'text-white' : 'text-zinc-900'}`}>
                        {directoryUser.full_name}
                      </div>
                      <div className={`text-xs uppercase tracking-[0.2em] ${dark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                        {`Tier ${directoryUser.tier}`}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1.2fr_1fr] gap-4">
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                        Department
                      </label>
                      <div className={`text-sm border-b pb-2 capitalize ${dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200'}`}>
                        {directoryUser.department ?? 'Unassigned'}
                      </div>
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold tracking-wider uppercase mb-1.5 ${label}`}>
                        System Email
                      </label>
                      {/* Was hardcoded '—' while public.profiles had no email
                          column. Now live. The fallback is retained rather than
                          removed: auth.users.email is nullable, so an operator
                          with a phone-only or OAuth identity genuinely has no
                          address, and an em-dash states that honestly.
                          break-all (DP-FIND-92) — a long address must wrap, not
                          truncate, since a partial email is worse than none. */}
                      <div className={`text-sm border-b pb-2 break-all ${
                        directoryUser.email
                          ? (dark ? 'text-white border-zinc-700' : 'text-zinc-900 border-zinc-200')
                          : (dark ? 'text-zinc-500 border-zinc-700' : 'text-zinc-500 border-zinc-200')
                      }`}>
                        {directoryUser.email ?? '—'}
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
            <Avatar
              src={avatarUrl ?? `/headshots/${user.name}.png`}
              alt={user.name}
              size={256}
              initials={deriveInitials(displayName || user.name)}
              className="shadow-2xl ring-1 ring-white/20 text-5xl"
            />
            <button
              onClick={() => setShowLightbox(false)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-zinc-900 border border-zinc-700 flex items-center justify-center text-zinc-400 hover:text-slate-900 dark:hover:text-white transition-colors"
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
