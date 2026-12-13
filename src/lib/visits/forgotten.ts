/**
 * Visits nobody ended.
 *
 * A visit still open six hours after check-in was almost certainly never
 * checked out of. Its running time is not a delivered hour, so totals leave
 * it out and the parent is asked when the tutor actually left.
 */
export const FORGOTTEN_AFTER_MINUTES = 6 * 60;

/** Longest visit a parent can record when ending one by hand. */
export const MAX_VISIT_HOURS = 24;

export function isForgottenVisit(
  visit: { check_in_time: string; check_out_time?: string | null },
  now: number = Date.now()
): boolean {
  if (visit.check_out_time) {
    return false;
  }
  const start = new Date(visit.check_in_time).getTime();
  return now - start >= FORGOTTEN_AFTER_MINUTES * 60 * 1000;
}

/** `YYYY-MM-DDTHH:mm` in local time, the format datetime-local inputs use. */
export function toLocalInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Suggested end time: now if the visit started recently, otherwise one hour
 * after check-in, so a visit left open for days is not counted for days.
 */
export function defaultEndTime(
  checkInTime: string,
  now: number = Date.now()
): Date {
  const start = new Date(checkInTime).getTime();
  return now - start <= FORGOTTEN_AFTER_MINUTES * 60 * 1000
    ? new Date(now)
    : new Date(start - (start % 60000) + 60 * 60 * 1000);
}

/** Check-in time without its seconds, as the time box shows it. */
function toMinute(iso: string): number {
  const ms = new Date(iso).getTime();
  return ms - (ms % 60000);
}

export function describeLength(checkInTime: string, endValue: string): string {
  // The time box holds whole minutes, so compare whole minutes: a 14:28:40
  // check-in and a 15:28 end is one hour, not 59 minutes.
  const minutes = Math.round(
    (new Date(endValue).getTime() - toMinute(checkInTime)) / 60000
  );
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return 'The end time must be after the check-in.';
  }
  if (minutes > MAX_VISIT_HOURS * 60) {
    return `That is longer than ${MAX_VISIT_HOURS} hours. Enter the time the tutor actually left.`;
  }
  const hours = Math.floor(minutes / 60);
  return `This records ${hours > 0 ? `${hours}h ` : ''}${minutes % 60}m.`;
}
