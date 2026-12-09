# Two-phone handshake – Phase 0 plan

Branch: `feat/handshake-pilot`. Status: **waiting for approval**. No feature code, no database change yet.

## 1. What exists today (verified on `main`, 9 Dec 2026)

| Area | Where | How it works |
|---|---|---|
| Sign-in | `src/lib/authContext.tsx` (`supabase.auth.signInWithPassword`), `src/app/login/page.tsx` | Supabase email + password. Role comes from `users.role` (`parent`, `teacher`, `admin`). |
| API auth | `src/lib/request-auth.ts` → `resolveRequestAuth`; wrappers in `src/lib/auth-middleware.ts` | `requireParent`, `requireTeacher`, `requireAdmin`, `requireParentOrAdmin`, `requireTeacherOrAdmin`. Bearer token or session cookie. |
| Teacher ↔ user | `src/lib/teacher-context.ts` | `getTeacherRecordsForUser` finds `teachers` rows by `user_id`, or links an unlinked row by confirmed email. `getAssignedStudents`, `getTeacherForStudent`. |
| Session writes | `src/services/teacher-session-recorder.ts` | `openSession`, `closeSession`, `findOpenSession`. One open session per teacher (unique index `teacher_sessions_one_open_per_teacher`). |
| QR check-in | `POST /api/teacher-sessions/scan` | `GK:{uuid}` or legacy JSON payload → `teacher_qr_codes` row. Must belong to the signed-in teacher. Server decides in or out (`auto`). `withRateLimit` 20/min. `requireTeacherOrAdmin`. |
| Face check-in | `POST /api/teacher-sessions/check-in-face` (+ `verify-face`, `face-challenge`) | Server-side match → single-use audit row → open or close. `withRedisRateLimit`. Not touched by this work. |
| Phone unlock + location | `POST /api/teacher-sessions/check-in-biometric` | WebAuthn assertion + geofence against the child's home. `requireTeacher` (so admin cannot use it today – unchanged). |
| QR scanner UI | `src/components/shared/QRScanner.tsx`, `QRManualEntry.tsx`; used by `teacher/FaceCheckIn.tsx`, `QRCheckInOut.tsx` | html5-qrcode camera scanner with manual entry. |
| Parent QR screens | `src/components/parent/TeacherQRCodes.tsx`, `TimesheetQRCode.tsx`; `/api/qr/generate`, `/api/qr/validate` | Parent shows a per-teacher-per-child code. |
| Timesheets | trigger `sync_teacher_session_to_timesheet` (AFTER INSERT/UPDATE on `teacher_sessions`) | Upserts `timesheet_entries` with the same id, **one student per session**. |
| DB constraint | `teacher_sessions_verification_method_check` | `qr_code`, `face_recognition`, `biometric`, `manual`. |
| Migrations | repo `supabase/migrations/` ends at `026_face_records_reenrolment.sql` | New one will be **`027_handshake_pilot.sql`**. |

## 2. Baseline (before any feature code)

| Check | Result |
|---|---|
| `npm run type-check` | pass (exit 0) |
| `npm run lint` | pass, 0 errors, 593 warnings |
| `npm test` (Jest) | 37 suites: 34 passed, 3 skipped · 531 tests: 425 passed, 106 skipped, 0 failed |
| `npm run test:e2e` (setup + chromium + api-contract projects, local dev server, **no test database**) | 72 passed, 7 skipped, **44 failed** – all need a real Supabase (auth fixtures are skipped without the service key). The list is kept in `docs/handshake-baseline-e2e-failures.txt`; none of these may be blamed on this work, and none may be added. |

The other Playwright projects (firefox, webkit, mobile, tablet, role-*) were not run: they repeat the same specs and need the same database.

### Regression net added (unchanged app code)

There were no tests for QR or phone-unlock check-in, so I wrote them first and they pass on today's code:

- `src/app/api/teacher-sessions/scan/__tests__/route.test.ts` – 6 tests: in then out; unknown/inactive code; another teacher's code; another family's code on check-out; no duplicate open; invalid body.
- `src/app/api/teacher-sessions/check-in-biometric/__tests__/route.test.ts` – 5 tests: in at home then out; away from home; vague location; failed unlock; no out-without-in, no double in.
- Face check-in already had `check-in-face/__tests__/route.test.ts`; recorder has `services/__tests__/teacher-session-recorder.test.ts`.

After this: 39 suites (36 passed, 3 skipped) · 542 tests: 436 passed, 106 skipped, 0 failed.

## 3. Design

### Feature switch
- `NEXT_PUBLIC_ENABLE_HANDSHAKE` (default unset = off). Off: no new UI renders, and every new API route returns 404 before doing anything.
- Pilot allow-list: server-only env `HANDSHAKE_PILOT_PARENT_IDS` (comma-separated `users.id`). Both the parent and the teacher endpoints check the **family's** parent id against it. Changing it needs a redeploy – acceptable for a pilot, and avoids a settings table.
- New server secret `HANDSHAKE_CODE_SECRET` (32+ random bytes) for hashing codes.

### Codes
- Parent screen calls `POST /api/handshake/code` every 30 s. The server creates, with `crypto.randomInt` / `randomBytes`:
  - a 6-digit code, and
  - a 128-bit QR token (`GKH:` + base64url).
- Stored as HMAC-SHA256(secret, value) only, with `parent_id`, `mode` (`in_person` | `online`), `issued_at`, `expires_at = issued_at + 45 s`, `used_at`, `used_by_teacher_id`. The plain values go to that parent's screen once and are never logged or stored.
- Countdown on screen; the previous code stays valid until its own 45 s expiry so a scan in flight is not lost.

### Teacher side
- `POST /api/handshake/scan` with `{ code | token, idempotencyKey, location? }`.
- The server looks only at unexpired, unused codes for families this teacher is assigned to (via `teachers` → `students.assigned_teachers`). It consumes the code in one conditional update (`used_at is null`) so a race cannot use it twice.
- **The server decides the step** from its own records: no open handshake visit → start; open visit with a mid-visit check due → mid-check; otherwise → end. The client never sends "start" or "end".
- Wrong attempts: each failure is written to `handshake_attempts`; 5 failures in 10 minutes locks that teacher out of handshake for 10 minutes (DB-backed, so it works across Vercel instances). Plus `withRateLimit` on both endpoints, as the other routes do.

### Session and students – **needs your decision**
`teacher_sessions` and the timesheet trigger hold **one student per session**, and only one session can be open per teacher. So:

- **Proposal:** the start scan opens **one** `teacher_sessions` row through `openSession` with `verification_method = 'handshake'`. Its `student_id` is the first child the teacher ticks (the *primary*). Every child who took part goes in a new table `handshake_visit_students (visit_id, student_id)`.
- Effect: timesheets, pay and reports keep working unchanged and count the hours **once** (one tutor, one visit). The Visits list shows the primary child, plus "with Mohammed" from the new table.
- Order of steps: scan → server checks and consumes the code and returns the family's children assigned to this teacher → teacher ticks → `POST /api/handshake/start` opens the session (must follow within 2 minutes, else the scan is void). If the teacher has exactly one child in that family, it opens straight away with no tick screen.
- Alternative (not recommended): one session per child. This conflicts with the one-open-session index and would count hours twice.

### Mid-visit check
- At start, the server stores `mid_check_due_at` = start + a random 15–45 minutes (crypto random).
- The teacher's screen polls the visit and, once due, asks for a fresh scan. A scan within 10 minutes of `mid_check_due_at` → `passed`. Otherwise it is marked `missed`, worked out lazily when the visit is next read or ended.
- A miss never blocks or ends anything. If the session ends before the check is due, it is recorded as `not_due`.

### End and client answer
- The end scan closes through `closeSession`. Start, end and length come from the recorder, as for every other method.
- The parent then sees "Agree" / "Ask a question" (with an optional short text). The answer and its time go on the visit row, once: a second answer is refused, and a repeated request with the same idempotency key returns the first result.

### Online sessions
The parent switches "Online" on the code screen. The code is issued with `mode = online`, the teacher types the six digits, and the visit is marked `online`. Location is not asked for.

### Stand-in – **needs your decision**
There is no "stand-in" concept in the app today, and creating stand-in logins would change sign-in, which is not allowed. **Proposal:** the parent adds a stand-in by name and gets a private link (signed, expiring after 12 hours, revocable). The link opens a page that shows that family's rotating code, labelled with the stand-in's name, without signing in. The visit records `shown_by`.

With no parent and no stand-in showing a code, the teacher's handshake screen says **"Waiting for client"**.

### Admin as both sides
- New parent routes use `requireParentOrAdmin` and act on `user.id` as the family, as the dashboard does today.
- New teacher routes use `requireTeacherOrAdmin` and `getTeacherRecordsForUser`. This is the same as QR today, so your admin account works on both phones.

### Shared record
`GET /api/handshake/visits/:id` returns the same fields to the family and the assigned teacher: start, mid-visit check, end, mode, students, client answer. RLS plus a server check enforce this.

## 4. Database change (migration `027_handshake_pilot.sql`, additive only) – **needs approval before I write or run it**

1. Widen `teacher_sessions_verification_method_check` to add `'handshake'`. This drops and re-adds the same CHECK with one extra value; existing rows are unaffected.
2. New tables, all with RLS on:
   - `handshake_codes` – `id, parent_id, code_hash, token_hash, mode, issued_at, expires_at, used_at, used_by_teacher_id, shown_by`.
     - Parent can read only their own rows' metadata, never the hashes (served via the API).
     - No client writes; the service role only.
   - `handshake_visits` – `id, session_id → teacher_sessions, parent_id, teacher_id, mode, shown_by, started_at, mid_check_due_at, mid_check_status, mid_check_at, ended_at, client_response, client_question, client_response_at, created_at`.
     - Select for the family (`parent_id = auth.uid()`) and the assigned teacher (`teacher_id` in the caller's `teachers` rows).
     - Writes go through the API (service role).
   - `handshake_visit_students` – `visit_id, student_id`, same select rules.
   - `handshake_attempts` – `teacher_id, created_at, ok`. Service role only.
   - `handshake_idempotency` – `key, user_id, response, created_at`, unique on `(user_id, key)`. Service role only.
3. Rollback: the paired file `027_handshake_pilot_down.sql` drops the five tables and restores the original four-value CHECK. It refuses to run if any `teacher_sessions` row uses `'handshake'` until those are re-labelled `'manual'`.

**Where to run it:** I will not touch production. I need **one** of:
- **(a)** approval to create a Supabase branch of this project. This is a paid preview database, billed per hour while it exists, and I'll show the cost first; or
- **(b)** a local Supabase. Docker is not available in this workspace, so this would have to run on your machine.

The handshake E2E tests, and the existing E2E failures above, need (a) or (b) to run properly.

## 5. Tests (written before the code they check)
- **API/unit (Jest + FakeDb), every case in the brief:**
  - fresh code opens a session;
  - expired code refused;
  - used code refused;
  - other family's code refused;
  - unassigned teacher refused;
  - no duplicate start;
  - end closes with correct start, end and length;
  - mid-check issued once, with pass and miss both recorded and a miss never blocking;
  - repeated request saved once;
  - cross-family read refused.

  Also: flag off returns 404; lockout after 5 wrong codes.
- **RLS:** SQL tests against the branch database, with one family and its teacher unable to read another family's codes, visits or attempts.
- **E2E (Playwright):** full handshake in person and online, using two browser contexts as the two phones. The three existing methods are run with the flag on and with it off, and sign-in is checked for parent, teacher and admin. These need the branch database.

## 6. Questions for you
1. **Students:** approve one session per visit with a primary child plus a `handshake_visit_students` table?
2. **Stand-in:** approve a signed, expiring link (no login) for a named stand-in?
3. **Allow-list:** is an env var `HANDSHAKE_PILOT_PARENT_IDS` acceptable for the pilot, given that changing it needs a redeploy?
4. **Database:** may I create a Supabase branch for the migration and E2E (paid while it exists)? Or will you run a local Supabase?
5. **New dependencies:** none needed. The QR image is drawn with the `qrcode` package the project already uses, and the random source is Node `crypto`.

---

## 7. Agreed design (9 Dec 2026) – supersedes the proposals above where they differ

**Decisions from Abhishek:**
- **One teacher works with one child at a time.** Several teachers can each run their own visit with a different child of the same family at once. One handshake = one teacher + one child = one `teacher_sessions` row. There is no tick screen and no `handshake_visit_students` table.
  - If the teacher is assigned to one child in that family, the scan starts the visit at once.
  - If they are assigned to more than one, they pick the child before scanning.
- **Stand-ins are in the pilot,** with a revocable link stored in the database.
- **Pilot list:** `HANDSHAKE_PILOT_PARENT_IDS` = the family account holding Mohammed and Ridhwan (`75d5d6e5-…`).
  - Admin accounts have no children of their own. Admin "acting as parent" therefore picks a family: the parent endpoints accept `familyId` from admins only.
- **Test database:** a free second Supabase project, `GuruKool-Test` (`zjncmwmzxwbhswfabsix`, eu-north-1). It was created at no cost and is never production.

**Review fixes accepted:**
1. Mid-visit check due 15–30 min after start, with a 10-minute window.
   - The teacher gets an explicit **End visit now** on the check screen. The server still needs a fresh code and an open visit.
   - Ending before or instead of the check records `mid_check_status = 'not_due'`; after the window it records `'missed'`.
2. `handshake_standin_links (id, parent_id, standin_name, token_hash, expires_at, revoked_at, created_at)`.
   - Only SHA-256 of the link token is stored.
   - `shown_by` comes from `standin_name`.
   - The public page sends `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex`.
3. `handshake_visits.start_code_id UUID UNIQUE REFERENCES handshake_codes(id)` (likewise `mid_check_code_id`, `end_code_id`). Scan and start are now one request, so a dropped connection cannot burn a code without a result.
4. `start_location` / `end_location` (jsonb) on `handshake_visits` for in-person visits. Recorded only, never enforced.
5. Idempotency: claim `(user_id, key)` with `ON CONFLICT DO NOTHING` *before* consuming a code. A concurrent duplicate gets the first response, or a 409 "still processing" until the first one finishes.
