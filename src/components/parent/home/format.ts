/** "1 h 34 min", "45 min", "0 min". */
export function formatMinutes(total: number): string {
  const minutes = Math.max(0, Math.round(total));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) {
    return `${m} min`;
  }
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** 16:02 in the person's own time zone. */
export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** "Tue 8 Dec". */
export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

/** Monday 00:00 of the current week, local time. */
export function startOfWeek(now = new Date()): Date {
  const d = new Date(now);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - day);
  return d;
}

/** First day of the current month, local time. */
export function startOfMonth(now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/** Minutes a visit lasted (or has lasted so far, if still open). */
export function visitMinutes(
  visit: {
    check_in_time: string;
    check_out_time?: string;
    duration_minutes?: number;
  },
  now = Date.now()
): number {
  if (typeof visit.duration_minutes === 'number' && visit.check_out_time) {
    return visit.duration_minutes;
  }
  const start = new Date(visit.check_in_time).getTime();
  const end = visit.check_out_time
    ? new Date(visit.check_out_time).getTime()
    : now;
  return Math.max(0, (end - start) / 60000);
}
