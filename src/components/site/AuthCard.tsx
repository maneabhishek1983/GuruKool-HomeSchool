import Link from 'next/link';
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/brand/BrandLogo';
import { SiteFooter } from './SiteFooter';

/** The sign-in family of pages: logo, one card, footer. */
export function AuthCard({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-gk-canvas text-gk-ink">
      <main
        id="main-content"
        className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-12"
      >
        <Link href="/" aria-label="GuruKool home" className="mb-8 self-start">
          <Wordmark className="text-[24px]" />
        </Link>
        <section className="rounded-2xl border border-gk-hairline bg-white p-6 shadow-gk-card sm:p-8">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
            {title}
          </h1>
          {intro && <p className="mt-1 text-gk-muted">{intro}</p>}
          <div className="mt-6">{children}</div>
        </section>
        <p className="mt-6 text-center text-sm text-gk-muted">
          <Link
            href="/login"
            className="font-semibold text-gk-brand hover:underline"
          >
            Back to sign in
          </Link>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}

export const inputClass =
  'block min-h-[48px] w-full rounded-xl border border-gk-line bg-white px-4 text-base focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20';
export const buttonClass =
  'h-12 w-full rounded-xl bg-gk-brand text-base font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover disabled:opacity-60';
