import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_AUTH_REDIRECT, getSafeRedirectPath } from '@/app/lib/redirect';
import type { Database } from './database.types';

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/workspaces',
  '/decisions',
  '/tasks',
  '/notifications',
  '/profile',
  '/settings',
];
const AUTH_ROUTES = ['/login', '/signup'];

/**
 * Refreshes the user's Supabase session cookies on each request and
 * protects authenticated routes from unauthenticated visitors.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
          Object.entries(headers).forEach(([key, value]) =>
            supabaseResponse.headers.set(key, value)
          );
        },
      },
    }
  );

  // IMPORTANT: Validate the user session with Supabase Auth server on every request.
  // Never trust getSession() on the server; getUser() checks token validity & logout state.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  const isAuthPage = AUTH_ROUTES.some((route) => pathname.startsWith(route));

  if (!user && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    url.searchParams.set(
      'next',
      getSafeRedirectPath(`${pathname}${request.nextUrl.search}`, DEFAULT_AUTH_REDIRECT)
    );
    return NextResponse.redirect(url);
  }

  if (user && isAuthPage) {
    const safeNext = getSafeRedirectPath(
      request.nextUrl.searchParams.get('next'),
      DEFAULT_AUTH_REDIRECT
    );
    return NextResponse.redirect(new URL(safeNext, request.url));
  }

  return supabaseResponse;
}
