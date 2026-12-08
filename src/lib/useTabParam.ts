'use client';

import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

/**
 * A page's current tab, kept in the address (`?tab=…`) so the app menu can
 * link straight to it and the back button works. Returns the tab and a
 * setter, like useState.
 */
export function useTabParam<T extends string>(
  tabs: readonly T[],
  fallback: T
): [T, (tab: T) => void] {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = searchParams.get('tab');
  const tab = (tabs as readonly string[]).includes(raw ?? '')
    ? (raw as T)
    : fallback;

  const setTab = useCallback(
    (next: T) => {
      const params = new URLSearchParams(searchParams.toString());
      if (next === fallback) {
        params.delete('tab');
      } else {
        params.set('tab', next);
      }
      const query = params.toString();
      router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [fallback, pathname, router, searchParams]
  );

  return [tab, setTab];
}
