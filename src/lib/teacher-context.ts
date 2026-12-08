import '@/lib/server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Server-side helpers that answer two questions every check-in route asks:
 *
 *   1. Which `teachers` rows belong to the signed-in user?
 *   2. Is that teacher assigned to this student?
 *
 * Background on the IDs, because mixing them up is what broke several routes:
 *
 *   - `users.id`     — the sign-in account (same as `auth.users.id`).
 *   - `teachers.id`  — a teacher profile created by one parent. A teacher who
 *                      works for two families has two `teachers` rows, both
 *                      pointing at the same `users.id` through `user_id`.
 *
 *   `teacher_sessions.teacher_id`, `teacher_qr_codes.teacher_id`,
 *   `teacher_biometric_credentials.teacher_id`, `location_verification_log
 *   .teacher_id` and `face_verification_audit.teacher_id` all reference
 *   `teachers.id`. `timesheet_entries.teacher_id` and
 *   `teacher_assignments.teacher_id` reference `users.id`.
 *
 * All functions take the service-role client because they must see rows the
 * caller's own RLS policies hide (for example a teacher profile that is not
 * linked yet).
 */

export interface TeacherRecord {
  id: string;
  user_id: string | null;
  parent_id: string;
  name: string;
  email: string;
}

export interface AuthIdentity {
  id: string;
  email?: string | null;
  /** Set by Supabase once the address has been confirmed. */
  email_confirmed_at?: string | null;
}

export interface StudentRecord {
  id: string;
  name: string;
  parent_id: string;
  grade_level: string | null;
  country: string | null;
  assigned_teachers: string[];
  home_latitude: number | null;
  home_longitude: number | null;
  geofence_radius_meters: number | null;
}

const TEACHER_COLUMNS = 'id, user_id, parent_id, name, email';
const STUDENT_COLUMNS =
  'id, name, parent_id, grade_level, country, assigned_teachers, home_latitude, home_longitude, geofence_radius_meters';

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toStudentRecord(row: Record<string, unknown>): StudentRecord {
  const assigned = row.assigned_teachers;
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    parent_id: String(row.parent_id),
    grade_level: (row.grade_level as string | null) ?? null,
    country: (row.country as string | null) ?? null,
    assigned_teachers: Array.isArray(assigned) ? assigned.map(String) : [],
    home_latitude: toNumberOrNull(row.home_latitude),
    home_longitude: toNumberOrNull(row.home_longitude),
    geofence_radius_meters: toNumberOrNull(row.geofence_radius_meters),
  };
}

/**
 * Every teacher profile that belongs to the signed-in user.
 *
 * A parent creates the profile with the teacher's email before the teacher
 * has an account, so `user_id` starts out empty. When the teacher later signs
 * in with that same, confirmed email address the profile is linked here.
 */
export async function getTeacherRecordsForUser(
  admin: SupabaseClient,
  identity: AuthIdentity
): Promise<TeacherRecord[]> {
  const { data: linked, error } = await admin
    .from('teachers')
    .select(TEACHER_COLUMNS)
    .eq('user_id', identity.id);

  if (error) {
    throw new Error(`Could not load teacher profile: ${error.message}`);
  }

  const records = (linked ?? []) as TeacherRecord[];

  const email = identity.email?.trim();
  if (email && identity.email_confirmed_at) {
    const { data: unlinked } = await admin
      .from('teachers')
      .select(TEACHER_COLUMNS)
      .is('user_id', null)
      .ilike('email', email.replace(/[%_\\]/g, '\\$&'));

    for (const row of (unlinked ?? []) as TeacherRecord[]) {
      const { error: linkError } = await admin
        .from('teachers')
        .update({ user_id: identity.id })
        .eq('id', row.id)
        .is('user_id', null);

      if (!linkError) {
        records.push({ ...row, user_id: identity.id });
      }
    }
  }

  return records;
}

export async function getStudentRecord(
  admin: SupabaseClient,
  studentId: string
): Promise<StudentRecord | null> {
  const { data, error } = await admin
    .from('students')
    .select(STUDENT_COLUMNS)
    .eq('id', studentId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }
  return toStudentRecord(data as Record<string, unknown>);
}

/**
 * The teacher profile to use for a given student, or null when the signed-in
 * teacher is not assigned to that student.
 *
 * Assignment is recorded in three places by different parts of the app; any
 * one of them counts:
 *   - `students.assigned_teachers` (array of `teachers.id`)
 *   - an active row in `teacher_qr_codes`
 *   - an active row in `teacher_assignments` (keyed by `users.id`)
 */
export async function getTeacherForStudent(
  admin: SupabaseClient,
  teachers: TeacherRecord[],
  student: StudentRecord,
  userId: string
): Promise<TeacherRecord | null> {
  if (teachers.length === 0) {
    return null;
  }

  const direct = teachers.find(t => student.assigned_teachers.includes(t.id));
  if (direct) {
    return direct;
  }

  const teacherIds = teachers.map(t => t.id);
  const { data: qrCodes } = await admin
    .from('teacher_qr_codes')
    .select('teacher_id')
    .eq('student_id', student.id)
    .eq('is_active', true)
    .in('teacher_id', teacherIds)
    .limit(1);

  const qrTeacherId = (qrCodes?.[0] as { teacher_id?: string } | undefined)
    ?.teacher_id;
  if (qrTeacherId) {
    return teachers.find(t => t.id === qrTeacherId) ?? null;
  }

  const { data: assignments } = await admin
    .from('teacher_assignments')
    .select('id')
    .eq('teacher_id', userId)
    .eq('student_id', student.id)
    .eq('is_active', true)
    .limit(1);

  if (assignments && assignments.length > 0) {
    // teacher_assignments does not say which profile; prefer the one owned
    // by the student's parent.
    return teachers.find(t => t.parent_id === student.parent_id) ?? null;
  }

  return null;
}

/** All students the signed-in teacher is assigned to, across families. */
export async function getAssignedStudents(
  admin: SupabaseClient,
  teachers: TeacherRecord[],
  userId: string
): Promise<StudentRecord[]> {
  if (teachers.length === 0) {
    return [];
  }

  const teacherIds = teachers.map(t => t.id);
  const students = new Map<string, StudentRecord>();

  for (const teacherId of teacherIds) {
    const { data } = await admin
      .from('students')
      .select(STUDENT_COLUMNS)
      .contains('assigned_teachers', JSON.stringify([teacherId]));
    for (const row of data ?? []) {
      const student = toStudentRecord(row as Record<string, unknown>);
      students.set(student.id, student);
    }
  }

  const extraIds = new Set<string>();

  const { data: qrCodes } = await admin
    .from('teacher_qr_codes')
    .select('student_id')
    .eq('is_active', true)
    .in('teacher_id', teacherIds);
  for (const row of qrCodes ?? []) {
    extraIds.add(String((row as { student_id: string }).student_id));
  }

  const { data: assignments } = await admin
    .from('teacher_assignments')
    .select('student_id')
    .eq('teacher_id', userId)
    .eq('is_active', true);
  for (const row of assignments ?? []) {
    extraIds.add(String((row as { student_id: string }).student_id));
  }

  const missing = [...extraIds].filter(id => !students.has(id));
  if (missing.length > 0) {
    const { data } = await admin
      .from('students')
      .select(STUDENT_COLUMNS)
      .in('id', missing);
    for (const row of data ?? []) {
      const student = toStudentRecord(row as Record<string, unknown>);
      students.set(student.id, student);
    }
  }

  return [...students.values()].sort((a, b) => a.name.localeCompare(b.name));
}
