'use client';

import { useEffect, useState } from 'react';

const OWN_BUILD = process.env.NEXT_PUBLIC_BUILD_ID || 'local';
const CHECK_EVERY_MS = 5 * 60 * 1000;

/**
 * A page left open, or a phone that resumes an old tab, keeps running the
 * code it loaded. This checks the deployed version when the page comes back
 * into view (and every few minutes) and offers a reload when it changed.
 */
export default function UpdateBanner() {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (OWN_BUILD === 'local') {
      return;
    }
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        const body = (await res.json()) as { buildId?: string };
        if (!cancelled && body.buildId && body.buildId !== OWN_BUILD) {
          setStale(true);
        }
      } catch {
        // Offline or the check failed: try again later.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void check();
      }
    };
    void check();
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, []);

  if (!stale) {
    return null;
  }
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 bg-blue-700 px-4 py-3 text-sm text-white shadow-lg"
    >
      <span>A new version of GuruKool is ready.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-md bg-white px-3 py-1 font-semibold text-blue-700"
      >
        Update now
      </button>
    </div>
  );
}
