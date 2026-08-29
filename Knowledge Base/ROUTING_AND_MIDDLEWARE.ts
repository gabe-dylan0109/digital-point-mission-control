// ============================================================================
// DIGITAL POINT ERP — ROUTING, AUTH MIDDLEWARE, BUILD & CI GATE
// Knowledge Base Document 6 of 8   |   Compiled 2026-08-07
// ============================================================================
//
// The request-path map: how an HTTP request is authenticated at the edge
// before it reaches a Server Component, plus the CI contract that gates
// deployment.
//
// ── THE AUTH HAND-OFF, END TO END ───────────────────────────────────────────
//   Browser cookie
//     -> middleware.ts        createServerClient({ getAll, setAll })
//                             supabase.auth.getUser()   <- revalidates JWT
//     -> app/page.tsx         cookies() -> createServerClient -> getUser()
//     -> PostgREST query      Authorization: Bearer <user JWT>
//     -> Postgres             auth.uid() populated -> RLS policies evaluate
//
//   Two failure modes have historically bitten this pipeline. Both are
//   documented here because they are non-obvious and recurred:
//
//   (A) REDIRECT LOOP (HTTP 307). middleware.ts unconditionally sends any
//       valid session away from /login. app/page.tsx previously sent a
//       profile-less session TO /login. The two rules formed a cycle. The fix
//       was to render a same-route fallback instead of redirecting, so
//       middleware never sees a /login request to bounce. DO NOT reintroduce
//       a redirect('/login') into app/page.tsx's no-profile branch.
//
//   (B) SILENT RLS BLOCK MISREAD AS A MISSING ROW. A row hidden by RLS and a
//       row that does not exist are INDISTINGUISHABLE in a PostgREST response
//       — both are an empty set, and a policy denial is never reported as an
//       error. `.single()` turns that empty set into PGRST116. Diagnose by
//       comparing an anon/authenticated read against a service_role read: if
//       service_role sees the row and the user does not, it is RLS.
// ============================================================================



// ==============================================================================
// middleware.ts — edge authentication & route gating
// SOURCE: mission-control/middleware.ts
// Reproduced verbatim and unabridged.
// ==============================================================================

import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// @supabase/auth-helpers-nextjs (createMiddlewareClient) is deprecated and
// its latest published version no longer even exports that function —
// confirmed directly against its type declarations, not just the npm
// deprecation notice. @supabase/ssr's createServerClient + explicit cookie
// handlers is Supabase's current, actively maintained replacement for
// browser/server/middleware clients alike.
export async function middleware(req: NextRequest) {
  // Per Supabase's own guidance: always start from a response built off the
  // incoming request, and never run other logic between createServerClient
  // and the auth call below — doing so risks desyncing the cookies this
  // response ends up carrying from the session Supabase just refreshed.
  let res = NextResponse.next({ request: req });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
          res = NextResponse.next({ request: req });
          cookiesToSet.forEach(({ name, value, options }) =>
            res.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // getUser() (not getSession()) deliberately: getSession() only decodes the
  // local cookie, getUser() revalidates the JWT against the Supabase Auth
  // server — the correct check to gate access on at the edge.
  const { data: { user } } = await supabase.auth.getUser();

  if (!user && !req.nextUrl.pathname.startsWith('/login')) {
    const redirectUrl = req.nextUrl.clone();
    redirectUrl.pathname = '/login';
    return NextResponse.redirect(redirectUrl);
  }

  if (user && req.nextUrl.pathname.startsWith('/login')) {
    const redirectUrl = req.nextUrl.clone();
    redirectUrl.pathname = '/';
    return NextResponse.redirect(redirectUrl);
  }

  return res;
}

export const config = {
  matcher: [
    '/((?!api/socket|_next/static|_next/image|favicon.ico).*)',
  ],
};


// ==============================================================================
// next.config.mjs — build & remote image configuration
// SOURCE: mission-control/next.config.mjs
// Reproduced verbatim and unabridged.
// ==============================================================================

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    // next/image refuses any remote host not listed here, failing at runtime
    // with "Invalid src prop … hostname is not configured under images in
    // your next.config.js". Avatars uploaded to the `avatars` Supabase
    // Storage bucket are served from this host, so ProfileModal.tsx's
    // <Image> avatars would throw without this entry.
    //
    // Scoped to the public object path rather than the whole host: signed/
    // private Storage URLs and every other endpoint on the project domain
    // stay outside what next/image will fetch and cache.
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'skamkklzatgrqjozgetu.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
};

export default nextConfig;


// ==============================================================================
// .github/workflows/execution-contract.yml — CI DEPLOYMENT GATE
// SOURCE: mission-control/.github/workflows/execution-contract.yml
// Reproduced verbatim and unabridged.
// ==============================================================================

/*
name: Execution Contract

# Full 6-stage pipeline, per DP-DIR-008. Stage 4 (destructive migration
# quarantine) is the exact bash logic DP-DIR-001 originally wrote here,
# unchanged — every other stage is new as of DP-DIR-008.

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  execution-contract:
    runs-on: ubuntu-latest
    steps:
      - name: Stage 0 — Checkout
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Stage 0 — Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'

      - name: Stage 0 — Install dependencies
        run: npm ci

      - name: Stage 1 — Type check
        run: npx tsc --noEmit

      - name: Stage 2 — Lint
        run: npm run lint

      - name: Stage 3 — Secret sweep
        run: |
          if git ls-files | grep -E '(^|/)\.env($|\.[^.]+$)' | grep -v -E '\.(example|sample|template)$'; then
            echo "::error::A .env file is tracked in source control. HARD STOP."
            exit 1
          fi
          # Literal JWT-shaped check, as specified — matches the older
          # Supabase key format (three dot-separated base64url segments,
          # header/payload starting 'eyJ').
          if git grep -EIl 'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}' -- .; then
            echo "::error::A JWT-shaped string was found in tracked source. HARD STOP."
            exit 1
          fi
          # This project's actual Supabase keys (.env.local, verified) use
          # the newer sb_secret_/sb_publishable_ prefix format, not JWTs —
          # added beyond the literal spec since a JWT-only check would miss
          # the real secret shape this specific repo would actually leak.
          if git grep -EIl 'sb_secret_[A-Za-z0-9_-]+' -- .; then
            echo "::error::A live Supabase secret key was found in tracked source. HARD STOP."
            exit 1
          fi

      - name: Stage 4 — Destructive migration quarantine
        run: |
          if git grep -ln "DROP SCHEMA" -- 'supabase/migrations' | grep -v '_staged/'; then
            echo "::error::Destructive migration outside quarantine. HARD STOP."
            exit 1
          fi

      - name: Stage 5 — Production build
        run: npx next build

*/
