import '@/lib/server-only';
import { closeHandshakeVisitForSession } from '@/lib/handshake/visit-sync';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * The single place that writes check-ins and check-outs to
 * `teacher_sessions`.
 *
 * The QR, face and device-biometric routes each used to write their own
 * shape of row, and they disagreed: different timestamp columns, status
 * values the table's CHECK constraint rejects, and `users.id` where
 * `teachers.id` is required. Every route now goes through here so a session
 * looks the same however the teacher was verified, and time recording reads
 * one consistent set of columns.
 *
 * Column contract (enforced again by the `normalise_teacher_session` trigger
 * in migration 024, so rows written elsewhere end up the same):
 *   - `session_start` / `check_in_time`   — when the teacher checked in
 *   - `session_end` / `check_out_time`    — when the teacher checked out
 *   - `duration_minutes`, `total_hours`   — set on check-out
 *   - `status`                            — 'checked-in' | 'checked-out'
 *   - `session_type`                      — 'sign_in' until checked out
 */

export type VerificationMethod =
  | 'qr_code'
  | 'face_recognition'
  | 'biometric'
  | 'manual'
  // Two-phone handshake pilot (migration 027 widens the CHECK).
  | 'handshake';

export interface SessionLocation {
  latitude?: number | undefined;
  longitude?: number | undefined;
  accuracy?: number | undefined;
  address?: string | undefined;
  distanceMeters?: number | undefined;
  verified?: boolean | undefined;
}

export interface TeacherSessionRow {
  id: string;
  teacher_id: string;
  student_id: string;
  parent_id: string;
  session_type: string;
  session_start: string;
  session_end: string | null;
  duration_minutes: number | null;
  total_hours: number | null;
  status: string;
  notes: string | null;
  qr_code_used: string | null;
  verification_method: string | null;
  location: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  [key: string]: unknown;
}

export interface OpenSessionInput {
  teacherId: string;
  studentId: string;
  parentId: string;
  method: VerificationMethod;
  teacherName?: string | undefined;
  studentName?: string | undefined;
  qrCodeId?: string | undefined;
  /** What was taught, used to pick the hourly rate. Defaults to 'General'. */
  subject?: string | undefined;
  confidence?: number | undefined;
  biometricVerified?: boolean | undefined;
  location?: SessionLocation | undefined;
  notes?: string | undefined;
}

export interface CloseSessionInput {
  location?: SessionLocation | undefined;
  notes?: string | undefined;
  /** Defaults to now. Used when a parent closes a forgotten session. */
  endedAt?: Date | undefined;
}

export class SessionConflictError extends Error {
  constructor(
    message: string,
    public readonly session: TeacherSessionRow | null = null
  ) {
    super(message);
    this.name = 'SessionConflictError';
  }
}

function locationJson(location?: SessionLocation): Record<string, unknown> {
  if (!location) {
    return {};
  }
  const json: Record<string, unknown> = {};
  if (location.latitude !== undefined) {
    json.latitude = location.latitude;
  }
  if (location.longitude !== undefined) {
    json.longitude = location.longitude;
  }
  if (location.accuracy !== undefined) {
    json.accuracy = location.accuracy;
  }
  if (location.address !== undefined) {
    json.address = location.address;
  }
  return json;
}

/** Minutes between two instants, never negative. */
export function minutesBetween(start: Date, end: Date): number {
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
}

/**
 * The teacher's open session, if any. A teacher can only be in one place, so
 * this is per teacher profile rather than per student.
 */
export async function findOpenSession(
  db: SupabaseClient,
  teacherIds: string | string[]
): Promise<TeacherSessionRow | null> {
  const ids = Array.isArray(teacherIds) ? teacherIds : [teacherIds];
  if (ids.length === 0) {
    return null;
  }

  const { data, error } = await db
    .from('teacher_sessions')
    .select('*')
    .in('teacher_id', ids)
    .is('session_end', null)
    .order('session_start', { ascending: false })
    .limit(1);

  if (error) {
    throw new Error(`Could not read sessions: ${error.message}`);
  }
  return ((data ?? [])[0] as TeacherSessionRow | undefined) ?? null;
}

/** Record a check-in. Throws SessionConflictError if one is already open. */
export async function openSession(
  db: SupabaseClient,
  input: OpenSessionInput
): Promise<TeacherSessionRow> {
  const existing = await findOpenSession(db, input.teacherId);
  if (existing) {
    throw new SessionConflictError(
      'You already have an active session. Please check out first.',
      existing
    );
  }

  const now = new Date().toISOString();
  const row: Record<string, unknown> = {
    teacher_id: input.teacherId,
    student_id: input.studentId,
    parent_id: input.parentId,
    session_type: 'sign_in',
    session_start: now,
    check_in_time: now,
    status: 'checked-in',
    verification_method: input.method,
    verification_status: 'verified',
    biometric_verified: input.biometricVerified ?? false,
    location_verified: input.location?.verified ?? false,
    location: locationJson(input.location),
    notes: input.notes ?? '',
  };

  if (input.teacherName) {
    row.teacher_name = input.teacherName;
  }
  if (input.studentName) {
    row.student_name = input.studentName;
  }
  if (input.qrCodeId) {
    row.qr_code_used = input.qrCodeId;
  }
  if (input.subject?.trim()) {
    row.subject = input.subject.trim();
  }
  if (input.confidence !== undefined) {
    row.verification_confidence = Math.min(1, Math.max(0, input.confidence));
  }
  if (input.location?.latitude !== undefined) {
    row.check_in_latitude = input.location.latitude;
  }
  if (input.location?.longitude !== undefined) {
    row.check_in_longitude = input.location.longitude;
  }
  if (input.location?.accuracy !== undefined) {
    row.check_in_accuracy_meters = input.location.accuracy;
  }
  if (input.location?.address !== undefined) {
    row.check_in_address = input.location.address;
  }
  if (input.location?.distanceMeters !== undefined) {
    row.check_in_distance_meters = input.location.distanceMeters;
  }

  const { data, error } = await db
    .from('teacher_sessions')
    .insert(row)
    .select('*')
    .single();

  if (error || !data) {
    // 23505: the one-open-session-per-teacher index caught a double submit.
    if (error?.code === '23505') {
      throw new SessionConflictError(
        'You already have an active session. Please check out first.'
      );
    }
    throw new Error(
      `Failed to create session: ${error?.message ?? 'no row returned'}`
    );
  }

  return data as TeacherSessionRow;
}

/** Record a check-out on an open session. */
export async function closeSession(
  db: SupabaseClient,
  session: Pick<TeacherSessionRow, 'id' | 'session_start' | 'notes'>,
  input: CloseSessionInput = {}
): Promise<TeacherSessionRow> {
  const startedAt = new Date(session.session_start);
  let endedAt = input.endedAt ?? new Date();
  if (endedAt.getTime() <= startedAt.getTime()) {
    // timesheet_entries requires check-out strictly after check-in.
    endedAt = new Date(startedAt.getTime() + 1000);
  }

  const durationMinutes = minutesBetween(startedAt, endedAt);
  const update: Record<string, unknown> = {
    session_end: endedAt.toISOString(),
    check_out_time: endedAt.toISOString(),
    duration_minutes: durationMinutes,
    total_hours: Math.round((durationMinutes / 60) * 100) / 100,
    status: 'checked-out',
    session_type: 'sign_out',
  };

  if (input.notes) {
    update.notes = session.notes
      ? `${session.notes}\n${input.notes}`
      : input.notes;
  }
  if (input.location?.latitude !== undefined) {
    update.check_out_latitude = input.location.latitude;
  }
  if (input.location?.longitude !== undefined) {
    update.check_out_longitude = input.location.longitude;
  }
  if (input.location?.accuracy !== undefined) {
    update.check_out_accuracy_meters = input.location.accuracy;
  }
  if (input.location?.address !== undefined) {
    update.check_out_address = input.location.address;
  }
  if (input.location?.distanceMeters !== undefined) {
    update.check_out_distance_meters = input.location.distanceMeters;
  }

  const { data, error } = await db
    .from('teacher_sessions')
    .update(update)
    .eq('id', session.id)
    .is('session_end', null)
    .select('*')
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to end session: ${error.message}`);
  }
  if (!data) {
    throw new SessionConflictError('This session has already been ended.');
  }

  const closed = data as TeacherSessionRow;
  if (closed.verification_method === 'handshake' && closed.session_end) {
    // Keep the handshake record in step, however the session was ended.
    await closeHandshakeVisitForSession(db, closed.id, closed.session_end);
  }
  return closed;
}

/**
 * The shape the dashboards consume. It mirrors `timesheet_entries` so the
 * same components can render a live session and a stored timesheet line.
 */
export function toTimesheetEntry(session: TeacherSessionRow) {
  return {
    id: session.id,
    teacher_id: session.teacher_id,
    student_id: session.student_id,
    parent_id: session.parent_id,
    check_in_time: session.session_start,
    check_out_time: session.session_end ?? null,
    duration_minutes: session.duration_minutes,
    location: session.location ?? {},
    notes: session.notes ?? '',
    qr_code_id: session.qr_code_used ?? '',
    status: session.session_end ? 'checked_out' : 'checked_in',
    verification_method: session.verification_method ?? 'qr_code',
    teacher_name: (session.teacher_name as string | null) ?? null,
    student_name: (session.student_name as string | null) ?? null,
    created_at: session.created_at,
    updated_at: session.updated_at,
  };
}

/* ------------------------------------------------------------------ */
/* Visit notes (migration 028)                                         */
/* ------------------------------------------------------------------ */

/** Longest note a tutor can save. Matches the CHECK in migration 028. */
export const VISIT_NOTE_MAX = 1000;

/** How long after a visit ends the tutor can still write or change its note. */
export const VISIT_NOTE_WINDOW_HOURS = 48;

export class VisitNoteError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 404 | 409
  ) {
    super(message);
    this.name = 'VisitNoteError';
  }
}

/** Visits the tutor finished in the last 48 hours, newest first. */
export async function recentFinishedVisits(
  db: SupabaseClient,
  teacherIds: string[],
  now: Date = new Date(),
  limit = 5
): Promise<TeacherSessionRow[]> {
  if (teacherIds.length === 0) {
    return [];
  }
  const since = new Date(
    now.getTime() - VISIT_NOTE_WINDOW_HOURS * 3600 * 1000
  ).toISOString();
  const { data, error } = await db
    .from('teacher_sessions')
    .select('*')
    .in('teacher_id', teacherIds)
    .gte('session_end', since)
    .order('session_end', { ascending: false })
    .limit(limit);
  if (error) {
    throw new Error(`Could not read visits: ${error.message}`);
  }
  return (data ?? []) as TeacherSessionRow[];
}

/**
 * Save the tutor's note on one of their finished visits. Only the tutor who
 * ran the visit can write it, and only for 48 hours after it ended, so the
 * report can be trusted as a record made at the time. An empty note clears it.
 */
export async function saveVisitNote(
  db: SupabaseClient,
  input: {
    sessionId: string;
    teacherIds: string[];
    note: string;
    now?: Date;
  }
): Promise<TeacherSessionRow> {
  const now = input.now ?? new Date();
  const note = input.note.trim();
  if (note.length > VISIT_NOTE_MAX) {
    throw new VisitNoteError(
      `A note can be up to ${VISIT_NOTE_MAX} characters.`,
      400
    );
  }

  const { data: found, error: readError } = await db
    .from('teacher_sessions')
    .select('id, teacher_id, session_end')
    .eq('id', input.sessionId)
    .maybeSingle();
  if (readError) {
    throw new Error(`Could not read the visit: ${readError.message}`);
  }
  const session = found as {
    id: string;
    teacher_id: string;
    session_end: string | null;
  } | null;
  if (!session || !input.teacherIds.includes(session.teacher_id)) {
    throw new VisitNoteError('Visit not found.', 404);
  }
  if (!session.session_end) {
    throw new VisitNoteError('End the visit before adding a note.', 409);
  }
  const endedAt = new Date(session.session_end).getTime();
  if (now.getTime() - endedAt > VISIT_NOTE_WINDOW_HOURS * 3600 * 1000) {
    throw new VisitNoteError(
      `Notes can only be added within ${VISIT_NOTE_WINDOW_HOURS} hours of the visit.`,
      409
    );
  }

  const { data, error } = await db
    .from('teacher_sessions')
    .update({
      visit_note: note || null,
      visit_note_updated_at: now.toISOString(),
    })
    .eq('id', session.id)
    .select('*')
    .maybeSingle();
  if (error || !data) {
    throw new Error(
      `Could not save the note: ${error?.message ?? 'no row returned'}`
    );
  }
  return data as TeacherSessionRow;
}
