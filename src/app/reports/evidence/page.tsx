'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { Wordmark } from '@/components/brand/BrandLogo';
import { apiFetch } from '@/lib/api-client';
import {
  AGREEMENT_LABEL,
  formatMinutesShort,
  type EvidenceReport,
  ENTERED_BY_LABEL,
} from '@/lib/evidence/report';
import type { SharedParts } from '@/lib/provider/scopes';
import { termOfMonth } from '@/lib/terms';

const STROKE = 1.75;

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const ukDate = (ymd: string, withWeekday = true) => {
  const [y, m, d] = ymd.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    ...(withWeekday ? { weekday: 'short' } : {}),
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
};

const MID_CHECK: Record<string, string> = {
  passed: 'Passed',
  missed: 'Missed',
  not_due: 'Not due',
  pending: 'Pending',
};

type Child = { id: string; name: string };
type Load =
  | { state: 'idle' | 'loading' }
  | { state: 'error'; message: string; signedOut?: boolean }
  | { state: 'ready'; report: EvidenceReport; extras: ReportExtras };

/** What the report API sends beside the report (migration 030). */
interface ReportExtras {
  term: string;
  parentUpdate: { term: string; body: string; updatedAt: string } | null;
  canWriteUpdate: boolean;
  viewer: { kind: 'provider' | 'council'; name: string } | null;
  /** What the family shared with this viewer (migration 031). */
  shared: SharedParts;
}

const ALL_SHARED: SharedParts = {
  tutors: true,
  verification: true,
  tutorNotes: true,
  lessonNotes: true,
  parentUpdate: true,
  download: true,
};

const NOT_SHARED_LABEL: Array<[keyof SharedParts, string]> = [
  ['tutors', "tutors' names"],
  ['verification', 'how visits were confirmed'],
  ['tutorNotes', "tutors' notes"],
  ['lessonNotes', 'lesson notes'],
  ['parentUpdate', 'the term update'],
  ['download', 'downloads'],
];

function EvidenceReportPage() {
  const params = useSearchParams();
  const [children, setChildren] = useState<Child[] | null>(null);
  const [childId, setChildId] = useState(params.get('child') ?? '');
  // Provider staff open the report from /provider with ?provider=<id>.
  const providerId = params.get('provider');
  const [month, setMonth] = useState(params.get('month') ?? thisMonth());
  const [planned, setPlanned] = useState(params.get('planned') ?? '');
  const [load, setLoad] = useState<Load>({ state: 'idle' });
  const [downloading, setDownloading] = useState(false);

  // Children for the picker
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await apiFetch(
        providerId
          ? `/api/reports/evidence?providerId=${encodeURIComponent(providerId)}`
          : '/api/reports/evidence'
      );
      if (cancelled) {
        return;
      }
      if (res.status === 401) {
        setLoad({
          state: 'error',
          message: 'Sign in to see this report.',
          signedOut: true,
        });
        setChildren([]);
        return;
      }
      if (!res.ok) {
        setLoad({
          state: 'error',
          message:
            res.status === 403
              ? 'Only parents can see visit reports.'
              : 'Your children could not be loaded. Try again.',
        });
        setChildren([]);
        return;
      }
      const body = (await res.json()) as { children: Child[] };
      setChildren(body.children);
      setChildId(prev => prev || body.children[0]?.id || '');
    })();
    return () => {
      cancelled = true;
    };
  }, [providerId]);

  const query = useCallback(
    (extra = '') => {
      const q = new URLSearchParams({ studentId: childId, month });
      if (planned.trim()) {
        q.set('plannedHours', planned.trim());
      }
      return `/api/reports/evidence?${q.toString()}${extra}`;
    },
    [childId, month, planned]
  );

  // The report itself
  useEffect(() => {
    if (!childId || !month) {
      return;
    }
    let cancelled = false;
    setLoad({ state: 'loading' });
    const t = setTimeout(async () => {
      const res = await apiFetch(query());
      if (cancelled) {
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setLoad({
          state: 'error',
          message: body.error ?? 'The report could not be made. Try again.',
        });
        return;
      }
      const body = (await res.json()) as {
        report: EvidenceReport;
      } & Partial<ReportExtras>;
      setLoad({
        state: 'ready',
        report: body.report,
        extras: {
          term: body.term ?? '',
          parentUpdate: body.parentUpdate ?? null,
          canWriteUpdate: !!body.canWriteUpdate,
          viewer: body.viewer ?? null,
          shared: body.shared ?? ALL_SHARED,
        },
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [childId, month, query]);

  const downloadCsv = async () => {
    setDownloading(true);
    try {
      const res = await apiFetch(query('&format=csv'));
      if (!res.ok) {
        throw new Error('csv');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const name =
        load.state === 'ready'
          ? `Visits ${load.report.child.name.replace(/[^A-Za-z0-9 _-]/g, '')} ${month}.csv`
          : `Visits ${month}.csv`;
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setLoad({
        state: 'error',
        message: 'The CSV could not be downloaded. Try again.',
      });
    } finally {
      setDownloading(false);
    }
  };

  const report = load.state === 'ready' ? load.report : null;

  return (
    <div className="min-h-screen bg-gk-canvas text-gk-ink print:bg-white">
      {/* Controls – not printed */}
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
          <label className="text-sm font-semibold">
            Month
            <input
              type="month"
              value={month}
              max={thisMonth()}
              onChange={e => setMonth(e.target.value)}
              className="mt-1 block min-h-[44px] rounded-xl border border-gk-line bg-white px-3 text-base text-gk-ink"
            />
          </label>
          <label className="text-sm font-semibold">
            Planned hours a week{' '}
            <span className="font-normal text-gk-muted">(optional)</span>
            <input
              inputMode="decimal"
              value={planned}
              onChange={e => setPlanned(e.target.value)}
              placeholder="e.g. 10"
              className="mt-1 block min-h-[44px] w-32 rounded-xl border border-gk-line bg-white px-3 text-base text-gk-ink"
            />
          </label>
          <div className="flex gap-2">
            <Link
              href={`/reports/term?${new URLSearchParams({
                ...(providerId ? { provider: providerId } : {}),
                ...(childId ? { child: childId } : {}),
                ...(month ? { term: termOfMonth(month) } : {}),
              }).toString()}`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gk-line bg-white px-4 font-semibold text-gk-ink hover:bg-slate-50"
            >
              Term summary
            </Link>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!report}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gk-brand px-4 font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-50"
            >
              <Printer size={18} strokeWidth={STROKE} aria-hidden="true" />
              Print or save PDF
            </button>
            {(load.state !== 'ready' || load.extras.shared.download) && (
              <button
                type="button"
                onClick={downloadCsv}
                disabled={!report || downloading}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gk-line bg-white px-4 font-semibold text-gk-ink hover:bg-slate-50 disabled:opacity-50"
              >
                <Download size={18} strokeWidth={STROKE} aria-hidden="true" />
                CSV
              </button>
            )}
          </div>
        </div>
      </div>

      <main
        id="main-content"
        className="mx-auto max-w-4xl px-5 py-8 print:max-w-none print:p-0"
      >
        {load.state === 'error' && (
          <div
            role="alert"
            className="rounded-xl bg-gk-err-bg p-4 text-gk-err-fg print:hidden"
          >
            {load.message}{' '}
            {load.signedOut && (
              <Link
                href="/login?next=/reports/evidence"
                className="font-semibold underline"
              >
                Sign in
              </Link>
            )}
          </div>
        )}

        {(load.state === 'loading' || load.state === 'idle') &&
          children?.length !== 0 && (
            <div className="h-64 animate-pulse rounded-2xl bg-white" />
          )}

        {children?.length === 0 && load.state !== 'error' && (
          <p className="rounded-xl bg-white p-6 text-gk-muted">
            {providerId
              ? 'No family has shared a child with you yet.'
              : 'Add a child first; their visits will appear here.'}
          </p>
        )}

        {report && load.state === 'ready' && load.extras.viewer && (
          <p className="mb-4 rounded-xl bg-gk-sage-tint p-4 text-sm text-gk-ink print:hidden">
            You&rsquo;re viewing this as {load.extras.viewer.name}. The family
            shared it with you and can see each time it is opened.
            {(() => {
              const shared = load.extras.shared;
              const hidden = NOT_SHARED_LABEL.filter(([k]) => !shared[k]).map(
                ([, label]) => label
              );
              return hidden.length > 0
                ? ` They chose not to share ${hidden.join(', ')}.`
                : '';
            })()}
          </p>
        )}
        {report && (
          <ReportDocument
            report={report}
            {...(load.state === 'ready'
              ? { extras: load.extras, studentId: childId }
              : {})}
          />
        )}
      </main>
    </div>
  );
}

function ReportDocument({
  report,
  extras,
  studentId,
}: {
  report: EvidenceReport;
  extras?: ReportExtras;
  studentId?: string;
}) {
  const { totals } = report;
  const finished = report.visits.filter(v => !v.open);
  const plannedShown = totals.plannedMinutes !== null;
  const percent =
    plannedShown && totals.plannedMinutes
      ? Math.round((totals.minutes / totals.plannedMinutes) * 100)
      : null;

  return (
    <article className="rounded-2xl bg-white p-6 shadow-gk-card sm:p-10 print:rounded-none print:p-0 print:shadow-none">
      <header className="flex items-start justify-between gap-6 border-b border-gk-hairline pb-5">
        <div>
          <p className="text-sm text-gk-muted">Visit record</p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">
            {report.child.name}
          </h1>
          <p className="text-gk-muted">{report.monthLabel}</p>
        </div>
        <div className="text-right">
          <Wordmark className="text-[20px]" />
          <p className="mt-1 text-xs text-gk-muted">
            Produced{' '}
            {new Date(report.generatedAt).toLocaleString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
        </div>
      </header>

      <dl className="tabular mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div>
          <dt className="text-sm text-gk-muted">Visits</dt>
          <dd className="text-2xl font-semibold">{totals.visits}</dd>
        </div>
        <div>
          <dt className="text-sm text-gk-muted">Time delivered</dt>
          <dd className="text-2xl font-semibold">
            {formatMinutesShort(totals.minutes)}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-gk-muted">
            {plannedShown
              ? totals.monthInProgress
                ? 'Planned so far'
                : 'Planned'
              : 'Agreed by parent'}
          </dt>
          <dd className="text-2xl font-semibold">
            {plannedShown
              ? formatMinutesShort(totals.plannedMinutes as number)
              : `${totals.agreedVisits} of ${totals.visits}`}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-gk-muted">
            {plannedShown ? 'Delivered of planned' : 'Open visits'}
          </dt>
          <dd className="text-2xl font-semibold">
            {plannedShown ? `${percent}%` : totals.openVisits}
          </dd>
        </div>
      </dl>

      {(totals.shortVisits > 0 ||
        totals.openVisits > 0 ||
        totals.lateEndedVisits > 0 ||
        totals.questionedVisits > 0) && (
        <ul className="mt-4 space-y-1 rounded-xl bg-gk-wait-bg p-4 text-sm text-gk-wait-fg">
          {totals.openVisits > 0 && (
            <li>
              {totals.openVisits} visit
              {totals.openVisits === 1 ? ' is' : 's are'} still open and not
              counted in the totals.
            </li>
          )}
          {totals.lateEndedVisits > 0 && (
            <li>
              On {totals.lateEndedVisits} visit
              {totals.lateEndedVisits === 1 ? '' : 's'} the tutor didn&rsquo;t
              check out, and the end time was entered later by hand.
            </li>
          )}
          {totals.shortVisits > 0 && (
            <li>
              {totals.shortVisits} visit{totals.shortVisits === 1 ? '' : 's'}{' '}
              lasted under 2 minutes – possibly a test or a mistaken check-in.
            </li>
          )}
          {totals.questionedVisits > 0 && (
            <li>
              The parent raised a question on {totals.questionedVisits} visit
              {totals.questionedVisits === 1 ? '' : 's'}.
            </li>
          )}
        </ul>
      )}

      {extras &&
        studentId &&
        (extras.parentUpdate || extras.canWriteUpdate) && (
          <ParentUpdate
            key={`${studentId}|${extras.term}`}
            studentId={studentId}
            term={extras.term}
            initial={extras.parentUpdate?.body ?? ''}
            canWrite={extras.canWriteUpdate}
          />
        )}

      {plannedShown && (
        <section className="mt-8 break-inside-avoid">
          <h2 className="font-display text-lg font-semibold">
            Planned and delivered, week by week
          </h2>
          <table className="tabular mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-gk-hairline text-left text-gk-muted">
                <th className="py-2 font-medium">Week of</th>
                <th className="py-2 font-medium">Planned</th>
                <th className="py-2 font-medium">Delivered</th>
                <th className="py-2 font-medium">Difference</th>
              </tr>
            </thead>
            <tbody>
              {report.weeks.map(w => {
                const diff = w.deliveredMinutes - (w.plannedToDateMinutes ?? 0);
                const partial =
                  !w.upcoming && w.schoolDaysElapsed < w.schoolDaysInMonth;
                return (
                  <tr key={w.weekStart} className="border-b border-gk-hairline">
                    <td className="py-2">
                      {ukDate(w.weekStart, false)}
                      {w.schoolDaysInMonth < 5 && (
                        <span className="text-gk-muted">
                          {' '}
                          ({w.schoolDaysInMonth} weekday
                          {w.schoolDaysInMonth === 1 ? '' : 's'} in month)
                        </span>
                      )}
                    </td>
                    <td className="py-2">
                      {formatMinutesShort(w.plannedMinutes ?? 0)}
                    </td>
                    <td className="py-2">
                      {w.upcoming
                        ? '–'
                        : formatMinutesShort(w.deliveredMinutes)}
                    </td>
                    <td
                      className={`py-2 font-semibold ${
                        w.upcoming
                          ? 'font-normal text-gk-muted'
                          : diff < 0
                            ? 'text-gk-err-fg'
                            : 'text-gk-ok-fg'
                      }`}
                    >
                      {w.upcoming ? (
                        'Upcoming'
                      ) : (
                        <>
                          {diff < 0 ? '−' : '+'}
                          {formatMinutesShort(Math.abs(diff))}
                          {partial && (
                            <span className="font-normal text-gk-muted">
                              {' '}
                              so far
                            </span>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-gk-muted">
            Planned hours are as entered for this report (
            {formatMinutesShort(totals.plannedMinutesPerWeek ?? 0)} a week,{' '}
            {formatMinutesShort(totals.plannedMonthMinutes ?? 0)} for the
            month), shared across weekdays; weeks that start or end outside the
            month count only their weekdays inside it.
          </p>
        </section>
      )}

      {report.byTutor.length > 0 && (
        <section className="mt-8 break-inside-avoid">
          <h2 className="font-display text-lg font-semibold">By tutor</h2>
          <ul className="tabular mt-2 text-sm">
            {report.byTutor.map(t => (
              <li
                key={t.tutor}
                className="flex justify-between border-b border-gk-hairline py-2"
              >
                <span>{t.tutor}</span>
                <span>
                  {t.visits} visit{t.visits === 1 ? '' : 's'} ·{' '}
                  {formatMinutesShort(t.minutes)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <h2 className="font-display text-lg font-semibold">Every visit</h2>
        {report.visits.length === 0 ? (
          <p className="mt-2 text-gk-muted">No visits in this month.</p>
        ) : (
          <table className="tabular mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-gk-hairline text-left text-gk-muted">
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 pr-3 font-medium">Time</th>
                <th className="py-2 pr-3 font-medium">Length</th>
                <th className="py-2 pr-3 font-medium">Tutor</th>
                <th className="py-2 pr-3 font-medium">Checked in by</th>
                <th className="py-2 font-medium">Parent</th>
              </tr>
            </thead>
            {report.visits.map(v => (
              <tbody key={v.id} className="break-inside-avoid">
                <tr className="break-inside-avoid align-top">
                  <td className="whitespace-nowrap pt-2 pr-3">
                    {ukDate(v.date)}
                  </td>
                  <td className="whitespace-nowrap pt-2 pr-3">
                    {v.start}–{v.end ?? '…'}
                  </td>
                  <td className="pt-2 pr-3">
                    {v.open ? 'Open' : formatMinutesShort(v.minutes)}
                    {v.short && (
                      <span className="ml-1 whitespace-nowrap rounded bg-gk-wait-bg px-1 text-xs text-gk-wait-fg">
                        under 2 min
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap pt-2 pr-3">{v.tutor}</td>
                  <td className="pt-2 pr-3">
                    {v.method}
                    {v.endTimeEnteredBy && (
                      <span className="block text-xs text-gk-wait-fg">
                        End time entered later by{' '}
                        {ENTERED_BY_LABEL[v.endTimeEnteredBy]}
                      </span>
                    )}
                    {v.midCheck && v.midCheck !== 'not_due' && (
                      <span className="block text-xs text-gk-muted">
                        Mid-visit check: {MID_CHECK[v.midCheck] ?? v.midCheck}
                      </span>
                    )}
                  </td>
                  <td className="pt-2">
                    {AGREEMENT_LABEL[v.agreement]}
                    {v.parentQuestion && (
                      <span className="block text-xs text-gk-muted">
                        “{v.parentQuestion}”
                      </span>
                    )}
                  </td>
                </tr>
                <tr className="break-inside-avoid border-b border-gk-hairline">
                  <td />
                  <td colSpan={5} className="pb-2 pt-1 text-xs text-gk-muted">
                    {v.visitNote ? (
                      <span className="block text-gk-ink">
                        Tutor&rsquo;s note: {v.visitNote}
                        {v.visitNoteLate && (
                          <span className="text-gk-muted"> (added later)</span>
                        )}
                      </span>
                    ) : (
                      !v.open &&
                      (extras?.shared ?? ALL_SHARED).tutorNotes && (
                        <span className="block">No note from the tutor.</span>
                      )
                    )}
                    {v.dayNotes ? (
                      <span className="block">
                        Lesson notes for the day: {v.dayNotes}
                      </span>
                    ) : null}
                  </td>
                </tr>
              </tbody>
            ))}
          </table>
        )}
      </section>

      <footer className="mt-8 border-t border-gk-hairline pt-4 text-xs leading-relaxed text-gk-muted">
        <p>
          How this record is made: start and end times are recorded when the
          tutor checks in and out on GuruKool, by the method shown.
          &ldquo;Agreed by parent&rdquo; means the parent confirmed the visit in
          the app; &ldquo;Not asked&rdquo; means the visit used a method without
          a parent confirmation. The tutor&rsquo;s note is written for each
          visit, up to 48 hours after it ends; &ldquo;added later&rdquo; means
          it was saved more than an hour after the visit. Lesson notes are
          recorded per day, so visits on the same day share them. Times are UK
          time. {finished.length} finished visit
          {finished.length === 1 ? '' : 's'} counted.
        </p>
      </footer>
    </article>
  );
}

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gk-canvas" aria-hidden="true" />
      }
    >
      <EvidenceReportPage />
    </Suspense>
  );
}

/**
 * The parent's own account of the term: written by the parent, read by
 * anyone the report is shared with, printed with the report.
 */
function ParentUpdate({
  studentId,
  term,
  initial,
  canWrite,
}: {
  studentId: string;
  term: string;
  initial: string;
  canWrite: boolean;
}) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [editing, setEditing] = useState(canWrite && !initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch('/api/parent/education-updates', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId, term, body: draft }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? 'Could not save your update. Try again.');
        return;
      }
      setSaved(draft.trim());
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  if (!canWrite && !saved) {
    return null;
  }
  return (
    <section className="mt-8 break-inside-avoid">
      <h2 className="font-display text-lg font-semibold">
        Parent&rsquo;s update, {term}
      </h2>
      {editing ? (
        <div className="print:hidden">
          <label
            htmlFor="parent-update"
            className="mt-2 block text-sm text-gk-muted"
          >
            In your own words: what your child is learning this term, how it is
            going and what comes next. Anyone you share this report with reads
            it.
          </label>
          <textarea
            id="parent-update"
            value={draft}
            maxLength={4000}
            rows={6}
            onChange={e => setDraft(e.target.value)}
            className="mt-2 w-full rounded-lg border border-gk-line bg-white px-3 py-2 text-[15px] text-neutral-900"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy}
              className="min-h-[44px] rounded-lg bg-gk-brand px-4 text-sm font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Save update'}
            </button>
            {saved && (
              <button
                type="button"
                onClick={() => {
                  setDraft(saved);
                  setEditing(false);
                }}
                className="min-h-[44px] rounded-lg px-3 text-sm font-semibold text-gk-muted hover:bg-slate-100"
              >
                Cancel
              </button>
            )}
            <span className="tabular ml-auto text-xs text-gk-subtle">
              {draft.length}/4000
            </span>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-gk-err-fg">
              {error}
            </p>
          )}
        </div>
      ) : (
        <>
          <p className="mt-2 whitespace-pre-line text-[15px]">{saved}</p>
          {canWrite && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="mt-2 text-sm font-semibold text-gk-brand hover:underline print:hidden"
            >
              Change
            </button>
          )}
        </>
      )}
    </section>
  );
}
