'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

/**
 * A way into /provider for people who work for a provider. Shows nothing
 * for everyone else. `variant="bar"` is the thin strip on phones.
 */
export function ProviderLink({
  userId,
  variant = 'side',
}: {
  userId: string | undefined;
  variant?: 'side' | 'bar';
}) {
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setName(null);
      return;
    }
    let cancelled = false;
    apiFetch('/api/provider?summary=1')
      .then(res => (res.ok ? res.json() : null))
      .then(
        (body: { memberships?: Array<{ providerName: string }> } | null) => {
          if (!cancelled) {
            const list = body?.memberships ?? [];
            setName(
              list.length === 0
                ? null
                : list.length === 1
                  ? (list[0]?.providerName ?? null)
                  : `${list.length} providers`
            );
          }
        }
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!name) {
    return null;
  }

  if (variant === 'bar') {
    return (
      <Link
        href="/provider"
        className="flex min-h-[44px] items-center gap-2 border-b border-gk-hairline bg-gk-sage-tint px-4 text-sm font-semibold text-gk-brand lg:hidden"
      >
        <Building2 size={16} strokeWidth={1.75} aria-hidden="true" />
        Open provider view: {name}
      </Link>
    );
  }
  return (
    <Link
      href="/provider"
      className="mb-3 flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] text-gk-muted hover:bg-slate-100/80 hover:text-gk-ink"
    >
      <Building2 size={20} strokeWidth={1.75} aria-hidden="true" />
      <span className="min-w-0 truncate">Provider: {name}</span>
    </Link>
  );
}
