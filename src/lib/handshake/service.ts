import '@/lib/server-only';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  getAssignedStudents,
  getTeacherForStudent,
  getTeacherRecordsForUser,
  type TeacherRecord,
} from '@/lib/teacher-context';
import {
  closeSession,
  openSession,
  SessionConflictError,
  type SessionLocation,
  type TeacherSessionRow,
} from '@/services/teacher-session-recorder';
import {
  CODE_TTL_MS,
  isPilotFamily,
  LOCKOUT_MS,
  MAX_FAILED_ATTEMPTS,
  MID_CHECK_MAX_MS,
  MID_CHECK_MIN_MS,
  MID_CHECK_WINDOW_MS,
} from './config';
import {
  hashCode,
  newQrToken,
  newSixDigitCode,
  randomMs,
  sha256,
} from './crypto';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type HandshakeMode = 'in_person' | 'online';
export type MidCheckStatus = 'pending' | 'passed' | 'missed' | 'not_due';

export interface HandshakeCodeRow {
  id: string;
  parent_id: string;
  code_hash: string;
  token_hash: string;
  mode: HandshakeMode;
  shown_by: string | null;
  standin_link_id: string | null;
  issued_at: string;
  expires_at: string;
  used_at: string | null;
  used_by_teacher_id: string | null;
  used_for: string | null;
}

export interface HandshakeVisitRow {
  id: string;
  session_id: string;
  parent_id: string;
  teacher_id: string;
  student_id: string;
  mode: HandshakeMode;
  shown_by: string | null;
  start_code_id: string;
  mid_check_code_id: string | null;
  end_code_id: string | null;
  started_at: string;
  mid_check_due_at: string;
  mid_check_status: MidCheckStatus;
  mid_check_at: string | null;
  ended_at: string | null;
  start_location: Record<string, unknown> | null;
  end_location: Record<string, unknown> | null;
  client_response: 'agree' | 'question' | null;
  client_question: string | null;
  client_response_at: string | null;
  created_at: string;
}

/** What both the family and the teacher see. */
export interface HandshakeVisitView {
  id: string;
  sessionId: string;
  familyId: string;
  teacherId: string;
  teacherName: string | null;
  studentId: string;
  studentName: string | null;
  mode: HandshakeMode;
  shownBy: string | null;
  startedAt: string;
  midCheck: {
    status: MidCheckStatus;
    dueAt: string;
    windowEndsAt: string;
    at: string | null;
    /** True while the teacher should scan for the mid-visit check. */
    dueNow: boolean;
  };
  endedAt: string | null;
  durationMinutes: number | null;
  clientResponse: 'agree' | 'question' | null;
  clientQuestion: string | null;
  clientResponseAt: string | null;
}

export class HandshakeError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'HandshakeError';
  }
}

const iso = (ms: number) => new Date(ms).toISOString();

/* ------------------------------------------------------------------ */
/* Codes                                                               */
/* ------------------------------------------------------------------ */

export interface IssuedCode {
  code: string;
  token: string;
  mode: HandshakeMode;
  issuedAt: string;
  expiresAt: string;
}

/** Make a fresh code for a family. Only the hashes are stored. */
export async function issueCode(
  db: SupabaseClient,
  input: {
    parentId: string;
    mode: HandshakeMode;
    shownBy?: string | null | undefined;
    standinLinkId?: string | null | undefined;
    now?: number | undefined;
  }
): Promise<IssuedCode> {
  if (!isPilotFamily(input.parentId)) {
    throw new HandshakeError(
      404,
      'NOT_IN_PILOT',
      'Handshake is not available for this family.'
    );
  }
  const now = input.now ?? Date.now();
  const code = newSixDigitCode();
  const token = newQrToken();
  const row = {
    parent_id: input.parentId,
    code_hash: hashCode(code),
    token_hash: hashCode(token),
    mode: input.mode,
    shown_by: input.shownBy ?? null,
    standin_link_id: input.standinLinkId ?? null,
    issued_at: iso(now),
    expires_at: iso(now + CODE_TTL_MS),
  };
  const { error } = await db.from('handshake_codes').insert(row);
  if (error) {
    throw new Error(`Could not issue a code: ${error.message}`);
  }
  return {
    code,
    token,
    mode: input.mode,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
  };
}

/* ------------------------------------------------------------------ */
/* Idempotency                                                         */
/* ------------------------------------------------------------------ */

export type IdempotencyClaim =
  | { state: 'claimed' }
  | { state: 'done'; httpStatus: number; response: unknown }
  | { state: 'pending' };

/**
 * Claim (user, key) before doing anything with side effects. The primary key
 * makes the claim atomic, so of two identical requests only one proceeds; the
 * other gets the first one's stored answer (or 'pending' while it runs).
 */
export async function claimIdempotency(
  db: SupabaseClient,
  userId: string,
  key: string
): Promise<IdempotencyClaim> {
  const { error } = await db
    .from('handshake_idempotency')
    .insert({ user_id: userId, key, status: 'pending' });
  if (!error) {
    return { state: 'claimed' };
  }
  if (error.code !== '23505') {
    throw new Error(`Could not record the request: ${error.message}`);
  }
  const { data } = await db
    .from('handshake_idempotency')
    .select('status, http_status, response')
    .eq('user_id', userId)
    .eq('key', key)
    .maybeSingle();
  const row = data as {
    status: string;
    http_status: number | null;
    response: unknown;
  } | null;
  if (row?.status === 'done') {
    return {
      state: 'done',
      httpStatus: row.http_status ?? 200,
      response: row.response,
    };
  }
  return { state: 'pending' };
}

export async function finishIdempotency(
  db: SupabaseClient,
  userId: string,
  key: string,
  httpStatus: number,
  response: unknown
): Promise<void> {
  await db
    .from('handshake_idempotency')
    .update({ status: 'done', http_status: httpStatus, response })
    .eq('user_id', userId)
    .eq('key', key);
}

/* ------------------------------------------------------------------ */
/* Attempts                                                            */
/* ------------------------------------------------------------------ */

async function isLockedOut(
  db: SupabaseClient,
  userId: string,
  now: number
): Promise<boolean> {
  const { data } = await db
    .from('handshake_attempts')
    .select('id')
    .eq('teacher_user_id', userId)
    .eq('ok', false)
    .gte('created_at', iso(now - LOCKOUT_MS))
    .limit(MAX_FAILED_ATTEMPTS);
  return (data ?? []).length >= MAX_FAILED_ATTEMPTS;
}

async function recordAttempt(
  db: SupabaseClient,
  userId: string,
  ok: boolean,
  now: number
) {
  await db
    .from('handshake_attempts')
    .insert({ teacher_user_id: userId, ok, created_at: iso(now) });
}

/* ------------------------------------------------------------------ */
/* Visits                                                              */
/* ------------------------------------------------------------------ */

/** The mid-visit check status as of `now` (a missed window is settled lazily). */
export function settledMidCheck(
  visit: Pick<
    HandshakeVisitRow,
    'mid_check_status' | 'mid_check_due_at' | 'ended_at'
  >,
  now: number
): MidCheckStatus {
  if (visit.mid_check_status !== 'pending') {
    return visit.mid_check_status;
  }
  const windowEnd =
    new Date(visit.mid_check_due_at).getTime() + MID_CHECK_WINDOW_MS;
  if (now > windowEnd) {
    return 'missed';
  }
  return 'pending';
}

function midCheckDueNow(visit: HandshakeVisitRow, now: number): boolean {
  if (visit.ended_at || settledMidCheck(visit, now) !== 'pending') {
    return false;
  }
  const due = new Date(visit.mid_check_due_at).getTime();
  return now >= due && now <= due + MID_CHECK_WINDOW_MS;
}

/** Write a lazily-settled 'missed' back, so both sides see the same record. */
async function persistSettled(
  db: SupabaseClient,
  visit: HandshakeVisitRow,
  now: number
): Promise<HandshakeVisitRow> {
  const settled = settledMidCheck(visit, now);
  if (settled !== visit.mid_check_status) {
    await db
      .from('handshake_visits')
      .update({ mid_check_status: settled })
      .eq('id', visit.id)
      .eq('mid_check_status', 'pending');
    return { ...visit, mid_check_status: settled };
  }
  return visit;
}

export async function toVisitView(
  db: SupabaseClient,
  visit: HandshakeVisitRow,
  now = Date.now()
): Promise<HandshakeVisitView> {
  const settled = await persistSettled(db, visit, now);
  const [{ data: teacher }, { data: student }, { data: session }] =
    await Promise.all([
      db
        .from('teachers')
        .select('name')
        .eq('id', visit.teacher_id)
        .maybeSingle(),
      db
        .from('students')
        .select('name')
        .eq('id', visit.student_id)
        .maybeSingle(),
      db
        .from('teacher_sessions')
        .select('duration_minutes')
        .eq('id', visit.session_id)
        .maybeSingle(),
    ]);
  const due = new Date(visit.mid_check_due_at).getTime();
  return {
    id: visit.id,
    sessionId: visit.session_id,
    familyId: visit.parent_id,
    teacherId: visit.teacher_id,
    teacherName: (teacher as { name?: string } | null)?.name ?? null,
    studentId: visit.student_id,
    studentName: (student as { name?: string } | null)?.name ?? null,
    mode: visit.mode,
    shownBy: visit.shown_by,
    startedAt: visit.started_at,
    midCheck: {
      status: settled.mid_check_status,
      dueAt: visit.mid_check_due_at,
      windowEndsAt: iso(due + MID_CHECK_WINDOW_MS),
      at: visit.mid_check_at,
      dueNow: midCheckDueNow(settled, now),
    },
    endedAt: visit.ended_at,
    durationMinutes:
      (session as { duration_minutes?: number | null } | null)
        ?.duration_minutes ?? null,
    clientResponse: visit.client_response,
    clientQuestion: visit.client_question,
    clientResponseAt: visit.client_response_at,
  };
}

async function findOpenVisit(
  db: SupabaseClient,
  teacherIds: string[]
): Promise<HandshakeVisitRow | null> {
  if (teacherIds.length === 0) {
    return null;
  }
  const { data } = await db
    .from('handshake_visits')
    .select('*')
    .in('teacher_id', teacherIds)
    .is('ended_at', null)
    .order('started_at', { ascending: false })
    .limit(1);
  return ((data ?? [])[0] as HandshakeVisitRow | undefined) ?? null;
}

/** Families (in the pilot) and children this teacher may run a handshake with. */
export async function teacherHandshakeScope(
  db: SupabaseClient,
  authUser: Pick<User, 'id' | 'email' | 'email_confirmed_at'>
) {
  const teachers = await getTeacherRecordsForUser(db, authUser);
  const students = (
    await getAssignedStudents(db, teachers, authUser.id)
  ).filter(s => isPilotFamily(s.parent_id));
  return { teachers, students };
}

/* ------------------------------------------------------------------ */
/* Scan                                                                */
/* ------------------------------------------------------------------ */

export interface ScanInput {
  code?: string | undefined;
  token?: string | undefined;
  studentId?: string | undefined;
  /** Only honoured while a mid-visit check is due: end instead of checking. */
  intent?: 'end' | undefined;
  location?: SessionLocation | undefined;
}

export interface ScanResult {
  step: 'started' | 'mid_check' | 'ended';
  visit: HandshakeVisitView;
  message: string;
}

async function consumeCode(
  db: SupabaseClient,
  codeId: string,
  teacherId: string,
  usedFor: 'start' | 'mid_check' | 'end',
  now: number
): Promise<boolean> {
  const { data } = await db
    .from('handshake_codes')
    .update({
      used_at: iso(now),
      used_by_teacher_id: teacherId,
      used_for: usedFor,
    })
    .eq('id', codeId)
    .is('used_at', null)
    .select('id');
  return (data ?? []).length === 1;
}

function locationJson(location?: SessionLocation) {
  if (!location || location.latitude === undefined) {
    return null;
  }
  return {
    latitude: location.latitude,
    longitude: location.longitude,
    accuracy: location.accuracy ?? null,
  };
}

/**
 * A teacher scanned (or typed) a family's code. The server alone decides
 * whether this starts the visit, answers the mid-visit check, or ends it.
 */
export async function handleScan(
  db: SupabaseClient,
  authUser: Pick<User, 'id' | 'email' | 'email_confirmed_at'>,
  input: ScanInput,
  now = Date.now()
): Promise<ScanResult> {
  if (await isLockedOut(db, authUser.id, now)) {
    throw new HandshakeError(
      429,
      'LOCKED_OUT',
      'Too many wrong codes. Wait 10 minutes, or use the QR code or face check.'
    );
  }

  const { teachers, students } = await teacherHandshakeScope(db, authUser);
  if (teachers.length === 0) {
    throw new HandshakeError(
      403,
      'NOT_A_TEACHER',
      'Teacher profile not found.'
    );
  }
  const teacherIds = teachers.map(t => t.id);
  const open = await findOpenVisit(db, teacherIds);

  const families = open
    ? [open.parent_id]
    : [...new Set(students.map(s => s.parent_id))];
  if (families.length === 0) {
    throw new HandshakeError(
      403,
      'NO_FAMILY',
      'You are not assigned to a child in a family that uses handshake.'
    );
  }

  // Find the code, scoped to this teacher's families.
  let code: HandshakeCodeRow | null = null;
  if (input.token) {
    const { data } = await db
      .from('handshake_codes')
      .select('*')
      .eq('token_hash', hashCode(input.token))
      .maybeSingle();
    code = (data as HandshakeCodeRow | null) ?? null;
  } else if (input.code) {
    const { data } = await db
      .from('handshake_codes')
      .select('*')
      .eq('code_hash', hashCode(input.code))
      .in('parent_id', families)
      .order('issued_at', { ascending: false })
      .limit(1);
    code = ((data ?? [])[0] as HandshakeCodeRow | undefined) ?? null;
  }

  const fail = async (status: number, errCode: string, message: string) => {
    await recordAttempt(db, authUser.id, false, now);
    return new HandshakeError(status, errCode, message);
  };

  if (!code || !families.includes(code.parent_id)) {
    throw await fail(
      400,
      'CODE_INVALID',
      'That code is not recognised for your families. Check the number on the parent’s phone.'
    );
  }
  if (code.used_at) {
    throw await fail(
      400,
      'CODE_USED',
      'That code has already been used. Ask for the new one on the screen.'
    );
  }
  if (new Date(code.expires_at).getTime() <= now) {
    throw await fail(
      400,
      'CODE_EXPIRED',
      'That code has expired. Use the new one on the screen.'
    );
  }

  /* ---------------- Start ---------------- */
  if (!open) {
    const familyStudents = students.filter(
      s => s.parent_id === code!.parent_id
    );
    const student = input.studentId
      ? familyStudents.find(s => s.id === input.studentId)
      : familyStudents.length === 1
        ? familyStudents[0]
        : undefined;
    if (input.studentId && !student) {
      throw await fail(
        403,
        'NOT_ASSIGNED',
        'You are not assigned to this child.'
      );
    }
    if (!student) {
      // Several children: the teacher must choose first. The code is NOT used.
      throw new HandshakeError(409, 'CHOOSE_STUDENT', 'Choose which child.', {
        students: familyStudents.map(s => ({ id: s.id, name: s.name })),
      });
    }
    const teacher: TeacherRecord | null = await getTeacherForStudent(
      db,
      teachers,
      student,
      authUser.id
    );
    if (!teacher) {
      throw await fail(
        403,
        'NOT_ASSIGNED',
        'You are not assigned to this child.'
      );
    }

    if (!(await consumeCode(db, code.id, teacher.id, 'start', now))) {
      throw await fail(400, 'CODE_USED', 'That code has just been used.');
    }

    let session: TeacherSessionRow;
    try {
      session = await openSession(db, {
        teacherId: teacher.id,
        studentId: student.id,
        parentId: code.parent_id,
        method: 'handshake',
        teacherName: teacher.name,
        studentName: student.name,
        location: code.mode === 'in_person' ? input.location : undefined,
        notes:
          code.mode === 'online' ? 'Online session (handshake)' : undefined,
      });
    } catch (error) {
      if (error instanceof SessionConflictError) {
        throw new HandshakeError(409, 'ALREADY_CHECKED_IN', error.message);
      }
      throw error;
    }

    const startedMs = new Date(session.session_start).getTime();
    const { data: visitRow, error: visitError } = await db
      .from('handshake_visits')
      .insert({
        session_id: session.id,
        parent_id: code.parent_id,
        teacher_id: teacher.id,
        student_id: student.id,
        mode: code.mode,
        shown_by: code.shown_by,
        start_code_id: code.id,
        started_at: session.session_start,
        mid_check_due_at: iso(
          startedMs + randomMs(MID_CHECK_MIN_MS, MID_CHECK_MAX_MS)
        ),
        mid_check_status: 'pending',
        start_location:
          code.mode === 'in_person' ? locationJson(input.location) : null,
      })
      .select('*')
      .single();
    if (visitError || !visitRow) {
      throw new Error(
        `Session opened but the handshake record failed: ${visitError?.message ?? 'no row'}`
      );
    }
    await recordAttempt(db, authUser.id, true, now);
    return {
      step: 'started',
      visit: await toVisitView(db, visitRow as HandshakeVisitRow, now),
      message: `Visit started with ${student.name}.`,
    };
  }

  /* ---------------- Mid-visit check ---------------- */
  const visit = await persistSettled(db, open, now);
  const teacherId = visit.teacher_id;
  if (midCheckDueNow(visit, now) && input.intent !== 'end') {
    if (!(await consumeCode(db, code.id, teacherId, 'mid_check', now))) {
      throw await fail(400, 'CODE_USED', 'That code has just been used.');
    }
    const { data } = await db
      .from('handshake_visits')
      .update({
        mid_check_status: 'passed',
        mid_check_at: iso(now),
        mid_check_code_id: code.id,
      })
      .eq('id', visit.id)
      .eq('mid_check_status', 'pending')
      .select('*')
      .maybeSingle();
    await recordAttempt(db, authUser.id, true, now);
    return {
      step: 'mid_check',
      visit: await toVisitView(
        db,
        (data as HandshakeVisitRow | null) ?? visit,
        now
      ),
      message: 'Mid-visit check done. Carry on.',
    };
  }

  /* ---------------- End ---------------- */
  if (!(await consumeCode(db, code.id, teacherId, 'end', now))) {
    throw await fail(400, 'CODE_USED', 'That code has just been used.');
  }
  const { data: sessionRow } = await db
    .from('teacher_sessions')
    .select('*')
    .eq('id', visit.session_id)
    .maybeSingle();
  const session = sessionRow as TeacherSessionRow | null;
  let endedAt: string;
  if (session && !session.session_end) {
    const closed = await closeSession(db, session, {
      location: visit.mode === 'in_person' ? input.location : undefined,
      endedAt: new Date(now),
    });
    endedAt = closed.session_end ?? iso(now);
  } else {
    // Closed elsewhere (e.g. the parent ended a forgotten session).
    endedAt = session?.session_end ?? iso(now);
  }
  const midStatus: MidCheckStatus =
    visit.mid_check_status === 'pending'
      ? now > new Date(visit.mid_check_due_at).getTime() + MID_CHECK_WINDOW_MS
        ? 'missed'
        : 'not_due'
      : visit.mid_check_status;
  const { data: ended } = await db
    .from('handshake_visits')
    .update({
      ended_at: endedAt,
      end_code_id: code.id,
      end_location:
        visit.mode === 'in_person' ? locationJson(input.location) : null,
      mid_check_status: midStatus,
    })
    .eq('id', visit.id)
    // The recorder may already have set ended_at when it closed the session;
    // the end code is what this scan adds.
    .is('end_code_id', null)
    .select('*')
    .maybeSingle();
  await recordAttempt(db, authUser.id, true, now);
  return {
    step: 'ended',
    visit: await toVisitView(
      db,
      (ended as HandshakeVisitRow | null) ?? { ...visit, ended_at: endedAt },
      now
    ),
    message: 'Visit ended.',
  };
}

/* ------------------------------------------------------------------ */
/* Client answer                                                       */
/* ------------------------------------------------------------------ */

export async function recordClientResponse(
  db: SupabaseClient,
  familyId: string,
  visitId: string,
  response: 'agree' | 'question',
  question: string | undefined,
  now = Date.now()
): Promise<HandshakeVisitView> {
  const { data } = await db
    .from('handshake_visits')
    .select('*')
    .eq('id', visitId)
    .eq('parent_id', familyId)
    .maybeSingle();
  const visit = data as HandshakeVisitRow | null;
  if (!visit) {
    throw new HandshakeError(404, 'NOT_FOUND', 'Visit not found.');
  }
  if (!visit.ended_at) {
    throw new HandshakeError(409, 'NOT_ENDED', 'The visit has not ended yet.');
  }
  if (visit.client_response) {
    throw new HandshakeError(
      409,
      'ALREADY_ANSWERED',
      'You have already answered for this visit.'
    );
  }
  const { data: updated } = await db
    .from('handshake_visits')
    .update({
      client_response: response,
      client_question:
        response === 'question' ? (question ?? '').trim() || null : null,
      client_response_at: iso(now),
    })
    .eq('id', visit.id)
    .is('client_response', null)
    .select('*')
    .maybeSingle();
  if (!updated) {
    throw new HandshakeError(
      409,
      'ALREADY_ANSWERED',
      'You have already answered for this visit.'
    );
  }
  return toVisitView(db, updated as HandshakeVisitRow, now);
}

/* ------------------------------------------------------------------ */
/* Stand-in links                                                      */
/* ------------------------------------------------------------------ */

export interface StandinLinkRow {
  id: string;
  parent_id: string;
  standin_name: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

/** The live stand-in link for a token, or null if unknown, expired or revoked. */
export async function findStandinLink(
  db: SupabaseClient,
  token: string,
  now = Date.now()
): Promise<StandinLinkRow | null> {
  if (!token || token.length < 20 || token.length > 200) {
    return null;
  }
  const { data } = await db
    .from('handshake_standin_links')
    .select('*')
    .eq('token_hash', sha256(token))
    .maybeSingle();
  const link = data as StandinLinkRow | null;
  if (
    !link ||
    link.revoked_at ||
    new Date(link.expires_at).getTime() <= now ||
    !isPilotFamily(link.parent_id)
  ) {
    return null;
  }
  return link;
}
