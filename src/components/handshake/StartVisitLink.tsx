'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Handshake } from 'lucide-react';
import { call, HANDSHAKE_ON, type VisitView } from './api';

/**
 * The parent's handshake button – only for pilot families, flag on.
 * "Start a visit" normally; "End the visit" while a tutor is checked in by
 * handshake. Both open the same code screen; the server decides start or end.
 */
export function StartVisitLink() {
  const [show, setShow] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!HANDSHAKE_ON) {
      return;
    }
    call<{ eligible: boolean }>('/api/handshake/code').then(res =>
      setShow(res.ok && res.data.eligible)
    );
  }, []);

  useEffect(() => {
    if (!show) {
      return;
    }
    const load = () =>
      call<{ visits: VisitView[] }>('/api/handshake/visits').then(res => {
        if (res.ok) {
          setOpen((res.data.visits ?? []).some(v => !v.endedAt));
        }
      });
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [show]);

  if (!show) {
    return null;
  }
  return (
    <Link
      href="/handshake/client"
      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gk-brand bg-white px-4 text-sm font-semibold text-gk-brand transition-colors duration-150 hover:bg-gk-sage-tint"
    >
      <Handshake size={18} strokeWidth={1.75} aria-hidden="true" />
      {open ? 'End the visit' : 'Start a visit'}
    </Link>
  );
}
