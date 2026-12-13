'use client';

import { CircleAlert } from 'lucide-react';
import { EndVisitForm } from '@/components/parent/EndVisitForm';
import type { TimesheetEntry } from '@/services/timesheet.service';
import { formatDay } from './format';

/**
 * Visits nobody checked out of. Each asks when the tutor left; until then
 * the visit counts for nothing in the hours above or in the monthly report.
 */
export function ForgottenVisits({
  visits,
  tutorName,
  childName,
  onChanged,
}: {
  visits: TimesheetEntry[];
  tutorName: (v: TimesheetEntry) => string;
  childName: (v: TimesheetEntry) => string;
  onChanged?: () => void;
}) {
  if (visits.length === 0) {
    return null;
  }
  return (
    <section
      id="forgotten-visits"
      aria-labelledby="forgotten-visits-heading"
      className="scroll-mt-6 rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card"
    >
      <h2
        id="forgotten-visits-heading"
        className="flex items-center gap-2 font-display text-lg font-semibold text-gk-ink"
      >
        <CircleAlert
          className="h-5 w-5 text-gk-err-fg"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        {visits.length === 1
          ? 'A visit was never ended'
          : `${visits.length} visits were never ended`}
      </h2>
      <p className="mt-1 text-sm text-gk-muted">
        The tutor didn&rsquo;t check out, so these visits aren&rsquo;t counted
        in your hours or the monthly report. Enter when the tutor left. The
        report will show that you ended the visit.
      </p>
      <ul className="mt-4 space-y-5">
        {visits.map(v => (
          <li
            key={v.id}
            className="border-t border-gk-hairline pt-4 first:border-0 first:pt-0"
          >
            <p className="mb-2 text-[15px] font-semibold text-gk-ink">
              {tutorName(v)} with {childName(v)}, checked in on{' '}
              {formatDay(v.check_in_time)} at{' '}
              {new Date(v.check_in_time).toLocaleTimeString('en-GB', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
            <EndVisitForm
              sessionId={v.id}
              checkInTime={v.check_in_time}
              onEnded={() => onChanged?.()}
              onCancel={() => undefined}
              hideCancel
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
