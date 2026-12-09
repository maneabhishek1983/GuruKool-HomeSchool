'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  Fingerprint,
  Handshake,
  PenLine,
  QrCode,
  ScanFace,
  type LucideIcon,
} from 'lucide-react';
import {
  groupVisits,
  isLongOpen,
  isShort,
  visitMinutes,
  type AdminVisit,
} from '@/lib/admin/visit-groups';

const STROKE = 1.75;

const METHOD: Record<string, { label: string; icon: LucideIcon }> = {
  qr_code: { label: 'QR code', icon: QrCode },
  face_recognition: { label: 'Face', icon: ScanFace },
  biometric: { label: 'Fingerprint', icon: Fingerprint },
  handshake: { label: 'Visit code', icon: Handshake },
  manual: { label: 'Manual', icon: PenLine },
};

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });

/** "1 h 21 min", "19 min", "0 min". */
const length = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
};

function Method({ method }: { method: string | null }) {
  const m = METHOD[method ?? ''];
  if (!m) {
    return <span>Unknown method</span>;
  }
  const Icon = m.icon;
  return (
    <span className="inline-flex items-center gap-1">
      <Icon size={14} strokeWidth={STROKE} aria-hidden="true" />
      {m.label}
    </span>
  );
}

function Who({ v }: { v: AdminVisit }) {
  return (
    <p className="truncate font-semibold text-gk-ink">
      {v.tutor ?? 'Tutor'}
      <span className="font-normal text-gk-muted"> with </span>
      {v.child ?? 'a child'}
    </p>
  );
}

/**
 * The admin's recent visits: what is happening now, then one block per day.
 * `compact` (on the Overview tab) shows only the open visits and the two
 * latest days, with a link to the full list.
 */
export function VisitTimeline({
  visits,
  compact = false,
}: {
  visits: AdminVisit[];
  compact?: boolean;
}) {
  if (visits.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-gk-line-strong bg-white p-5 text-sm text-gk-muted">
        No visits recorded yet.
      </p>
    );
  }

  const now = new Date();
  const { open, days } = groupVisits(visits, now);
  const shownDays = compact ? days.slice(0, 2) : days;

  return (
    <div className="space-y-6">
      {open.length > 0 && (
        <section aria-labelledby="visits-now">
          <h3
            id="visits-now"
            className="mb-2 flex items-center gap-2 text-sm font-semibold text-gk-ink"
          >
            <span
              className="h-2 w-2 rounded-full bg-gk-ok-fg"
              aria-hidden="true"
            />
            Happening now
          </h3>
          <ul className="space-y-2">
            {open.map(v => {
              const long = isLongOpen(v, now.getTime());
              return (
                <li
                  key={v.id}
                  className={`rounded-2xl border p-4 ${
                    long
                      ? 'border-gk-wait-fg/30 bg-gk-wait-bg'
                      : 'border-gk-hairline bg-gk-sage-tint'
                  }`}
                >
                  <Who v={v} />
                  <p className="tabular mt-1 flex flex-wrap gap-x-3 text-sm text-gk-muted">
                    <span>
                      Since {clock(v.startedAt)} ·{' '}
                      {length(visitMinutes(v, now.getTime()))} so far
                    </span>
                    <Method method={v.method} />
                  </p>
                  {long && (
                    <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-gk-wait-fg">
                      <AlertTriangle
                        size={16}
                        strokeWidth={STROKE}
                        aria-hidden="true"
                      />
                      Open for over 3 hours – it may not have been ended
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {shownDays.map(day => (
        <section key={day.key} aria-label={day.label}>
          <h3 className="tabular mb-2 flex items-baseline justify-between text-sm">
            <span className="font-semibold text-gk-ink">{day.label}</span>
            <span className="text-gk-muted">
              {day.visits.length} {day.visits.length === 1 ? 'visit' : 'visits'}{' '}
              · {length(day.totalMinutes)}
            </span>
          </h3>
          <ul className="divide-y divide-gk-hairline overflow-hidden rounded-2xl border border-gk-hairline bg-white">
            {day.visits.map(v => {
              const short = isShort(v);
              return (
                <li key={v.id} className="flex items-start gap-3 p-4">
                  <span className="tabular w-[5.5rem] shrink-0 pt-0.5 text-sm text-gk-muted">
                    {clock(v.startedAt)}–{clock(v.endedAt as string)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Who v={v} />
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gk-muted">
                      <Method method={v.method} />
                      {short && (
                        <span className="rounded-full bg-gk-wait-bg px-2 py-0.5 text-xs font-semibold text-gk-wait-fg">
                          Under 2 min
                        </span>
                      )}
                    </p>
                  </div>
                  <span className="tabular shrink-0 pt-0.5 text-sm font-semibold text-gk-ink">
                    {length(visitMinutes(v))}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {compact && days.length > shownDays.length && (
        <p>
          <Link
            href="/admin/dashboard?tab=visits"
            className="text-sm font-semibold text-gk-brand hover:underline"
          >
            All visits
          </Link>
        </p>
      )}
    </div>
  );
}
