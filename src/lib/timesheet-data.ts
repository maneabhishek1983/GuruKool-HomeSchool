import '@/lib/server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Builds the time record shown to teachers and parents.
 *
 * `teacher_sessions` is the source of truth: every check-in and check-out
 * lands there whichever way the teacher was verified. Rows that exist only
 * in the older `timesheet_entries` table are merged in so history recorded
 * before the tables were joined up is not lost.
 */

export interface TimesheetScope {
  /** `teachers.id` values — a teacher's own profiles. */
  teacherIds?: string[];
  /** `users.id` of the teacher, for legacy `timesheet_entries` rows. */
  teacherUserId?: string;
  /** `users.id` of the parent. */
  parentId?: string;
}

export interface TimesheetRange {
  from: Date;
  to: Date;
}

export interface TimesheetLine {
  id: string;
  teacherId: string;
  teacherName: string;
  studentId: string;
  studentName: string;
  parentId: string;
  subject: string;
  checkInTime: string;
  checkOutTime: string | null;
  durationMinutes: number | null;
  hours: number | null;
  status: 'checked_in' | 'checked_out';
  verificationMethod: string;
  locationVerified: boolean;
  notes: string;
  /** The tutor's own note about the visit (migration 028), or null. */
  visitNote: string | null;
  /** Hourly rate applied, or null when it could not be determined. */
  rate: number | null;
  currency: string | null;
  /** hours × rate, or null when there is no single applicable rate. */
  amount: number | null;
}

export interface TimesheetTotals {
  sessions: number;
  openSessions: number;
  minutes: number;
  hours: number;
  /** Sum of amounts per currency, e.g. { GBP: 240 }. */
  amounts: Record<string, number>;
  /** Completed sessions that have no rate, so are missing from `amounts`. */
  sessionsWithoutRate: number;
}

export interface TimesheetResult {
  entries: TimesheetLine[];
  totals: TimesheetTotals;
}

interface RateRow {
  teacher_id: string;
  subject: string | null;
  rate_type: string | null;
  rate_amount: number | string;
  currency: string | null;
  is_active: boolean | null;
  effective_date: string | null;
  end_date: string | null;
}

interface TeacherLookup {
  id: string;
  name: string;
  user_id: string | null;
  hourly_rate: number | string | null;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Choose the hourly rate for a session.
 *
 * A rate is only returned when there is exactly one sensible answer: a rate
 * for the session's subject, a single active rate, or several rates that
 * all agree. Guessing between different rates would put a wrong figure on a
 * timesheet, so that case returns null and the amount is left blank.
 */
export function pickHourlyRate(
  rates: RateRow[],
  subject: string,
  sessionDate: Date,
  fallbackHourlyRate: number | null
): { rate: number; currency: string | null } | null {
  const day = sessionDate.toISOString().slice(0, 10);
  const applicable = rates.filter(rate => {
    if (rate.is_active === false) {
      return false;
    }
    if ((rate.rate_type ?? 'hourly') !== 'hourly') {
      return false;
    }
    if (rate.effective_date && rate.effective_date > day) {
      return false;
    }
    if (rate.end_date && rate.end_date < day) {
      return false;
    }
    return Number(rate.rate_amount) > 0;
  });

  const bySubject = applicable.filter(
    rate =>
      (rate.subject ?? '').trim().toLowerCase() === subject.trim().toLowerCase()
  );
  const candidates = bySubject.length > 0 ? bySubject : applicable;

  if (candidates.length > 0) {
    const first = candidates[0];
    const allAgree = candidates.every(
      rate =>
        Number(rate.rate_amount) === Number(first?.rate_amount) &&
        (rate.currency ?? null) === (first?.currency ?? null)
    );
    if (first && allAgree) {
      return {
        rate: Number(first.rate_amount),
        currency: first.currency ?? null,
      };
    }
    return null;
  }

  if (fallbackHourlyRate && fallbackHourlyRate > 0) {
    return { rate: fallbackHourlyRate, currency: null };
  }
  return null;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

async function selectIn<T>(
  db: SupabaseClient,
  table: string,
  columns: string,
  column: string,
  values: string[]
): Promise<T[]> {
  const rows: T[] = [];
  for (const group of chunk([...new Set(values)], 100)) {
    const { data } = await db.from(table).select(columns).in(column, group);
    rows.push(...((data ?? []) as unknown as T[]));
  }
  return rows;
}

export async function loadTimesheet(
  db: SupabaseClient,
  scope: TimesheetScope,
  range: TimesheetRange
): Promise<TimesheetResult> {
  const fromIso = range.from.toISOString();
  const toIso = range.to.toISOString();

  // --- Sessions (source of truth) -----------------------------------------
  let sessionRows: Array<Record<string, unknown>> = [];
  const hasTeacherScope = (scope.teacherIds?.length ?? 0) > 0;
  if (hasTeacherScope || scope.parentId) {
    let query = db
      .from('teacher_sessions')
      .select('*')
      .gte('session_start', fromIso)
      .lte('session_start', toIso)
      .order('session_start', { ascending: false })
      .limit(1000);
    if (hasTeacherScope) {
      query = query.in('teacher_id', scope.teacherIds as string[]);
    }
    if (scope.parentId) {
      query = query.eq('parent_id', scope.parentId);
    }
    const { data, error } = await query;
    if (error) {
      throw new Error(`Could not load sessions: ${error.message}`);
    }
    sessionRows = (data ?? []) as Array<Record<string, unknown>>;
  }

  // --- Legacy timesheet entries not backed by a session -------------------
  let legacyRows: Array<Record<string, unknown>> = [];
  if (scope.teacherUserId || scope.parentId) {
    let query = db
      .from('timesheet_entries')
      .select('*')
      .gte('check_in_time', fromIso)
      .lte('check_in_time', toIso)
      .order('check_in_time', { ascending: false })
      .limit(1000);
    if (scope.teacherUserId) {
      query = query.eq('teacher_id', scope.teacherUserId);
    }
    if (scope.parentId) {
      query = query.eq('parent_id', scope.parentId);
    }
    const { data } = await query;
    const sessionIds = new Set(sessionRows.map(row => String(row.id)));
    legacyRows = ((data ?? []) as Array<Record<string, unknown>>).filter(
      row => !sessionIds.has(String(row.id))
    );
  }

  // --- Lookups -------------------------------------------------------------
  const studentIds = [
    ...sessionRows.map(row => String(row.student_id)),
    ...legacyRows.map(row => String(row.student_id)),
  ];
  const students = await selectIn<{ id: string; name: string }>(
    db,
    'students',
    'id, name',
    'id',
    studentIds
  );
  const studentName = new Map(students.map(s => [s.id, s.name]));

  const teacherProfileIds = sessionRows.map(row => String(row.teacher_id));
  const teachersById = await selectIn<TeacherLookup>(
    db,
    'teachers',
    'id, name, user_id, hourly_rate',
    'id',
    teacherProfileIds
  );
  const teacherById = new Map(teachersById.map(t => [t.id, t]));

  // Legacy rows carry users.id; map them to a profile owned by that parent.
  const legacyUserIds = legacyRows.map(row => String(row.teacher_id));
  const teachersByUser = await selectIn<TeacherLookup & { parent_id: string }>(
    db,
    'teachers',
    'id, name, user_id, hourly_rate, parent_id',
    'user_id',
    legacyUserIds
  );

  const allTeacherIds = [
    ...teachersById.map(t => t.id),
    ...teachersByUser.map(t => t.id),
  ];
  const rates = await selectIn<RateRow>(
    db,
    'teacher_rates',
    'teacher_id, subject, rate_type, rate_amount, currency, is_active, effective_date, end_date',
    'teacher_id',
    allTeacherIds
  );
  const ratesByTeacher = new Map<string, RateRow[]>();
  for (const rate of rates) {
    const list = ratesByTeacher.get(rate.teacher_id) ?? [];
    list.push(rate);
    ratesByTeacher.set(rate.teacher_id, list);
  }

  // --- Build lines ---------------------------------------------------------
  const buildLine = (input: {
    id: string;
    teacher: TeacherLookup | undefined;
    teacherIdFallback: string;
    teacherNameFallback: string | null;
    studentId: string;
    studentNameFallback: string | null;
    parentId: string;
    subject: string;
    checkIn: string;
    checkOut: string | null;
    durationMinutes: number | null;
    method: string;
    locationVerified: boolean;
    notes: string;
    visitNote: string | null;
  }): TimesheetLine => {
    const closed = input.checkOut !== null;
    let minutes = input.durationMinutes;
    if (closed && (minutes === null || Number.isNaN(minutes))) {
      minutes = Math.max(
        0,
        Math.round(
          (new Date(input.checkOut as string).getTime() -
            new Date(input.checkIn).getTime()) /
            60000
        )
      );
    }
    const hours = closed && minutes !== null ? round2(minutes / 60) : null;

    const picked = input.teacher
      ? pickHourlyRate(
          ratesByTeacher.get(input.teacher.id) ?? [],
          input.subject,
          new Date(input.checkIn),
          input.teacher.hourly_rate ? Number(input.teacher.hourly_rate) : null
        )
      : null;

    return {
      id: input.id,
      teacherId: input.teacher?.id ?? input.teacherIdFallback,
      teacherName:
        input.teacher?.name ?? input.teacherNameFallback ?? 'Teacher',
      studentId: input.studentId,
      studentName:
        studentName.get(input.studentId) ??
        input.studentNameFallback ??
        'Student',
      parentId: input.parentId,
      subject: input.subject,
      checkInTime: input.checkIn,
      checkOutTime: input.checkOut,
      durationMinutes: closed ? minutes : null,
      hours,
      status: closed ? 'checked_out' : 'checked_in',
      verificationMethod: input.method,
      locationVerified: input.locationVerified,
      notes: input.notes,
      visitNote: input.visitNote,
      rate: picked?.rate ?? null,
      currency: picked?.currency ?? null,
      amount: picked && hours !== null ? round2(hours * picked.rate) : null,
    };
  };

  const entries: TimesheetLine[] = [];

  for (const row of sessionRows) {
    entries.push(
      buildLine({
        id: String(row.id),
        teacher: teacherById.get(String(row.teacher_id)),
        teacherIdFallback: String(row.teacher_id),
        teacherNameFallback: (row.teacher_name as string | null) ?? null,
        studentId: String(row.student_id),
        studentNameFallback: (row.student_name as string | null) ?? null,
        parentId: String(row.parent_id),
        subject: ((row.subject as string | null) ?? 'General') || 'General',
        checkIn: String(row.session_start ?? row.check_in_time),
        checkOut: (row.session_end as string | null) ?? null,
        durationMinutes:
          row.duration_minutes === null || row.duration_minutes === undefined
            ? null
            : Number(row.duration_minutes),
        method: (row.verification_method as string | null) ?? 'qr_code',
        locationVerified: row.location_verified === true,
        notes: (row.notes as string | null) ?? '',
        visitNote: (row.visit_note as string | null | undefined) ?? null,
      })
    );
  }

  for (const row of legacyRows) {
    const parentId = String(row.parent_id);
    const userId = String(row.teacher_id);
    const teacher =
      teachersByUser.find(
        t => t.user_id === userId && t.parent_id === parentId
      ) ?? teachersByUser.find(t => t.user_id === userId);
    entries.push(
      buildLine({
        id: String(row.id),
        teacher,
        teacherIdFallback: userId,
        teacherNameFallback: null,
        studentId: String(row.student_id),
        studentNameFallback: null,
        parentId,
        subject: 'General',
        checkIn: String(row.check_in_time),
        checkOut: (row.check_out_time as string | null) ?? null,
        durationMinutes:
          row.duration_minutes === null || row.duration_minutes === undefined
            ? null
            : Number(row.duration_minutes),
        method: 'qr_code',
        locationVerified: false,
        notes: (row.notes as string | null) ?? '',
        visitNote: null,
      })
    );
  }

  entries.sort(
    (a, b) =>
      new Date(b.checkInTime).getTime() - new Date(a.checkInTime).getTime()
  );

  // --- Totals --------------------------------------------------------------
  const completed = entries.filter(entry => entry.status === 'checked_out');
  const minutes = completed.reduce(
    (sum, entry) => sum + (entry.durationMinutes ?? 0),
    0
  );
  const amounts: Record<string, number> = {};
  let sessionsWithoutRate = 0;
  for (const entry of completed) {
    if (entry.amount === null) {
      sessionsWithoutRate += 1;
      continue;
    }
    const currency = entry.currency ?? 'UNSPECIFIED';
    amounts[currency] = round2((amounts[currency] ?? 0) + entry.amount);
  }

  return {
    entries,
    totals: {
      sessions: completed.length,
      openSessions: entries.length - completed.length,
      minutes,
      hours: round2(minutes / 60),
      amounts,
      sessionsWithoutRate,
    },
  };
}
