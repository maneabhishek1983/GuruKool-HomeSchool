'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { DatabaseService } from '@/services/database.service';
import { TimesheetService } from '@/services/timesheet.service';
import type { ShellArea } from './nav';

/** A lesson still open after this long is treated as forgotten, not live. */
const STALE_AFTER_MS = 12 * 60 * 60 * 1000;
const POLL_MS = 30_000;

/** Fired by check-in and check-out screens so the bar updates at once. */
export const LESSON_CHANGED_EVENT = 'gk:lesson-changed';

export function announceLessonChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(LESSON_CHANGED_EVENT));
  }
}

interface LiveLesson {
  key: string;
  childName: string;
  tutorName?: string | undefined;
  startedAt: string;
}

function elapsed(startedAt: string, now: number): string {
  const mins = Math.max(
    0,
    Math.floor((now - new Date(startedAt).getTime()) / 60000)
  );
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function loadTeacherLesson(): Promise<LiveLesson[]> {
  const res = await apiFetch('/api/teacher/dashboard');
  if (!res.ok) {
    return [];
  }
  const data = await res.json();
  const s = data?.activeSession;
  if (!s?.startedAt) {
    return [];
  }
  return [
    {
      key: String(s.id),
      childName: String(s.studentName ?? 'your student'),
      startedAt: String(s.startedAt),
    },
  ];
}

/**
 * Shown at the top of every parent and teacher page while a lesson is open:
 * who, since when and how long so far. Tutors get a Check out button.
 */
export function LiveLessonBar({
  area,
  userId,
}: {
  area: ShellArea;
  userId: string | undefined;
}) {
  const [lessons, setLessons] = useState<LiveLesson[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const names = useRef<{
    students: { id: string; name: string }[];
    teachers: { id: string; userId?: string; name: string }[];
  } | null>(null);
  const pathname = usePathname();

  const refresh = useCallback(async () => {
    if (!userId || (area !== 'parent' && area !== 'teacher')) {
      return;
    }
    try {
      if (area === 'teacher') {
        setLessons(await loadTeacherLesson());
        return;
      }
      if (!names.current) {
        const [students, teachers] = await Promise.all([
          DatabaseService.getStudents(userId),
          DatabaseService.getTeachers(userId),
        ]);
        names.current = { students, teachers };
      }
      const since = new Date(Date.now() - STALE_AFTER_MS);
      const entries = await TimesheetService.getParentTimesheet(userId, since);
      const { students, teachers } = names.current;
      setLessons(
        entries
          .filter(e => e.status === 'checked_in')
          .filter(
            e =>
              Date.now() - new Date(e.check_in_time).getTime() < STALE_AFTER_MS
          )
          .map(e => ({
            key: e.id,
            childName:
              students.find(s => s.id === e.student_id)?.name ?? 'your child',
            tutorName: teachers.find(
              t => t.id === e.teacher_id || t.userId === e.teacher_id
            )?.name,
            startedAt: e.check_in_time,
          }))
      );
    } catch {
      // Keep whatever we last showed; the next poll tries again.
    }
  }, [area, userId]);

  useEffect(() => {
    refresh();
    const poll = setInterval(refresh, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    window.addEventListener(LESSON_CHANGED_EVENT, refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      window.removeEventListener(LESSON_CHANGED_EVENT, refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  // Moving between pages is a good moment to check again. The first run is
  // skipped: the effect above has just loaded.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) {
      return;
    }
    lastPath.current = pathname;
    refresh();
  }, [pathname, refresh]);

  if (lessons.length === 0) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-14 z-20 border-b border-[#173D2F] bg-gk-brand text-white lg:top-0"
    >
      {lessons.map(lesson => (
        <div
          key={lesson.key}
          className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 sm:px-6 lg:px-10"
        >
          <span
            className="relative flex h-2.5 w-2.5 flex-none"
            aria-hidden="true"
          >
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#86EFAC] opacity-70 motion-reduce:hidden" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#86EFAC]" />
          </span>
          <p className="min-w-0 flex-1 text-sm leading-snug">
            <span className="font-semibold">
              {area === 'teacher'
                ? `Lesson with ${lesson.childName}`
                : `${lesson.tutorName ?? 'Tutor'} is with ${lesson.childName}`}
            </span>
            <span className="tabular block text-white/80 sm:ml-2 sm:inline">
              since {clock(lesson.startedAt)} · {elapsed(lesson.startedAt, now)}
            </span>
          </p>
          {area === 'teacher' ? (
            <Link
              href="/teacher/dashboard?tab=checkin"
              className="inline-flex min-h-[40px] flex-none items-center gap-1.5 rounded-xl bg-white px-3.5 text-sm font-semibold text-gk-brand transition-colors duration-150 hover:bg-gk-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <LogOut size={16} strokeWidth={2} aria-hidden="true" />
              Check out
            </Link>
          ) : (
            pathname !== '/parent/dashboard' && (
              <Link
                href="/parent/dashboard"
                className="inline-flex min-h-[40px] flex-none items-center rounded-xl px-3 text-sm font-semibold text-white underline-offset-4 hover:underline"
              >
                View
              </Link>
            )
          )}
        </div>
      ))}
    </div>
  );
}
