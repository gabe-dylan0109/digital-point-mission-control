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
  /**
   * Starts TRUE and only ever becomes false once every recovery path has run.
   *
   * The error banner is gated on this. Previously the page decided from a
   * single getSession() snapshot and rendered "invalid or expired" the moment
   * it came back empty — which it always did, for the reason below.
   */
  const [isVerifying, setIsVerifying] = useState(true);
  /** True once a session exists, by any route. */
  const [sessionReady, setSessionReady] = useState(false);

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

    // Registered BEFORE any await. supabase-js emits SIGNED_IN / PASSWORD_RECOVERY
    // from its own async init, and a listener attached after the first await can
    // miss an event that already fired. Subscribing first costs nothing and
    // closes that window entirely.
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled || !session) return;
      setSessionReady(true);
      setError(null);
      setIsVerifying(false);
    });

    (async () => {
      try {
        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const queryParams = new URLSearchParams(window.location.search);

        // ── 1. An explicit error from Supabase wins over everything ────────
        const urlError = hashParams.get('error_description') ?? hashParams.get('error');
        if (urlError) {
          setError(decodeURIComponent(urlError.replace(/\+/g, ' ')));
          return;
        }

        // ── 2. IMPLICIT FLOW — the case that was silently failing ──────────
        //
        // ⚠ THIS IS THE BUG. @supabase/ssr's createBrowserClient hardcodes
        // `flowType: "pkce"` (createBrowserClient.js:40 — spread AFTER
        // ...options?.auth, so it CANNOT be overridden through options).
        //
        // An invite link delivers an IMPLICIT payload: #access_token=…&type=invite.
        // supabase-js detects it correctly — _isImplicitGrantCallback() only
        // looks for access_token and ignores flowType — and sets
        // callbackUrlType='implicit'. But _getSessionFromURL() then reaches
        // GoTrueClient.js:3251:
        //
        //     case 'implicit':
        //       if (this.flowType === 'pkce') throw AuthPKCEGrantCodeExchangeError
        //
        // …and throws. _initialize() catches that into this._debug(), which is a
        // NO-OP unless the client was built with debug:true. Hence the exact
        // reported symptom: the token is ignored, nothing is logged, and
        // getSession() legitimately returns null.
        //
        // setSession() bypasses _getSessionFromURL entirely and never consults
        // flowType, so it works regardless of how the library is configured.
        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');

        if (accessToken && refreshToken) {
          const { error: setErr } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (setErr) throw setErr;

          // Strip the tokens from the address bar once consumed. They are
          // credentials: leaving them in the URL puts them in browser history,
          // in any screenshot, and in the Referer of the next navigation.
          window.history.replaceState(window.history.state, '', window.location.pathname);

          if (cancelled) return;
          setSessionReady(true);
          return;
        }

        // ── 3. PKCE FLOW — ?code= must be exchanged explicitly ─────────────
        const code = queryParams.get('code');
        if (code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
          if (cancelled) return;
          setSessionReady(true);
          return;
        }

        // ── 4. No payload — an already-established session, or nothing ─────
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (cancelled) return;

        if (data.session) {
          setSessionReady(true);
        } else {
          setError('This link is invalid or has expired. Ask an executive to re-issue your invitation.');
        }
      } catch (err: unknown) {
        if (cancelled) return;
        // Narrowed rather than cast — `catch` is `unknown` under strict mode.
        console.error('[update-password] session bootstrap failed:', err);
        setError(
          err instanceof Error
            ? err.message
            : typeof err === 'string'
              ? err
              : 'This link could not be verified. Ask an executive to re-issue your invitation.'
        );
      } finally {
        // The ONLY place verification ends. Until this runs the UI shows the
        // spinner, never the error banner — which is what stops the flash.
        if (!cancelled) setIsVerifying(false);
      }
    })();

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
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

        {isVerifying ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12">
            <div
              className="h-8 w-8 animate-spin rounded-full border-2 border-white/10 border-t-cyan-400"
              aria-hidden="true"
            />
            <p className="text-sm text-zinc-400" role="status">Verifying secure link…</p>
          </div>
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

            {!sessionReady && (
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
