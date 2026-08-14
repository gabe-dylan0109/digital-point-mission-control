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

  // /update-password must be reachable WITHOUT a server-visible session.
  //
  // This is the fix for the invite redirect loop, and it is the half that
  // cannot live in the page component: an invite arrives as
  // `/update-password#access_token=…`, the hash is never sent to the server,
  // so `getUser()` above legitimately returns null. Without this exemption the
  // request is redirected to /login and the browser discards the fragment on
  // the way — the token is destroyed before any client code can read it, which
  // is what surfaced as "invalid credentials".
  //
  // This does NOT weaken the gate. The page can do nothing without a valid
  // token: supabase.auth.updateUser() is rejected outright when the client has
  // no session, so an operator who simply navigates here gets the expired-link
  // state, not a password reset for someone else's account.
  const isCredentialSetup = req.nextUrl.pathname.startsWith('/update-password');

  if (!user && !isCredentialSetup && !req.nextUrl.pathname.startsWith('/login')) {
    const redirectUrl = req.nextUrl.clone();
    redirectUrl.pathname = '/login';
    return NextResponse.redirect(redirectUrl);
  }

  // Note the ordering: a recovery link that DOES establish a server-side
  // session still needs to reach this page, so /update-password is excluded
  // from the signed-in bounce as well. Only /login redirects away.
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
