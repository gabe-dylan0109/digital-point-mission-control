'use client';

import { useEffect, useState } from 'react';
import LoginPage from '../../components/LoginPage';

/**
 * Login route + Supabase auth-redirect interceptor.
 *
 * ── WHY THE TOKEN ARRIVES HERE AT ALL ───────────────────────────────────────
 * A Supabase invite or recovery email redirects to the configured Site URL. If
 * that is '/', middleware sees no session — the token is in the URL FRAGMENT,
 * which browsers never transmit to a server — and 302s to '/login'. Per
 * RFC 7231, a Location header carrying no fragment leaves the original one
 * intact, so the browser arrives at:
 *
 *     /login#access_token=…&type=invite
 *
 * The token survives the redirect. What does not survive is the user's
 * attention: they are looking at a sign-in form holding credentials they were
 * never given, while the thing that would let them set a password sits unread
 * in the address bar. This component reads it and forwards.
 *
 * ── WHY NOT MIDDLEWARE ──────────────────────────────────────────────────────
 * It cannot be done there. The fragment is client-only by specification — the
 * server never receives it, so no amount of server-side routing can inspect or
 * forward it. Interception has to happen in the browser, which is why this file
 * is now a Client Component.
 *
 * ── WHY NOT A DEDICATED /auth/callback ROUTE ────────────────────────────────
 * Zero-Tech-Debt: '/login' is already the configured landing zone. A second
 * route would need the same Supabase redirect config pointed at it and would
 * leave this one still able to receive tokens it ignores.
 */

/** Fragment/query keys that mean "this is an auth handoff, not a sign-in". */
const AUTH_TYPES = ['invite', 'recovery', 'signup', 'magiclink', 'email_change'];

/**
 * Decides whether the current URL carries a Supabase auth payload.
 *
 * Reads BOTH surfaces because Supabase uses both depending on project
 * configuration, and they are parsed differently:
 *
 *   • FRAGMENT (implicit flow) — '#access_token=…&type=invite'. Invisible to
 *     the server and to Next's useSearchParams, which is the entire bug.
 *   • QUERY (PKCE flow)        — '?code=…&type=recovery'.
 *
 * Handling only one leaves half of all Supabase project configurations broken,
 * and which half depends on a dashboard setting no one reads.
 */
function detectAuthPayload(): boolean {
  if (typeof window === 'undefined') return false;

  // .slice(1) drops the leading '#'. URLSearchParams parses the rest
  // identically to a query string, which is exactly the format Supabase uses.
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);

  const type = hash.get('type') ?? query.get('type');
  if (type && AUTH_TYPES.includes(type)) return true;

  // A bare access_token with no type still belongs to the setup flow.
  if (hash.get('access_token')) return true;

  // Expired or already-consumed links arrive as '#error=access_denied&
  // error_code=otp_expired'. Forwarded DELIBERATELY: /update-password renders
  // "this link is invalid or has expired", which is the honest answer. Leaving
  // them on the login form tells the operator nothing about why their
  // invitation did not work.
  if (hash.get('error') || hash.get('error_code')) return true;

  // PKCE: '?code=' only counts alongside a recognised type. On its own it is
  // ambiguous with a generic OAuth callback and must not hijack a normal visit.
  if (query.get('code') && type) return true;

  return false;
}

export default function LoginRoute() {
  const [isForwarding, setIsForwarding] = useState(false);

  useEffect(() => {
    // Detection lives entirely in the effect. `window` does not exist during
    // SSR, and reading it during render would make the server and client
    // produce different markup — React would throw a hydration mismatch on the
    // whole tree, which is a worse failure than the one being fixed.
    if (!detectAuthPayload()) return;

    // Set BEFORE navigating so the sign-in form is replaced by the interstitial
    // in the same commit. The operator sees at most one frame of the form.
    setIsForwarding(true);

    // Forwarded VERBATIM — search and hash, in that order, exactly as received.
    // Not re-encoded, not filtered, not rebuilt from parsed values: a JWT is
    // opaque and any normalisation risks corrupting a token that must verify
    // byte-for-byte on the other side.
    const { search, hash } = window.location;

    // ⚠ NATIVE window.location.replace, NOT router.replace — and the
    // distinction is the whole fix.
    //
    // router.replace performs a SOFT navigation: React unmounts this tree and
    // mounts /update-password's inside the SAME document. No new page load
    // occurs, so nothing re-bootstraps. The destination builds its Supabase
    // browser client in a useMemo, and supabase-js reads the URL for a session
    // exactly once, at client CONSTRUCTION — during a partial hydration cycle
    // that races the router's own history update. The client can therefore
    // boot against a URL that does not yet carry the fragment, find nothing,
    // and settle into a permanent "link invalid or expired" state while the
    // token sits intact in the address bar.
    //
    // A hard navigation removes the race rather than timing around it: the
    // browser tears down the document, requests /update-password fresh, and
    // the Supabase client is constructed once, after the URL is final. The
    // fragment is already there when detectSessionInUrl runs.
    //
    // The cost is a full page load. On a once-per-account credential handoff
    // that is not a cost worth optimising — reliable token consumption
    // outranks SPA transition speed here.
    //
    // .replace(), not .assign(): the login entry must not remain in history.
    // A Back press would return the operator to a page whose token has already
    // been consumed, failing with no explanation.
    window.location.replace(`/update-password${search}${hash}`);

    // Empty deps: this runs once on mount. `router` is no longer referenced —
    // the navigation left the framework entirely.
  }, []);

  if (isForwarding) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-4">
        <div className="flex flex-col items-center gap-3">
          <div
            className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-cyan-400"
            aria-hidden="true"
          />
          <p className="text-sm text-zinc-400" role="status">
            Verifying your invitation…
          </p>
        </div>
      </main>
    );
  }

  // No auth payload — an ordinary visit. LoginPage remains the client boundary
  // for form state; it takes no props (its dark/onToggleTheme are optional with
  // self-contained fallbacks), so nothing crosses that was not crossing before.
  return <LoginPage />;
}
