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
