import '@/lib/server-only';
import type { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import {
  createClient,
  type SupabaseClient,
  type User as SupabaseAuthUser,
} from '@supabase/supabase-js';
import { noStoreFetch } from '@/lib/no-store-fetch';

/**
 * One place that answers "who is calling this API route?".
 *
 * The browser client (`createBrowserClient` from @supabase/ssr) keeps the
 * session in a `base64-` encoded cookie. The older
 * @supabase/auth-helpers-nextjs package cannot parse that cookie, so every
 * route that relied on it saw signed-in users as anonymous. This helper
 * accepts either:
 *
 *   1. `Authorization: Bearer <access token>` — sent by `apiFetch` and by
 *      non-browser callers (tests, mobile, integrations); or
 *   2. the session cookie, read with @supabase/ssr so the encoding matches
 *      what the browser wrote.
 *
 * The returned client carries the caller's identity, so RLS applies to
 * anything queried through it.
 */

export interface RequestAuth {
  authUser: SupabaseAuthUser;
  supabase: SupabaseClient;
  via: 'bearer' | 'cookie';
}

function getSupabaseEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set'
    );
  }
  return { url, anonKey };
}

/** Extract a usable Bearer token, ignoring empty or placeholder values. */
export function getBearerToken(request: NextRequest | Request): string | null {
  const header = request.headers.get('authorization');
  if (!header || !header.toLowerCase().startsWith('bearer ')) {
    return null;
  }
  const token = header.slice(7).trim();
  if (!token || token === 'null' || token === 'undefined') {
    return null;
  }
  return token;
}

function clientFromBearer(token: string): SupabaseClient {
  const { url, anonKey } = getSupabaseEnv();
  return createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: noStoreFetch,
    },
  });
}

function clientFromCookies(): SupabaseClient {
  const { url, anonKey } = getSupabaseEnv();
  const cookieStore = cookies();
  return createServerClient(url, anonKey, {
    global: { fetch: noStoreFetch },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        // Route handlers may refresh the token; server components cannot
        // write cookies, in which case the browser client refreshes instead.
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Read-only cookie store: nothing to do.
        }
      },
    },
  }) as unknown as SupabaseClient;
}

/**
 * Resolve the signed-in user for an API request, or null when nobody is
 * signed in. Never throws for a missing or invalid session.
 */
export async function resolveRequestAuth(
  request: NextRequest | Request
): Promise<RequestAuth | null> {
  const token = getBearerToken(request);
  if (token) {
    const supabase = clientFromBearer(token);
    const { data, error } = await supabase.auth.getUser(token);
    if (!error && data.user) {
      return { authUser: data.user, supabase, via: 'bearer' };
    }
    // A stale Bearer token should not lock out a browser that also holds a
    // valid cookie session, so fall through.
  }

  try {
    const supabase = clientFromCookies();
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user) {
      return { authUser: data.user, supabase, via: 'cookie' };
    }
  } catch {
    // cookies() is unavailable outside a request scope.
  }

  return null;
}
