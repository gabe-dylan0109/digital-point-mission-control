'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { createBrowserClient } from '@supabase/ssr';
import { Lock, Eye, EyeOff, ShieldCheck, AlertTriangle } from 'lucide-react';
import Logo from '../../components/Logo';

/**
 * Operator credential setup — the landing target for Supabase `invite` and
 * `recovery` links.
 *
 * WHY THIS ROUTE EXISTS AT ALL: an invite link arrives as
 * `/update-password#access_token=…&type=invite`. The token is in the URL
 * HASH, which browsers never transmit to the server — so middleware's
 * `getUser()` sees no session, bounces to /login, and the hash is destroyed by
 * the redirect. That is the "invalid credentials" loop: the credential was
 * never wrong, it was discarded before anything could read it. Fixing it takes
 * both halves — this page, and the middleware exemption that lets it render
 * unauthenticated (see middleware.ts).
 *
 * Two token deliveries are handled, because Supabase projects differ:
 *   • HASH (implicit): detectSessionInUrl in the browser client consumes
 *     `#access_token=…` automatically on mount.
 *   • CODE (PKCE): `?code=…` is a query param and must be exchanged manually
 *     via exchangeCodeForSession.
 * Handling only one leaves half of all projects in the same loop.
 */
export default function UpdatePasswordPage() {
  const router = useRouter();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  /** null = still resolving the token; false = no session could be established. */
  const [sessionReady, setSessionReady] = useState<boolean | null>(null);

  const supabase = useMemo(
    () =>
      createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      ),
    []
  );

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        // PKCE first: ?code= must be exchanged explicitly. The hash flow needs
        // no call — the client consumes it during construction — so a plain
        // getSession() covers that case immediately after.
        const code = new URLSearchParams(window.location.search).get('code');
        if (code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
        }

        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (cancelled) return;

        setSessionReady(Boolean(data.session));
        if (!data.session) {
          setError('This link is invalid or has expired. Ask an executive to re-issue your invitation.');
        }
      } catch (err: unknown) {
        if (cancelled) return;
        // Narrowed rather than cast — `catch` is `unknown` under strict mode
        // and the shape of a thrown value is not knowable in advance.
        console.error('[update-password] session bootstrap failed:', err);
        setSessionReady(false);
        setError(
          err instanceof Error
            ? err.message
            : typeof err === 'string'
              ? err
              : 'This link could not be verified. Ask an executive to re-issue your invitation.'
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [supabase]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validated before the network call so the operator gets an instant answer
    // on input they can fix themselves.
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        return;
      }

      setDone(true);
      // refresh() before push() so the server re-reads the now-authenticated
      // cookie; without it the dashboard can render its unauthenticated shell.
      router.refresh();
      router.push('/');
    } catch (err: unknown) {
      console.error('[update-password] updateUser threw:', err);
      setError(
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : 'Your password could not be set. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  const field =
    'w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 pr-11 text-sm text-white placeholder-zinc-500 outline-none transition-colors focus:border-cyan-400/60 focus:bg-white/10';

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-zinc-950 px-4 py-10">
      {/* Humanist Depth: two offset gradient blooms behind a frosted pane.
          The blur is what makes the glass read as glass — a flat translucent
          card over a flat background is just a lighter rectangle. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-gradient-to-br from-cyan-500/30 to-blue-600/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 -right-24 h-[28rem] w-[28rem] rounded-full bg-gradient-to-tr from-blue-600/25 to-cyan-400/10 blur-3xl"
      />

      <div className="relative w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.06] p-8 shadow-2xl shadow-black/40 backdrop-blur-2xl">
        <div className="mb-7 flex flex-col items-center gap-3 text-center">
          <Logo dark size="h-16" />
          <div>
            <h1 className="bg-gradient-to-r from-cyan-300 to-blue-400 bg-clip-text text-2xl font-bold tracking-tight text-transparent">
              Set Your Password
            </h1>
            <p className="mt-1.5 text-xs text-zinc-400">
              Choose a credential to activate your Mission Control account.
            </p>
          </div>
        </div>

        {sessionReady === null ? (
          <p className="py-10 text-center text-sm text-zinc-400">Verifying your invitation…</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="new-password" className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                New Password
              </label>
              <div className="relative">
                <input
                  id="new-password"
                  type={reveal ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  disabled={!sessionReady || busy}
                  className={field}
                />
                <button
                  type="button"
                  onClick={() => setReveal(r => !r)}
                  aria-label={reveal ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 transition-colors hover:text-zinc-300"
                >
                  {reveal ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="confirm-password" className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Confirm Password
              </label>
              <div className="relative">
                <input
                  id="confirm-password"
                  type={reveal ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={e => setConfirm(e.target.value)}
                  placeholder="Re-enter it"
                  disabled={!sessionReady || busy}
                  className={field}
                />
                <Lock size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-600" />
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3">
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-rose-400" />
                <p className="text-xs font-medium text-rose-300">{error}</p>
              </div>
            )}

            {done && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
                <ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-400" />
                <p className="text-xs font-medium text-emerald-300">
                  Password set. Taking you to Mission Control…
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={!sessionReady || busy || done}
              className="w-full rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-900/30 transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? 'Setting password…' : 'Set Password & Continue'}
            </button>

            {sessionReady === false && (
              <button
                type="button"
                onClick={() => router.push('/login')}
                className="w-full text-center text-xs text-zinc-500 transition-colors hover:text-zinc-300"
              >
                Return to sign in
              </button>
            )}
          </form>
        )}
      </div>
    </main>
  );
}
