import { supabase } from '@/lib/supabase';

/**
 * Sends the signed-in user's access token with every call to this app's own
 * API.
 *
 * API routes identify the caller from `Authorization: Bearer <token>`, but
 * most components call `fetch('/api/…')` with no headers, so the server saw
 * them as signed out. Rather than rely on each of ~40 call sites remembering
 * the header, same-origin `/api/` requests get it added here.
 *
 * Only same-origin `/api/` URLs are touched: the token is never attached to
 * a request for another site.
 */

const PLACEHOLDER_TOKENS = new Set(['', 'null', 'undefined']);

function isOwnApiUrl(url: string): boolean {
  if (url.startsWith('/api/')) {
    return true;
  }
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const parsed = new URL(url, window.location.origin);
    return (
      parsed.origin === window.location.origin &&
      parsed.pathname.startsWith('/api/')
    );
  } catch {
    return false;
  }
}

function hasUsableAuthorization(headers: Headers): boolean {
  const value = headers.get('authorization');
  if (!value) {
    return false;
  }
  const token = value.replace(/^bearer\s*/i, '').trim();
  return !PLACEHOLDER_TOKENS.has(token);
}

async function currentAccessToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/** Build the headers for an API call, adding the access token if missing. */
export async function withAuthHeaders(
  init?: RequestInit,
  base?: Headers
): Promise<Headers> {
  const headers = new Headers(base);
  if (init?.headers) {
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  }
  if (!hasUsableAuthorization(headers)) {
    const token = await currentAccessToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    } else {
      headers.delete('authorization');
    }
  }
  return headers;
}

/** `fetch` for this app's API, with the caller's access token attached. */
export async function apiFetch(
  input: string,
  init?: RequestInit
): Promise<Response> {
  const headers = await withAuthHeaders(init);
  return fetch(input, { ...init, headers });
}

type FetchWithMarker = typeof fetch & { __gkAuthInstalled?: boolean };

/**
 * Wrap `window.fetch` once so plain `fetch('/api/…')` calls are
 * authenticated too. Safe to call repeatedly; does nothing on the server.
 */
export function installApiAuthInterceptor(): void {
  if (typeof window === 'undefined') {
    return;
  }
  const current = window.fetch as FetchWithMarker;
  if (current.__gkAuthInstalled) {
    return;
  }

  const original = current.bind(window);

  const wrapped: FetchWithMarker = async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    if (!isOwnApiUrl(url)) {
      return original(input, init);
    }

    const base =
      typeof input === 'string' || input instanceof URL
        ? undefined
        : input.headers;
    const headers = await withAuthHeaders(init, base);
    return original(input, { ...init, headers });
  };

  wrapped.__gkAuthInstalled = true;
  window.fetch = wrapped;
}
