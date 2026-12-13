import { isForgottenVisit } from '@/lib/visits/forgotten';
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
  // A visit nobody ended is not delivered time; count it once it is ended.
  if (isForgottenVisit(visit, now)) {
    return 0;
  }
  const start = new Date(visit.check_in_time).getTime();
  const end = visit.check_out_time
    ? new Date(visit.check_out_time).getTime()
    : now;
  return Math.max(0, (end - start) / 60000);
}

/** 2h 09m – compact hours for headline figures. */
export function formatHm(total: number): string {
  const minutes = Math.max(0, Math.round(total));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : `${h}h ${String(m).padStart(2, '0')}m`;
}

/** The English school term a date falls in (approximate, by month). */
export function termLabel(now = new Date()): string {
  const month = now.getMonth(); // 0 = January
  if (month >= 8) return 'Autumn term';
  if (month <= 2) return 'Spring term';
  if (month <= 6) return 'Summer term';
  return 'Summer holidays';
}

/** First day of the current English school term (approximate, by month). */
export function startOfTerm(now = new Date()): Date {
  const y = now.getFullYear();
  const month = now.getMonth();
  if (month >= 8) return new Date(y, 8, 1);
  if (month <= 2) return new Date(y, 0, 1);
  if (month <= 6) return new Date(y, 3, 1);
  return new Date(y, 6, 20);
}
