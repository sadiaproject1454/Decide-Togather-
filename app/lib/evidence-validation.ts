export const MAX_EVIDENCE_URLS = 10;
export const MAX_EVIDENCE_URL_LENGTH = 500;

export type EvidenceValidationResult =
  | {
      title: string;
      description: string | null;
      sourceUrls: string[];
    }
  | {
      error: string;
    };

/**
 * Validates and normalizes Evidence fields (title, description, and up to 10 unique HTTP/HTTPS URLs).
 * Shared between Server Actions and client-side form checks so rules never drift.
 */
export function validateEvidenceInputs(
  titleRaw: string,
  descriptionRaw: string,
  sourceUrlsRaw: string[]
): EvidenceValidationResult {
  const title = titleRaw.trim();
  const descriptionText = descriptionRaw.trim();

  if (!title || title.length < 2) {
    return { error: 'Evidence title must be at least 2 characters.' };
  }
  if (title.length > 200) {
    return { error: 'Evidence title must be 200 characters or fewer.' };
  }
  if (descriptionText.length > 2000) {
    return { error: 'Description must be 2000 characters or fewer.' };
  }

  const normalizedUrls: string[] = [];
  const seen = new Set<string>();

  for (const rawEntry of sourceUrlsRaw) {
    const trimmed = rawEntry.trim();
    if (!trimmed) {
      continue;
    }

    if (trimmed.length > MAX_EVIDENCE_URL_LENGTH) {
      return {
        error: `Each source URL must be ${MAX_EVIDENCE_URL_LENGTH} characters or fewer.`,
      };
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return {
        error: `Please enter a valid URL for "${trimmed}" (e.g. https://example.com/report).`,
      };
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        error: `Invalid URL "${trimmed}". Only http:// and https:// URLs are allowed.`,
      };
    }

    if (parsed.username || parsed.password) {
      return {
        error: `URLs must not include embedded credentials ("${trimmed}").`,
      };
    }

    if (!parsed.hostname) {
      return {
        error: `Please enter a valid URL with a domain name for "${trimmed}".`,
      };
    }

    const canonicalUrl = parsed.toString();
    if (seen.has(canonicalUrl)) {
      return {
        error: `Duplicate URL detected ("${trimmed}"). Please remove duplicate links.`,
      };
    }

    if (normalizedUrls.length >= MAX_EVIDENCE_URLS) {
      return {
        error: `You can add at most ${MAX_EVIDENCE_URLS} source URLs per evidence.`,
      };
    }

    seen.add(canonicalUrl);
    normalizedUrls.push(canonicalUrl);
  }

  return {
    title,
    description: descriptionText || null,
    sourceUrls: normalizedUrls,
  };
}

/**
 * Validates and sanitizes an external URL before rendering it in an <a href>.
 */
export function getSafeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Formats an external HTTP/HTTPS URL into a concise, human-readable label.
 */
export function formatReadableUrlLabel(rawUrl: string, maxLength = 48): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./i, '');
    const pathAndQuery =
      (parsed.pathname === '/' ? '' : parsed.pathname) + parsed.search + parsed.hash;
    const combined = pathAndQuery ? `${host}${pathAndQuery}` : host;

    if (combined.length <= maxLength) {
      return combined;
    }
    return `${combined.slice(0, maxLength - 1)}…`;
  } catch {
    return rawUrl.length <= maxLength ? rawUrl : `${rawUrl.slice(0, maxLength - 1)}…`;
  }
}
