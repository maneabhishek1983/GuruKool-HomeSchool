'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthContext } from '@/lib/authContext';
import { Wordmark } from '@/components/brand/BrandLogo';

/** Signed-in page for the given roles; anyone else is sent to sign in. */
export function RoleGate({
  roles,
  title,
  back,
  children,
}: {
  roles: Array<'parent' | 'teacher' | 'admin'>;
  title: string;
  back: string;
  children: (role: 'parent' | 'teacher' | 'admin') => React.ReactNode;
}) {
  const { user, isLoading } = useAuthContext();
  const router = useRouter();
  const pathname = usePathname();
  const allowed = user && roles.includes(user.role as 'parent');

  useEffect(() => {
    if (!isLoading && !user) {
      router.push(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [isLoading, user, router, pathname]);

  return (
    <div className="gk-canvas-wash min-h-screen text-gk-ink">
      <header className="flex h-14 items-center justify-between border-b border-gk-hairline bg-white/80 px-4 backdrop-blur sm:px-6">
        <Link href={back} aria-label="Back to the dashboard">
          <Wordmark className="text-[20px]" />
        </Link>
        <Link href={back} className="text-sm font-semibold text-gk-brand">
          Back
        </Link>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:py-8">
        <h1 className="mb-6 font-display text-[26px] font-semibold tracking-[-0.02em]">
          {title}
        </h1>
        {isLoading || !user ? (
          <div className="h-64 animate-pulse rounded-2xl bg-white" />
        ) : allowed ? (
          children(user.role as 'parent' | 'teacher' | 'admin')
        ) : (
          <p className="rounded-2xl border border-gk-hairline bg-white p-6 text-gk-muted">
            This page is for {roles.join(' or ')} accounts.
          </p>
        )}
      </main>
    </div>
  );
}
