/**
 * Shapes the admin's list of recent visits: visits still open first, then
 * the rest grouped by the day they started, newest day first.
 */

export interface AdminVisit {
  id: string;
  tutor: string | null;
  child: string | null;
  startedAt: string;
  endedAt: string | null;
  minutes: number | null;
  method: string | null;
}

export interface VisitDay {
  /** yyyy-mm-dd in local time; stable key for React. */
  key: string;
  /** "Today", "Yesterday", "Tue 8 Dec" or "Tue 8 Dec 2025". */
  label: string;
  visits: AdminVisit[];
  totalMinutes: number;
}

/** A finished visit shorter than this is probably a test or a mistake. */
export const SHORT_VISIT_MINUTES = 2;
/** An open visit older than this has probably not been ended. */
export const LONG_OPEN_MINUTES = 3 * 60;

const localKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;

export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const today = localKey(now);
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const key = localKey(d);
  if (key === today) {
    return 'Today';
  }
  if (key === localKey(y)) {
    return 'Yesterday';
  }
  const weekday = d.toLocaleDateString('en-GB', { weekday: 'short' });
  const month = d.toLocaleDateString('en-GB', { month: 'short' });
  const year =
    d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${weekday} ${d.getDate()} ${month}${year}`;
}

/** Minutes so far for an open visit, or the recorded length of a closed one. */
export function visitMinutes(v: AdminVisit, now = Date.now()): number {
  if (v.endedAt) {
    if (typeof v.minutes === 'number') {
      return Math.max(0, v.minutes);
    }
    return Math.max(
      0,
      Math.round(
        (new Date(v.endedAt).getTime() - new Date(v.startedAt).getTime()) /
          60000
      )
    );
  }
  return Math.max(
    0,
    Math.floor((now - new Date(v.startedAt).getTime()) / 60000)
  );
}

export const isShort = (v: AdminVisit) =>
  !!v.endedAt && visitMinutes(v) < SHORT_VISIT_MINUTES;

export const isLongOpen = (v: AdminVisit, now = Date.now()) =>
  !v.endedAt && visitMinutes(v, now) >= LONG_OPEN_MINUTES;

export function groupVisits(
  visits: AdminVisit[],
  now = new Date()
): { open: AdminVisit[]; days: VisitDay[] } {
  const sorted = [...visits].sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  );
  const open = sorted.filter(v => !v.endedAt);
  const days: VisitDay[] = [];
  for (const v of sorted.filter(x => x.endedAt)) {
    const key = localKey(new Date(v.startedAt));
    let group = days.find(g => g.key === key);
    if (!group) {
      group = {
        key,
        label: dayLabel(v.startedAt, now),
        visits: [],
        totalMinutes: 0,
      };
      days.push(group);
    }
    group.visits.push(v);
    group.totalMinutes += visitMinutes(v, now.getTime());
  }
  return { open, days };
}
