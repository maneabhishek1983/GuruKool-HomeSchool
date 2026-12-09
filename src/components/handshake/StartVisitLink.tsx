'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Handshake } from 'lucide-react';
import { call, HANDSHAKE_ON } from './api';

/** "Start a visit" in the parent header – only for pilot families, flag on. */
export function StartVisitLink() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!HANDSHAKE_ON) {return;}
    call<{ eligible: boolean }>('/api/handshake/code').then(res =>
      setShow(res.ok && res.data.eligible)
    );
  }, []);
  if (!show) {return null;}
  return (
    <Link
      href="/handshake/client"
      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gk-brand bg-white px-4 text-sm font-semibold text-gk-brand transition-colors duration-150 hover:bg-gk-sage-tint"
    >
      <Handshake size={18} strokeWidth={1.75} aria-hidden="true" />
      Start a visit
    </Link>
  );
}
