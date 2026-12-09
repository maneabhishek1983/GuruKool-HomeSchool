import Link from 'next/link';
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/brand/BrandLogo';
import { SiteFooter } from './SiteFooter';

/** Plain, readable layout for the privacy notice, terms and contact page. */
export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-gk-canvas text-gk-ink">
      <header className="border-b border-gk-hairline bg-white/80">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-5">
          <Link href="/" aria-label="GuruKool home">
            <Wordmark className="text-[20px]" />
          </Link>
          <Link href="/login" className="text-sm font-semibold text-gk-brand">
            Sign in
          </Link>
        </div>
      </header>
      <main id="main-content" className="mx-auto max-w-3xl px-5 py-10">
        <h1 className="font-display text-3xl font-semibold tracking-[-0.02em]">
          {title}
        </h1>
        {updated && (
          <p className="mt-2 text-sm text-gk-muted">Last updated {updated}</p>
        )}
        <div className="legal mt-8 space-y-5 leading-relaxed text-gk-ink [&_a]:font-medium [&_a]:text-gk-brand [&_a]:underline [&_h2]:mt-10 [&_h2]:font-display [&_h2]:text-xl [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_ul]:space-y-2">
          {children}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
