'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Wifi } from 'lucide-react';
import { Wordmark } from '@/components/brand/BrandLogo';
import { CodeDisplay } from '@/components/handshake/CodeDisplay';
import { ROTATE_MS, type IssuedCode } from '@/components/handshake/api';

/**
 * The stand-in's page. The token is in the #fragment, so it never reaches a
 * server log or a Referer header; it is sent only in the body of the code
 * request.
 */
export default function StandinPage() {
  const [token, setToken] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const [issued, setIssued] = useState<
    (IssuedCode & { standinName: string }) | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setToken(window.location.hash.slice(1) || null);
  }, []);

  const fetchCode = useCallback(async () => {
    if (!token) {return;}
    const res = await fetch('/api/handshake/standin/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, mode: online ? 'online' : 'in_person' }),
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setIssued(data);
      setError(null);
    } else {
      setIssued(null);
      setError(data.error ?? 'This link is not valid.');
    }
  }, [token, online]);

  useEffect(() => {
    if (!token) {return;}
    fetchCode();
    const t = setInterval(fetchCode, ROTATE_MS);
    return () => clearInterval(t);
  }, [token, fetchCode]);

  return (
    <div className="gk-canvas-wash min-h-screen px-4 py-8 text-gk-ink">
      <div className="mx-auto max-w-md">
        <Wordmark className="text-[22px]" />
        <section className="mt-6 rounded-2xl border border-gk-hairline bg-white p-6 shadow-gk-card">
          {token === null ? (
            <p className="text-gk-muted">Open the full link you were sent.</p>
          ) : error ? (
            <p role="alert" className="text-gk-err-fg">
              {error}
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <h1 className="font-display text-lg font-semibold">
                  {issued ? `Hello ${issued.standinName}` : 'Loading…'}
                </h1>
                <label className="inline-flex items-center gap-2 text-sm font-medium">
                  <Wifi size={16} strokeWidth={1.75} aria-hidden="true" />
                  Online
                  <input
                    type="checkbox"
                    role="switch"
                    checked={online}
                    onChange={e => setOnline(e.target.checked)}
                    className="h-5 w-9 accent-[#1B4332]"
                  />
                </label>
              </div>
              <p className="mt-1 text-sm text-gk-muted">
                Show this to the tutor when they arrive and when they leave.
              </p>
              <div className="mt-6">
                {issued && (
                  <CodeDisplay
                    code={issued.code}
                    token={issued.token}
                    issuedAt={issued.issuedAt}
                    rotateMs={ROTATE_MS}
                    online={online}
                  />
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
