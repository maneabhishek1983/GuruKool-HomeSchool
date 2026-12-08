/**
 * `fetch` that never uses Next.js's data cache.
 *
 * Next.js caches `fetch` calls made on the server. Supabase queries are
 * `fetch` calls, and a route that never reads cookies (for example one
 * authenticated by a Bearer token) had its database reads served from that
 * cache – a teacher who had just checked in was told they had no active
 * session. Every server-side Supabase client must use this.
 */
export const noStoreFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, cache: 'no-store' });
