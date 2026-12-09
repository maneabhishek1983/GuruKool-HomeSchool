'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/**
 * The rotating code: six digits and a QR image of the token, with a
 * countdown to the next one. The values come from the server; nothing is
 * generated here.
 */
export function CodeDisplay({
  code,
  token,
  issuedAt,
  rotateMs,
  online,
}: {
  code: string;
  token: string;
  issuedAt: string;
  rotateMs: number;
  online: boolean;
}) {
  const [qr, setQr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(token, {
      margin: 1,
      width: 240,
      errorCorrectionLevel: 'M',
    })
      .then(url => !cancelled && setQr(url))
      .catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const left = Math.max(
    0,
    Math.ceil((new Date(issuedAt).getTime() + rotateMs - now) / 1000)
  );
  const total = rotateMs / 1000;
  const r = 20;
  const circ = 2 * Math.PI * r;

  return (
    <div className="flex flex-col items-center">
      {!online && (
        <div className="rounded-2xl bg-white p-3 shadow-gk-card ring-1 ring-gk-hairline">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="Visit QR code" width={240} height={240} />
          ) : (
            <div className="h-[240px] w-[240px] animate-pulse rounded-xl bg-slate-100" />
          )}
        </div>
      )}
      <p
        className="tabular mt-5 font-display text-5xl font-semibold tracking-[0.18em] text-gk-ink"
        aria-label={`Code ${code.split('').join(' ')}`}
      >
        {code.slice(0, 3)}
        <span className="mx-2 text-gk-line-strong">·</span>
        {code.slice(3)}
      </p>
      <div className="mt-4 flex items-center gap-3 text-sm text-gk-muted">
        <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
          <circle
            cx="24"
            cy="24"
            r={r}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth="4"
          />
          <circle
            cx="24"
            cy="24"
            r={r}
            fill="none"
            stroke="#1B4332"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${(circ * left) / total} ${circ}`}
            transform="rotate(-90 24 24)"
          />
        </svg>
        <span className="tabular" aria-live="off">
          New code in {left}s
        </span>
      </div>
    </div>
  );
}
