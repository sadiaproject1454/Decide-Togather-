export const DEFAULT_AUTH_REDIRECT = '/dashboard';

const MAX_REDIRECT_LENGTH = 2048;
const DISALLOWED_AUTH_DESTINATIONS = ['/login', '/signup', '/auth/callback'];

/**
 * Validates and normalizes an internal relative redirect path.
 * Rejects external URLs, protocol-relative URLs (//, ///), backslashes,
 * control characters, and auth loop routes.
 */
export function getSafeRedirectPath(
  rawPath: FormDataEntryValue | string | null | undefined,
  fallback: string = DEFAULT_AUTH_REDIRECT
): string {
  const safeFallback =
    typeof fallback === 'string' && fallback.startsWith('/') && !fallback.startsWith('//')
      ? fallback
      : DEFAULT_AUTH_REDIRECT;

  if (typeof rawPath !== 'string') {
    return safeFallback;
  }

  const trimmed = rawPath.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_REDIRECT_LENGTH ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\u0000-\u001F\u007F]/.test(trimmed)
  ) {
    return safeFallback;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, 'https://app.internal');
  } catch {
    return safeFallback;
  }

  if (parsed.origin !== 'https://app.internal') {
    return safeFallback;
  }
  if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) {
    return safeFallback;
  }

  const isAuthLoopRoute = DISALLOWED_AUTH_DESTINATIONS.some(
    (route) => parsed.pathname === route || parsed.pathname.startsWith(`${route}/`)
  );
  if (isAuthLoopRoute) {
    return safeFallback;
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/**
 * Appends a validated ?next= query parameter onto an internal target route
 * when the destination differs from the default redirect.
 */
export function buildAuthRouteWithNext(
  basePath: '/login' | '/signup' | '/auth/verify-email',
  rawNext: string | null | undefined,
  extraParams?: Record<string, string>
): string {
  const safeNext = getSafeRedirectPath(rawNext, DEFAULT_AUTH_REDIRECT);
  const params = new URLSearchParams(extraParams);

  if (safeNext !== DEFAULT_AUTH_REDIRECT) {
    params.set('next', safeNext);
  }

  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}
