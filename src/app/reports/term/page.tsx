'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { Wordmark } from '@/components/brand/BrandLogo';
import { apiFetch } from '@/lib/api-client';
import { formatMinutesShort } from '@/lib/evidence/report';
import type { TermSummary } from '@/lib/evidence/term';
import type { SharedParts } from '@/lib/provider/scopes';
import { ParentUpdate } from '@/components/reports/ParentUpdate';
import { adjacentTerm, isTerm, termOfDate } from '@/lib/terms';

const STROKE = 1.75;

interface TermResponse {
  summary: TermSummary;
  parentUpdate: { body: string; updatedAt: string } | null;
  shared: SharedParts;
  viewer: { kind: 'provider' | 'council'; name: string } | null;
  canWriteUpdate?: boolean;
}

type Load =
  | { state: 'idle' | 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; data: TermResponse };

function TermSummaryPage() {
  const params = useSearchParams();
  const providerId = params.get('provider');
  const [children, setChildren] = useState<Array<{
    id: string;
    name: string;
  }> | null>(null);
  const [childId, setChildId] = useState(params.get('child') ?? '');
  const initialTerm = params.get('term') ?? '';
  const [term, setTerm] = useState(
    isTerm(initialTerm) ? initialTerm : termOfDate()
  );
  const [load, setLoad] = useState<Load>({ state: 'idle' });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await apiFetch(
        providerId
          ? `/api/reports/evidence?providerId=${encodeURIComponent(providerId)}`
          : '/api/reports/evidence'
      );
      if (cancelled) {
        return;
      }
      if (!res.ok) {
        setLoad({ state: 'error', message: 'Sign in to see this summary.' });
        return;
      }
      const body = (await res.json()) as {
        children: Array<{ id: string; name: string }>;
      };
      setChildren(body.children);
      setChildId(current => current || body.children[0]?.id || '');
    })();
    return () => {
      cancelled = true;
    };
  }, [providerId]);

  useEffect(() => {
    if (!childId) {
      return;
    }
    let cancelled = false;
    setLoad({ state: 'loading' });
    void (async () => {
      const res = await apiFetch(
        `/api/reports/term?studentId=${encodeURIComponent(childId)}&term=${encodeURIComponent(term)}`
      );
      if (cancelled) {
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setLoad({
          state: 'error',
          message: body.error ?? 'The summary could not be made. Try again.',
        });
        return;
      }
      setLoad({ state: 'ready', data: (await res.json()) as TermResponse });
    })();
    return () => {
      cancelled = true;
    };
  }, [childId, term]);

  const data = load.state === 'ready' ? load.data : null;
  const monthlyHref = (month?: string) =>
    `/reports/evidence?${new URLSearchParams({
      ...(providerId ? { provider: providerId } : {}),
      ...(childId ? { child: childId } : {}),
      ...(month ? { month } : {}),
    }).toString()}`;

  return (
    <div className="min-h-screen bg-gk-canvas text-gk-ink print:bg-white">
      <div className="border-b border-gk-hairline bg-white print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-end gap-4 px-5 py-4">
          <Link
            href={providerId ? '/provider' : '/parent/dashboard'}
            className="mr-auto inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-gk-brand"
          >
            <ArrowLeft size={18} strokeWidth={STROKE} aria-hidden="true" />
            Back
          </Link>
          <label className="text-sm font-semibold">
            Child
            <select
              value={childId}
              onChange={e => setChildId(e.target.value)}
              disabled={!children?.length}
              className="mt-1 block min-h-[44px] rounded-xl border border-gk-line bg-white px-3 text-base text-gk-ink"
            >
              {(children ?? []).map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="text-sm font-semibold">
            Term
            <div className="mt-1 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTerm(t => adjacentTerm(t, -1))}
                aria-label="Previous term"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-gk-line bg-white"
              >
                <ChevronLeft
                  size={18}
                  strokeWidth={STROKE}
                  aria-hidden="true"
                />
              </button>
              <span className="min-w-[8rem] text-center text-base font-normal">
                {term}
              </span>
              <button
                type="button"
                onClick={() => setTerm(t => adjacentTerm(t, 1))}
                aria-label="Next term"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-gk-line bg-white"
              >
                <ChevronRight
                  size={18}
                  strokeWidth={STROKE}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!data}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gk-brand px-4 font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-50"
          >
            <Printer size={18} strokeWidth={STROKE} aria-hidden="true" />
            Print or save PDF
          </button>
        </div>
      </div>

      <main
        id="main-content"
        className="mx-auto max-w-4xl px-5 py-8 print:max-w-none print:p-0"
      >
        {load.state === 'error' && (
          <p
            role="alert"
            className="rounded-xl bg-gk-err-bg p-4 text-gk-err-fg"
          >
            {load.message}
          </p>
        )}
        {load.state === 'loading' && (
          <div className="h-80 animate-pulse rounded-2xl bg-white" />
        )}
        {children?.length === 0 && (
          <p className="rounded-xl bg-white p-6 text-gk-muted">
            {providerId
              ? 'No family has shared a child with you yet.'
              : 'Add a child first; their visits will appear here.'}
          </p>
        )}
        {data?.viewer && (
          <p className="mb-4 rounded-xl bg-gk-sage-tint p-4 text-sm print:hidden">
            You&rsquo;re viewing this as {data.viewer.name}. The family shared
            it with you and can see each time it is opened.
          </p>
        )}
        {data && <TermDocument data={data} monthlyHref={monthlyHref} />}
      </main>
    </div>
  );
}

function TermDocument({
  data,
  monthlyHref,
}: {
  data: TermResponse;
  monthlyHref: (month?: string) => string;
}) {
  const { summary, shared, parentUpdate } = data;
  const { totals } = summary;
  const most = Math.max(1, ...summary.months.map(m => m.minutes));
  const checks = [
    totals.openVisits > 0 &&
      `${totals.openVisits} visit${totals.openVisits === 1 ? ' was' : 's were'} never ended and ${totals.openVisits === 1 ? 'is' : 'are'} not counted.`,
    totals.lateEndedVisits > 0 &&
      `On ${totals.lateEndedVisits} visit${totals.lateEndedVisits === 1 ? '' : 's'} the end time was entered later by hand.`,
    totals.questionedVisits > 0 &&
      `The parent raised a question on ${totals.questionedVisits} visit${totals.questionedVisits === 1 ? '' : 's'}.`,
  ].filter(Boolean) as string[];

  return (
    <article className="rounded-2xl bg-white p-6 shadow-gk-card sm:p-10 print:rounded-none print:p-0 print:shadow-none">
      <header className="flex items-start justify-between gap-6 border-b border-gk-hairline pb-5">
        <div>
          <p className="text-sm text-gk-muted">Term summary</p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
            {summary.child.name}
          </h1>
          <p className="text-gk-muted">
            {summary.term}
            {summary.inProgress && ', so far'}
          </p>
        </div>
        <div className="text-right">
          <Wordmark />
          <p className="mt-1 text-xs text-gk-subtle">
            Made{' '}
            {new Date(summary.generatedAt).toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
        </div>
      </header>

      <dl className="mt-6 grid grid-cols-3 gap-4">
        <div>
          <dt className="text-sm text-gk-muted">Hours</dt>
          <dd className="tabular font-display text-3xl font-semibold">
            {formatMinutesShort(totals.minutes)}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-gk-muted">Visits</dt>
          <dd className="tabular font-display text-3xl font-semibold">
            {totals.visits}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-gk-muted">Weeks with a visit</dt>
          <dd className="tabular font-display text-3xl font-semibold">
            {totals.weeksWithVisits}
            <span className="text-lg font-normal text-gk-muted">
              {' '}
              of {totals.weeksSoFar}
            </span>
          </dd>
        </div>
      </dl>

      {checks.length > 0 && (
        <ul className="mt-4 space-y-1 rounded-xl bg-gk-wait-bg p-4 text-sm text-gk-wait-fg">
          {checks.map(c => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}

      <section className="mt-8 break-inside-avoid">
        <h2 className="font-display text-lg font-semibold">Month by month</h2>
        <ul className="mt-3 space-y-2">
          {summary.months.map(m => (
            <li
              key={m.month}
              className="grid grid-cols-[6rem_1fr_7rem] items-center gap-3 text-sm"
            >
              <Link
                href={monthlyHref(m.month)}
                className="font-semibold text-gk-brand hover:underline print:text-gk-ink print:no-underline"
              >
                {m.label}
              </Link>
              <span className="h-3 rounded-full bg-gk-canvas">
                {!m.future && m.minutes > 0 && (
                  <span
                    className="block h-3 rounded-full bg-gk-brand"
                    style={{ width: `${(m.minutes / most) * 100}%` }}
                  />
                )}
              </span>
              <span className="tabular text-right">
                {m.future ? (
                  <span className="text-gk-subtle">Not started</span>
                ) : (
                  <>
                    {formatMinutesShort(m.minutes)}
                    <span className="text-gk-muted">
                      {' '}
                      ({m.visits} visit{m.visits === 1 ? '' : 's'})
                    </span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {shared.tutors && summary.byTutor.length > 0 && (
        <section className="mt-8 break-inside-avoid">
          <h2 className="font-display text-lg font-semibold">By tutor</h2>
          <table className="tabular mt-3 w-full text-sm">
            <thead className="text-left text-gk-muted">
              <tr>
                <th className="pb-1 font-semibold">Tutor</th>
                <th className="pb-1 text-right font-semibold">Visits</th>
                <th className="pb-1 text-right font-semibold">Hours</th>
              </tr>
            </thead>
            <tbody>
              {summary.byTutor.map(t => (
                <tr key={t.tutor} className="border-t border-gk-hairline">
                  <td className="py-1.5">{t.tutor}</td>
                  <td className="py-1.5 text-right">{t.visits}</td>
                  <td className="py-1.5 text-right">
                    {formatMinutesShort(t.minutes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {shared.lessonNotes && summary.subjects.length > 0 && (
        <section className="mt-8 break-inside-avoid">
          <h2 className="font-display text-lg font-semibold">
            Subjects in the lesson notes
          </h2>
          <p className="text-sm text-gk-muted">
            Days each subject was recorded this term.
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {summary.subjects.map(s => (
              <li
                key={s.subject}
                className="rounded-full bg-gk-canvas px-3 py-1 text-sm"
              >
                {s.subject}{' '}
                <span className="tabular text-gk-muted">{s.days}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(data.canWriteUpdate || (shared.parentUpdate && parentUpdate)) && (
        <ParentUpdate
          key={`${summary.child.id}|${summary.term}`}
          studentId={summary.child.id}
          term={summary.term}
          initial={parentUpdate?.body ?? ''}
          canWrite={!!data.canWriteUpdate}
        />
      )}

      <footer className="mt-10 border-t border-gk-hairline pt-4 text-xs text-gk-muted">
        Figures come from tutors&rsquo; check-ins and check-outs recorded in
        GuruKool. Visits never ended are not counted. Weeks run Monday to Sunday
        and include school holidays. For each visit, see the monthly reports.
      </footer>
    </article>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <TermSummaryPage />
    </Suspense>
  );
}
