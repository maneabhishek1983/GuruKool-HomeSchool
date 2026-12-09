'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Handshake } from 'lucide-react';
import { call, HANDSHAKE_ON, type VisitView } from './api';

/**
 * The parent's handshake button – only for pilot families, flag on.
 * One code screen for every tutor: the server decides, per tutor, whether a
 * scan starts or ends their visit. A badge shows how many are in progress.
 */
export function StartVisitLink() {
  const [show, setShow] = useState(false);
  const [openCount, setOpenCount] = useState(0);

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
          setOpenCount((res.data.visits ?? []).filter(v => !v.endedAt).length);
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
      Visit code
      {openCount > 0 && (
        <span className="rounded-full bg-gk-ok-bg px-2 py-0.5 text-xs font-semibold text-gk-ok-fg">
          {openCount} in progress
        </span>
      )}
    </Link>
  );
}
