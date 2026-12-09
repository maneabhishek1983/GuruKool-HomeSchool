import Link from 'next/link';
import {
  ClipboardCheck,
  Handshake,
  QrCode,
  ScanFace,
  ShieldCheck,
} from 'lucide-react';
import { Wordmark } from '@/components/brand/BrandLogo';
import { SiteFooter } from '@/components/site/SiteFooter';

const STROKE = 1.75;

/**
 * Public home page. It says what GuruKool does – a trusted record of tutor
 * visits at home – and shows an example record. No reviews, user counts or
 * offers: there are none yet, and invented ones are unlawful.
 */
export default function HomePage() {
  return (
    <div className="min-h-screen bg-gk-canvas text-gk-ink">
      <header className="border-b border-gk-hairline bg-white/80">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5">
          <Link href="/" aria-label="GuruKool home">
            <Wordmark className="text-[22px]" />
          </Link>
          <nav aria-label="Account" className="flex items-center gap-2">
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-sm font-semibold text-gk-ink hover:bg-slate-100"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-gk-brand px-4 text-sm font-semibold text-white hover:bg-gk-brand-hover"
            >
              Create an account
            </Link>
          </nav>
        </div>
      </header>

      <main id="main-content">
        {/* Hero: the promise and the record itself */}
        <section className="mx-auto grid max-w-5xl gap-10 px-5 py-14 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:py-20">
          <div>
            <h1 className="font-display text-[34px] font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[44px]">
              A record you can trust of every tutor visit at home.
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-gk-muted">
              When a tutor or therapist teaches your child at home, GuruKool
              records who came, which child they taught, when they arrived and
              left, and what they covered. The hours add up on their own, ready
              for your records, the tutor&rsquo;s timesheet or the council.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/signup"
                className="inline-flex min-h-[48px] items-center rounded-xl bg-gk-brand px-6 font-semibold text-white hover:bg-gk-brand-hover"
              >
                Create a free account
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-[48px] items-center rounded-xl border border-gk-line bg-white px-6 font-semibold text-gk-ink hover:bg-slate-50"
              >
                Sign in
              </Link>
            </div>
          </div>

          <figure aria-label="Example visit record">
            <div className="rounded-2xl border border-gk-hairline bg-white p-6 shadow-gk-card">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gk-subtle">
                  Visit record
                </p>
                <span className="rounded-full bg-gk-ok-bg px-3 py-1 text-xs font-semibold text-gk-ok-fg">
                  Completed
                </span>
              </div>
              <p className="mt-3 font-display text-xl font-semibold">
                Maths with Amir
              </p>
              <p className="text-sm text-gk-muted">
                Tutor: Ms Patel · In person
              </p>
              <dl className="tabular mt-5 grid grid-cols-3 gap-3 border-t border-gk-hairline pt-4 text-sm">
                <div>
                  <dt className="text-gk-subtle">Arrived</dt>
                  <dd className="text-lg font-semibold">16:02</dd>
                </div>
                <div>
                  <dt className="text-gk-subtle">Left</dt>
                  <dd className="text-lg font-semibold">17:05</dd>
                </div>
                <div>
                  <dt className="text-gk-subtle">Length</dt>
                  <dd className="text-lg font-semibold">63 min</dd>
                </div>
              </dl>
              <ul className="mt-4 space-y-1 text-sm text-gk-muted">
                <li>Checked in and out with Amir&rsquo;s QR card</li>
                <li>Covered: fractions of amounts; next: percentages</li>
              </ul>
            </div>
            <figcaption className="mt-2 text-center text-xs text-gk-subtle">
              An example. Names and times are illustrative.
            </figcaption>
          </figure>
        </section>

        {/* How it works – a real sequence */}
        <section
          aria-labelledby="how"
          className="border-y border-gk-hairline bg-white"
        >
          <div className="mx-auto max-w-5xl px-5 py-14">
            <h2 id="how" className="font-display text-2xl font-semibold">
              How it works
            </h2>
            <ol className="mt-8 grid gap-6 sm:grid-cols-3">
              <li>
                <p className="tabular text-sm font-semibold text-gk-brand">1</p>
                <h3 className="mt-1 font-semibold">
                  Add your child and their tutors
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-gk-muted">
                  Tutors join from your invitation and see only the children
                  they teach.
                </p>
              </li>
              <li>
                <p className="tabular text-sm font-semibold text-gk-brand">2</p>
                <h3 className="mt-1 font-semibold">
                  The tutor checks in at your door
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-gk-muted">
                  By scanning your child&rsquo;s QR card, or with a face check
                  if you choose it. They check out the same way.
                </p>
              </li>
              <li>
                <p className="tabular text-sm font-semibold text-gk-brand">3</p>
                <h3 className="mt-1 font-semibold">You see it as it happens</h3>
                <p className="mt-1 text-sm leading-relaxed text-gk-muted">
                  The visit shows on your phone while it is under way, then with
                  its times and the tutor&rsquo;s notes when it ends.
                </p>
              </li>
            </ol>
            <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-sm text-gk-muted">
              <li className="inline-flex items-center gap-2">
                <Handshake size={18} strokeWidth={STROKE} aria-hidden="true" />
                Visit code on your phone (pilot)
              </li>
              <li className="inline-flex items-center gap-2">
                <QrCode size={18} strokeWidth={STROKE} aria-hidden="true" />
                Child&rsquo;s QR card
              </li>
              <li className="inline-flex items-center gap-2">
                <ScanFace size={18} strokeWidth={STROKE} aria-hidden="true" />
                Optional face check
              </li>
            </ul>
          </div>
        </section>

        {/* Who it is for */}
        <section aria-labelledby="who" className="mx-auto max-w-5xl px-5 py-14">
          <h2 id="who" className="font-display text-2xl font-semibold">
            Who it is for
          </h2>
          <div className="mt-8 grid gap-8 sm:grid-cols-3">
            <div>
              <h3 className="font-semibold">Home-educating families</h3>
              <p className="mt-1 text-sm leading-relaxed text-gk-muted">
                Know who taught what and for how long, without chasing anyone
                for a timesheet.
              </p>
            </div>
            <div>
              <h3 className="font-semibold">Families with an EHC plan</h3>
              <p className="mt-1 text-sm leading-relaxed text-gk-muted">
                Keep a clear record of the support delivered at home, for
                reviews and conversations with the council.
              </p>
            </div>
            <div>
              <h3 className="font-semibold">Tutors and therapists</h3>
              <p className="mt-1 text-sm leading-relaxed text-gk-muted">
                One record of your hours across every family you visit, seen by
                the family as it happens, so there is less to dispute.
              </p>
            </div>
          </div>
        </section>

        {/* New rules – stated carefully */}
        <section aria-labelledby="register" className="bg-gk-sage-tint">
          <div className="mx-auto flex max-w-5xl flex-col gap-4 px-5 py-12 sm:flex-row sm:items-start">
            <ClipboardCheck
              size={28}
              strokeWidth={STROKE}
              aria-hidden="true"
              className="shrink-0 text-gk-brand"
            />
            <div>
              <h2 id="register" className="font-display text-xl font-semibold">
                Registers of children not in school
              </h2>
              <p className="mt-2 max-w-3xl leading-relaxed text-gk-muted">
                The Children&rsquo;s Wellbeing and Schools Act 2026 brings in
                council registers of children not in school in England, which
                ask families about the time their child spends being taught by
                other people. The detailed rules are still out for consultation.
                GuruKool already keeps the hours with each tutor, so the figures
                are there when you need them.
              </p>
            </div>
          </div>
        </section>

        {/* Privacy */}
        <section
          aria-labelledby="privacy"
          className="mx-auto max-w-5xl px-5 py-14"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <ShieldCheck
              size={28}
              strokeWidth={STROKE}
              aria-hidden="true"
              className="shrink-0 text-gk-brand"
            />
            <div>
              <h2 id="privacy" className="font-display text-xl font-semibold">
                Your family&rsquo;s record stays yours
              </h2>
              <ul className="mt-3 space-y-2 text-gk-muted">
                <li>
                  Only your family and the tutors you add can see your records.
                  Nothing is shared with a council or anyone else unless you
                  choose to share it.
                </li>
                <li>
                  Face check is optional. If you use it, we keep an encrypted
                  face descriptor, never a photo, and you can delete it at any
                  time.
                </li>
                <li>No advertising, and we never sell data.</li>
              </ul>
              <p className="mt-4">
                <Link
                  href="/privacy"
                  className="font-semibold text-gk-brand underline"
                >
                  Read the privacy notice
                </Link>
              </p>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
