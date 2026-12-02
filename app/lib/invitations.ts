import { createHash, randomBytes } from 'node:crypto';
import { headers } from 'next/headers';
import type { WorkspaceRole } from '@/app/lib/types';

/**
 * Server-only invitation helpers.
 * Uses Node.js crypto for high-entropy base64url token generation + SHA-256 hashing
 * and strict origin allowlisting so raw Host headers are never trusted blindly.
 */

const INVITATION_TOKEN_BYTES = 32;
const RAW_TOKEN_REGEX = /^[A-Za-z0-9_-]{1,256}$/;
const EMAIL_MIN_LENGTH = 3;
const EMAIL_MAX_LENGTH = 254;
const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_INVITATION_ROLES: readonly WorkspaceRole[] = ['admin', 'member'];

const CONFIGURED_ORIGIN_ENV_KEYS = [
  'APP_URL',
  'NEXT_PUBLIC_APP_URL',
  'NEXT_PUBLIC_SITE_URL',
  'SITE_URL',
] as const;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface GeneratedInvitationToken {
  rawToken: string;
  tokenHash: string;
}

/**
 * Generates a cryptographically secure 256-bit base64url invitation token
 * and its lowercase hexadecimal SHA-256 digest for database storage.
 */
export function generateInvitationToken(): GeneratedInvitationToken {
  const rawToken = randomBytes(INVITATION_TOKEN_BYTES).toString('base64url');
  const tokenHash = hashInvitationToken(rawToken);
  return { rawToken, tokenHash };
}

/**
 * Computes the lowercase hexadecimal SHA-256 digest of a raw invitation token.
 */
export function hashInvitationToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex').toLowerCase();
}

/**
 * Normalizes and validates an invitation email address to match
 * public.workspace_invitations email format constraints.
 */
export function parseInvitationEmail(
  rawEmail: FormDataEntryValue | string | null | undefined
): { email: string } | { error: string } {
  const email = String(rawEmail ?? '').trim().toLowerCase();

  if (
    !email ||
    email.length < EMAIL_MIN_LENGTH ||
    email.length > EMAIL_MAX_LENGTH ||
    !EMAIL_FORMAT_REGEX.test(email)
  ) {
    return { error: 'Please enter a valid email address.' };
  }

  return { email };
}

/**
 * Validates and narrows an invitation role strictly to 'admin' or 'member'.
 */
export function parseInvitationRole(
  rawRole: FormDataEntryValue | string | null | undefined
): WorkspaceRole | null {
  const value = String(rawRole ?? '').trim();
  return VALID_INVITATION_ROLES.includes(value as WorkspaceRole)
    ? (value as WorkspaceRole)
    : null;
}

function normalizeHttpOrigin(rawValue: string | null | undefined): string | null {
  if (!rawValue) return null;
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.length > 2048 || /[\s,]/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username || parsed.password || !parsed.hostname) {
    return null;
  }
  if (parsed.search || parsed.hash || (parsed.pathname !== '/' && parsed.pathname !== '')) {
    return null;
  }

  return parsed.origin;
}

function normalizeVercelHostOrigin(rawHost: string | undefined): string | null {
  if (!rawHost) return null;
  const trimmed = rawHost.trim();
  if (!trimmed || /[/\\@\s,]/.test(trimmed)) {
    return null;
  }
  return normalizeHttpOrigin(`https://${trimmed}`);
}

function isLoopbackOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function parseValidatedLoopbackHostHeader(
  rawHost: string | null,
  protocol: 'http:' | 'https:' = 'http:'
): string | null {
  if (!rawHost) return null;
  const trimmed = rawHost.trim();
  if (!trimmed || /[/\\@\s,?#]/.test(trimmed)) {
    return null;
  }
  const candidate = normalizeHttpOrigin(`${protocol}//${trimmed}`);
  if (!candidate || !isLoopbackOrigin(candidate)) {
    return null;
  }
  return new URL(candidate).host.toLowerCase();
}

function getConfiguredAppOrigins(): string[] {
  const origins: string[] = [];
  const seen = new Set<string>();

  const pushOrigin = (candidate: string | null) => {
    if (candidate && !seen.has(candidate)) {
      seen.add(candidate);
      origins.push(candidate);
    }
  };

  for (const key of CONFIGURED_ORIGIN_ENV_KEYS) {
    pushOrigin(normalizeHttpOrigin(process.env[key]));
  }

  const extraOrigins = process.env.ALLOWED_APP_ORIGINS;
  if (extraOrigins) {
    for (const item of extraOrigins.split(',')) {
      pushOrigin(normalizeHttpOrigin(item));
    }
  }

  pushOrigin(normalizeVercelHostOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL));
  pushOrigin(normalizeVercelHostOrigin(process.env.VERCEL_URL));

  return origins;
}

/**
 * Resolves a validated application origin for invitation links.
 * Prioritizes explicitly configured environment origins; falls back only to a verified
 * local loopback origin when Origin and Host headers match and never trusts arbitrary Host headers.
 */
export async function resolveValidatedAppOrigin(): Promise<
  { origin: string } | { error: string }
> {
  const configuredOrigins = getConfiguredAppOrigins();
  const headerList = await headers();
  const requestOrigin = normalizeHttpOrigin(headerList.get('origin'));
  const rawHost = headerList.get('host');
  const requestProtocol =
    requestOrigin && new URL(requestOrigin).protocol === 'https:' ? 'https:' : 'http:';
  const validatedLoopbackHost = parseValidatedLoopbackHostHeader(rawHost, requestProtocol);

  if (configuredOrigins.length > 0) {
    if (requestOrigin) {
      if (configuredOrigins.includes(requestOrigin)) {
        return { origin: requestOrigin };
      }
      if (
        process.env.NODE_ENV !== 'production' &&
        isLoopbackOrigin(requestOrigin) &&
        validatedLoopbackHost &&
        new URL(requestOrigin).host.toLowerCase() === validatedLoopbackHost
      ) {
        return { origin: requestOrigin };
      }
      return { error: 'Request origin is not authorized to generate invitation links.' };
    }

    return { origin: configuredOrigins[0] };
  }

  // When no canonical origin env var is configured, allow strictly verified loopback origins only.
  if (requestOrigin && isLoopbackOrigin(requestOrigin)) {
    if (rawHost !== null) {
      if (
        !validatedLoopbackHost ||
        new URL(requestOrigin).host.toLowerCase() !== validatedLoopbackHost
      ) {
        return { error: 'Unable to verify the application host for the invitation link.' };
      }
    }
    return { origin: requestOrigin };
  }

  if (!requestOrigin && validatedLoopbackHost && process.env.NODE_ENV !== 'production') {
    return { origin: `http://${validatedLoopbackHost}` };
  }

  return {
    error:
      'Application origin is not configured. Set APP_URL or NEXT_PUBLIC_APP_URL before creating invitation links.',
  };
}

/**
 * Constructs the single-use invitation link using a validated origin and base64url token
 * targeting the /invitations/[token] route.
 */
export function buildInvitationUrl(validatedOrigin: string, rawToken: string): string {
  const url = new URL(`/invitations/${encodeURIComponent(rawToken)}`, validatedOrigin);
  return url.toString();
}

/**
 * Validates and normalizes a raw URL-safe invitation token parameter.
 * Rejects empty, oversized, or non-base64url path/control characters.
 */
export function parseRawInvitationToken(
  rawToken: FormDataEntryValue | string | null | undefined
): string | null {
  if (typeof rawToken !== 'string') {
    return null;
  }
  const trimmed = rawToken.trim();
  if (!trimmed || !RAW_TOKEN_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Constructs a validated internal return path pointing back to /invitations/[token].
 * Falls back safely to /dashboard if the token is invalid.
 */
export function buildSafeInvitationReturnPath(
  rawToken: string | null | undefined
): string {
  const validToken = parseRawInvitationToken(rawToken);
  if (!validToken) {
    return '/dashboard';
  }
  const candidate = `/invitations/${validToken}`;
  if (
    !candidate.startsWith('/invitations/') ||
    candidate.startsWith('//') ||
    candidate.includes('\\') ||
    /[\r\n]/.test(candidate)
  ) {
    return '/dashboard';
  }
  return candidate;
}
