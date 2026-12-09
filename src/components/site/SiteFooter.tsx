import Link from 'next/link';

/** Footer for public pages: who runs GuruKool and the legal pages. */
export function SiteFooter() {
  return (
    <footer className="border-t border-gk-hairline bg-white/70">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 px-5 py-8 text-sm text-gk-muted sm:flex-row sm:items-center sm:justify-between">
        <p>GuruKool is run by Softsync Limited.</p>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-2">
          <Link
            href="/privacy"
            className="font-medium text-gk-ink hover:underline"
          >
            Privacy
          </Link>
          <Link
            href="/terms"
            className="font-medium text-gk-ink hover:underline"
          >
            Terms
          </Link>
          <Link
            href="/contact"
            className="font-medium text-gk-ink hover:underline"
          >
            Contact
          </Link>
        </nav>
      </div>
    </footer>
  );
}
