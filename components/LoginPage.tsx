'use client';

import { useState } from 'react';
import { Sun } from 'lucide-react';
import { loginUser } from '../app/actions/auth.actions';

interface LoginPageProps {
  /**
   * Both optional: app/login/page.tsx is a strict Server Component and
   * renders <LoginPage /> with no props at all (a Server Component can't
   * hand a client-side theme toggle function across the boundary anyway),
   * so this component manages its own theme state internally by default.
   * Kept overridable for any future caller that wants to control the theme
   * externally instead. The old mock-auth `onLogin` prop that used to sit
   * here too has been removed — app/page.tsx no longer has any mock-auth
   * render path for it to support.
   */
  dark?: boolean;
  onToggleTheme?: () => void;
}

export default function LoginPage({ dark: darkProp, onToggleTheme }: LoginPageProps) {
  // Self-contained theme state so this component works standalone at
  // /login (no parent to control it), but still respects an externally
  // controlled `dark`/`onToggleTheme` pair when a caller does pass them.
  const [internalDark, setInternalDark] = useState(true);
  const dark = darkProp ?? internalDark;
  const toggleTheme = onToggleTheme ?? (() => setInternalDark(d => !d));

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const bg = dark ? 'bg-black' : 'bg-zinc-50';
  const card = dark ? 'bg-bgLoginCard border-zinc-800' : 'bg-white border-zinc-200 shadow-xl';
  const input = dark ? 'bg-bgLoginInput border-zinc-800 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900';
  const label = dark ? 'text-zinc-400' : 'text-zinc-500';
  const sub = dark ? 'text-zinc-500' : 'text-zinc-400';

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    const formData = new FormData(e.currentTarget);
    // On success, loginUser() calls Next's redirect('/') internally, which
    // throws to perform the navigation — execution never reaches the lines
    // below in that case, only on the { error } return path.
    const result = await loginUser(formData);
    setIsSubmitting(false);
    if (result?.error) {
      setError(result.error);
    }
  };

  return (
    <div className={`min-h-screen ${bg} flex flex-col items-center justify-center relative px-4`}>
      <button
        onClick={toggleTheme}
        className={`absolute top-6 right-6 p-2 rounded-lg ${dark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-600'} transition-colors`}
        aria-label="Toggle theme"
      >
        <Sun size={18} />
      </button>

      <div className="flex flex-col items-center mb-8">
        <div className="flex items-center justify-center mb-2">
          {/*
            Two image logos swapped on the same `dark` boolean every other
            component in this app already reads — not Tailwind's `dark:`
            variant. Nothing on the /login route ever toggles a `dark`
            class onto <html> (that only happens inside DashboardShell.tsx,
            which never mounts here), so `dark:` utility classes would not
            actually respond to this page's own theme toggle button.
            Path <-> mode mapping was verified directly against the image
            contents, not assumed: logo2-01.png renders "DIGITAL" in solid
            black (reads on a light background), logo.png renders it in
            white (reads on a dark background) — the reverse of what a
            prior directive for this exact restoration specified.
            Conditional rendering (only one <img> mounted at a time, both
            sharing identical sizing classes) avoids any layout shift on
            toggle.
          */}
          {dark ? (
            <img src="/logos/logo.png" alt="Digital Point" className="h-40 w-auto flex-shrink-0" />
          ) : (
            <img src="/logos/logo2-01.png" alt="Digital Point" className="h-40 w-auto flex-shrink-0" />
          )}
        </div>
        <p className={`text-[11px] tracking-[0.25em] uppercase ${sub}`}>Mission Control</p>
      </div>

      <div className={`w-full max-w-md rounded-2xl border p-8 ${card}`}>
        <h1 className={`text-2xl font-bold mb-1 ${dark ? 'text-white' : 'text-zinc-900'}`}>Sign in</h1>
        <p className={`text-sm mb-8 ${sub}`}>Access the Digital Point operations platform.</p>

        {error && (
          <div className={`mb-5 rounded-xl border px-3.5 py-2.5 text-sm ${dark ? 'border-red-900 bg-red-950/40 text-red-400' : 'border-red-300 bg-red-50 text-red-600'}`}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${label}`}>Email</label>
            <input
              name="email"
              type="email"
              placeholder="you@digitalpoint.com"
              required
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 transition-colors ${input}`}
            />
          </div>
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${label}`}>Password</label>
            <input
              name="password"
              type="password"
              placeholder="••••••••"
              required
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 transition-colors ${input}`}
            />
          </div>
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold py-2.5 text-sm transition-colors mt-2"
          >
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>

      <p className={`text-[11px] mt-8 ${sub}`}>Restricted system · Authorized personnel only</p>
    </div>
  );
}
