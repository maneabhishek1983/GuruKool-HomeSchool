'use client';

import { useCallback, useEffect, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { EndVisitForm } from '@/components/parent/EndVisitForm';
import { isForgottenVisit } from '@/lib/visits/forgotten';

interface Active {
  id: string;
  check_in_time: string;
  student_name: string | null;
}

/**
 * Shown to a tutor whose visit has been open six hours or more: they forgot
 * to check out. They enter when they left, instead of scanning out now and
 * recording every hour since.
 */
export function ForgottenVisitPrompt({
  refreshKey = 0,
  onEnded,
  className = '',
}: {
  refreshKey?: number;
  onEnded?: () => void;
  className?: string;
}) {
  const [visit, setVisit] = useState<Active | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/teacher-sessions/active');
      if (!res.ok) {
        return;
      }
      const body = (await res.json()) as { activeSession: Active | null };
      const open = body.activeSession;
      setVisit(open && isForgottenVisit(open) ? open : null);
    } catch {
      // Optional prompt; stay hidden.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (!visit) {
    return null;
  }

  const started = new Date(visit.check_in_time);
  return (
    <section
      aria-labelledby="forgotten-visit-heading"
      className={`rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card ${className}`}
    >
      <h2
        id="forgotten-visit-heading"
        className="flex items-center gap-2 font-display text-lg font-semibold text-gk-ink"
      >
        <CircleAlert
          className="h-5 w-5 text-gk-err-fg"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        You didn&rsquo;t check out of a visit
      </h2>
      <p className="mt-1 text-sm text-gk-muted">
        Your visit with {visit.student_name ?? 'a child'} started{' '}
        {started.toLocaleDateString('en-GB', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}{' '}
        at{' '}
        {started.toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
        })}{' '}
        and is still open. Enter when you left. The family and the monthly
        report will see that you entered it later.
      </p>
      <div className="mt-4">
        <EndVisitForm
          sessionId={visit.id}
          checkInTime={visit.check_in_time}
          question="When did you leave?"
          hideCancel
          onEnded={() => {
            setVisit(null);
            onEnded?.();
          }}
          onCancel={() => undefined}
        />
      </div>
    </section>
  );
}
