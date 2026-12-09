'use client';

import { CalendarCheck, Clock, LogIn, LogOut } from 'lucide-react';
import { formatMinutes } from '@/components/parent/home/format';

const STROKE = 1.75;

interface TeacherDashboardHeroProps {
  teacherName?: string;
  activeSessions?: number;
  /** Hours this week, as a decimal (3.5 = 3 h 30 min). */
  totalHours?: number;
  /** True until the first figures arrive; the stats show placeholders. */
  loading?: boolean;
  upcomingSession?: {
    studentName: string;
    time: string;
  };
  onCheckIn?: () => void;
  onViewSchedule?: () => void;
  className?: string;
}

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) {
    return 'Good morning';
  }
  if (h < 18) {
    return 'Good afternoon';
  }
  return 'Good evening';
}

/** The tutor's Today card: greeting, this week's figures and Check in/out. */
export default function TeacherDashboardHero({
  teacherName,
  activeSessions = 0,
  totalHours = 0,
  loading = false,
  upcomingSession,
  onCheckIn,
  onViewSchedule,
  className = '',
}: TeacherDashboardHeroProps) {
  const checkedIn = activeSessions > 0;
  const firstName = teacherName?.split(' ')[0];

  return (
    <section
      aria-labelledby="tutor-today"
      className={`rounded-2xl bg-gk-brand p-6 text-white sm:p-8 ${className}`}
    >
      <h2
        id="tutor-today"
        className="font-display text-2xl font-semibold tracking-[-0.02em] sm:text-3xl"
      >
        {greeting()}
        {firstName ? `, ${firstName}` : ''}
      </h2>
      <p className="mt-1 text-white/75">
        {new Date().toLocaleDateString('en-GB', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })}
      </p>

      <dl className="tabular mt-6 grid grid-cols-2 gap-3" aria-busy={loading}>
        <div className="rounded-xl bg-white/10 p-4">
          <dt className="text-sm text-white/75">Visits open now</dt>
          <dd className="mt-1 text-2xl font-semibold">
            {loading ? (
              <span className="inline-block h-7 w-8 animate-pulse rounded bg-white/20" />
            ) : (
              activeSessions
            )}
          </dd>
        </div>
        <div className="rounded-xl bg-white/10 p-4">
          <dt className="text-sm text-white/75">This week</dt>
          <dd className="mt-1 text-2xl font-semibold">
            {loading ? (
              <span className="inline-block h-7 w-20 animate-pulse rounded bg-white/20" />
            ) : (
              formatMinutes(totalHours * 60)
            )}
          </dd>
        </div>
      </dl>

      {upcomingSession && (
        <p className="mt-4 flex items-center gap-2 text-white/85">
          <Clock size={18} strokeWidth={STROKE} aria-hidden="true" />
          Next: {upcomingSession.studentName}, {upcomingSession.time}
        </p>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        {onCheckIn && (
          <button
            type="button"
            onClick={onCheckIn}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-white px-5 font-semibold text-gk-brand hover:bg-gk-canvas"
          >
            {checkedIn ? (
              <LogOut size={20} strokeWidth={STROKE} aria-hidden="true" />
            ) : (
              <LogIn size={20} strokeWidth={STROKE} aria-hidden="true" />
            )}
            {checkedIn ? 'Check out' : 'Check in'}
          </button>
        )}
        {onViewSchedule && (
          <button
            type="button"
            onClick={onViewSchedule}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-white/40 px-5 font-semibold text-white hover:bg-white/10"
          >
            <CalendarCheck size={20} strokeWidth={STROKE} aria-hidden="true" />
            Your visits
          </button>
        )}
      </div>
    </section>
  );
}
