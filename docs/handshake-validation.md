# Two-phone handshake pilot – validation

Branch `feat/handshake-pilot` · 9 December 2026

Nothing here touched production. Production was only read: its catalogue (table structure, constraints, triggers, policies), never its rows. All database work ran on the free test project **GuruKool-Test** (`zjncmwmzxwbhswfabsix`) with made-up people (`*@test.invalid`).

## 1. Totals, before and after

| Check | Before (Phase 0) | After |
|---|---|---|
| `npm run type-check` | pass | pass |
| `npm run lint` | 0 errors | 0 errors |
| Jest suites | 34 passed, 3 skipped (37) | 37 passed, 3 skipped (40) |
| Jest tests | 425 passed, 106 skipped, 0 failed | 479 passed, 106 skipped, 0 failed |
| Existing E2E (setup + chromium + api-contract, no real DB), flag **off** | 72 passed, 7 skipped, 44 failed | 79 passed, 7 skipped, 37 failed – **all 37 are on the baseline list, 0 new** |
| Same, flag **on** | – | 79 passed, 7 skipped, 37 failed – **the same 37, 0 new** |
| Handshake database tests (real Postgres, test project) | – | 20 / 20 pass |
| Rollback script tests (test project) | – | 2 / 2 runs behave as designed |
| Handshake browser tests (two phones, real sign-in) | – | flag on 5 / 5 pass · flag off 2 / 2 pass |

Evidence for the E2E comparison: `docs/handshake-baseline-e2e-failures.txt` (before), `docs/handshake-e2e-failures-flag-off.txt` and `docs/handshake-e2e-failures-flag-on.txt` (after; identical files). The 7 baseline failures that now pass are timing and placeholder-environment tests (`regression-testing`, `security-penetration`). Nothing in this branch touches them, so I am not counting them as fixes.

54 more passing Jest tests: the 27 handshake API tests, plus new QR and phone-unlock regression tests, run with the flag off and on. The existing face check-in tests now also run with the flag off and on – that change is to the **test file only**; no face code was touched.

## 2. Defect found and fixed during validation

The `normalise_teacher_session()` trigger (migration 024) relabels any `verification_method` outside its own list as `manual`. Widening the CHECK alone was not enough. On the test project, before the fix, a handshake session was saved as **`manual`** (evidence: pre-027 probe, row DB-0 below). Migration 027 now also adds `'handshake'` to that list. It edits the live function text in place and refuses to run if the function is not as expected. The unit tests could not catch this because their fake database has no triggers.

## 3. Results, one row per test

### Handshake API (Jest, `src/app/api/handshake/__tests__/handshake.test.ts`)

| # | Test | Result | Evidence |
|---|---|---|---|
| A1 | A fresh code opens a session through the recorder | Pass | Jest |
| A2 | The QR token works as well as the six digits | Pass | Jest |
| A3 | Only hashes are stored, never the code or token | Pass | Jest |
| A4 | An expired code is refused | Pass | Jest |
| A5 | A used code is refused | Pass | Jest |
| A6 | Another family's code is refused | Pass | Jest |
| A7 | A teacher not assigned to the family is refused | Pass | Jest |
| A8 | A second start scan cannot open a duplicate session | Pass | Jest |
| A9 | Asks which child when the teacher has several in the family, without using up the code | Pass | Jest |
| A10 | Online: the typed code opens an online visit with no location | Pass | Jest |
| A11 | The end scan closes the session with the correct start, end and length | Pass | Jest |
| A12 | The mid-visit check is issued once and a pass is recorded | Pass | Jest |
| A13 | A missed check is recorded and does not block ending | Pass | Jest |
| A14 | "End visit now" while a check is due ends the visit and records `not_due` | Pass | Jest |
| A15 | Ending before the check is due records `not_due` | Pass | Jest |
| A16 | A repeated request is saved once | Pass | Jest |
| A17 | A concurrent double tap opens one session | Pass | Jest |
| A18 | Five wrong codes lock the teacher out | Pass | Jest |
| A19 | With the flag off every route is 404 and nothing is written | Pass | Jest |
| A20 | A family outside the pilot cannot get a code | Pass | Jest |
| A21 | Family and teacher see the same record | Pass | Jest |
| A22 | One family cannot read another family's visits | Pass | Jest |
| A23 | The client answers once; a repeat with the same key returns the first answer | Pass | Jest |
| A24 | Another family cannot answer for a visit | Pass | Jest |
| A25 | An admin can act as the family and as the teacher | Pass | Jest |
| A26 | A stand-in link shows a code with the stand-in's name, and stops when revoked | Pass | Jest |
| A27 | Another family cannot revoke or list someone's stand-in link | Pass | Jest |

### Existing check-in methods, flag off and flag on (Jest)

| # | Test | Off | On |
|---|---|---|---|
| R1–R5 | QR scan: in then out; unknown/inactive code; another teacher's code; another family's code on check-out; no duplicate open; invalid body | Pass | Pass |
| R6–R10 | Phone unlock + location: in at home then out; away from home; vague location; failed unlock; no out-without-in, no double in | Pass | Pass |
| R11–R15 | Face: in then out from one match each; no reuse of one match; no overnight auto-close; location verified only inside the fence; refused without a recent match | Pass | Pass |

### Database (real Postgres on the test project, `supabase/tests/handshake/02_db_tests.sql`)

| # | Test | Result | Evidence |
|---|---|---|---|
| DB-0 | *Before 027:* what happens to `handshake` | Relabelled `manual` (the defect) | probe returned `manual` |
| DB-1 | `handshake` method kept after 027 | Pass | `handshake` |
| DB-2 | Open session copied to `timesheet_entries` | Pass | 1 row, `checked_in` |
| DB-3 | Closing keeps the method; timesheet `checked_out`, 61 min | Pass | `handshake / checked_out / 61` |
| DB-4 | `face_recognition` still accepted | Pass | `face_recognition` |
| DB-5 | An unknown method is still relabelled `manual` (old behaviour kept) | Pass | `manual` |
| DB-6 | One start code cannot open two visits | Pass | unique_violation |
| DB-7 | `mid_check_status` limited to its 4 values | Pass | check_violation |
| DB-8 | Idempotency key claimed once per user | Pass | unique_violation |
| DB-9 | Parent A sees own visit | Pass | 1 |
| DB-10 | Parent A sees own stand-in link | Pass | 1 |
| DB-11 | Parent B cannot see family A's visit | Pass | 0 |
| DB-12 | Parent B cannot see family A's stand-in link | Pass | 0 |
| DB-13 | Tutor A sees the visit they did | Pass | 1 |
| DB-14 | Tutor B cannot see tutor A's visit | Pass | 0 |
| DB-15 | Signed-in user cannot read codes | Pass | permission denied |
| DB-16 | Signed-in user cannot read idempotency rows | Pass | permission denied |
| DB-17 | Signed-in user cannot write visits | Pass | permission denied |
| DB-18 | Signed-in user cannot write attempts | Pass | permission denied |
| DB-19 | Signed-out visitor cannot read visits | Pass | permission denied |
| DB-20 | Signed-out visitor cannot read stand-in links | Pass | permission denied |
| DB-21 | Rollback with a handshake session present | Pass | 5 tables dropped; CHECK and trigger list kept wide; the session and its timesheet row untouched |
| DB-22 | Rollback with none present | Pass | 5 tables dropped; CHECK and trigger back to the original 4 values; other sessions untouched |
| DB-23 | 027 applied again after rollback | Pass | applied cleanly |

### Browser (Playwright, `e2e/handshake/`, phone-size Chromium, real sign-in against the test project)

| # | Test | Result | Evidence |
|---|---|---|---|
| E1 | Two phones, in person: parent opens "Start a visit" from the dashboard, code and QR shown; tutor picks Handshake, sees "Waiting for client"; wrong code refused and nothing starts; right code starts the visit; parent's list shows it without reloading; second code ends it; parent taps Agree; each attempt carries its own key | Pass | list reporter |
| E2 | The same, online: switch hides the QR and asks for an online code; tutor sees "Online" | Pass | list reporter |
| E3 | Admin opens both screens | Pass | list reporter |
| E4 | Stand-in page with no token shows a prompt; sends `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, `Cache-Control: no-store` | Pass | list reporter |
| E5 | A tutor cannot open the parent screen | Pass | list reporter |
| E6 | Flag off: `/handshake/client`, `/worker`, `/standin` return 404 | Pass | list reporter, curl |
| E7 | Flag off: no Handshake tab for tutors, no "Start a visit" for parents | Pass | list reporter |

In E1–E3, the browser answered `/api/handshake/*` with a stand-in that holds one shared visit. That is because the server needs the test project's secret key (see section 6). Sign-in, pages, polling and both phones together are real.

## 4. Two-phone manual checklist

Do this once the pilot is deployed (deploying is your call). Use two real phones, your parent account on one and a tutor account assigned to Mohammed or Ridhwan on the other.

1. Parent phone: dashboard shows **Start a visit**. Open it. A six-digit code and a QR appear, with a countdown. Wait 30 s: the code changes.
2. Tutor phone: Check-in tab → **Handshake** → "Waiting for client". If you teach both boys, choose the child.
3. Tutor scans the QR. Expect "Visit started with …" and a visit card with the start time.
4. Parent phone: **Today's visits** shows the visit within about 5 s.
5. Tutor taps **Type the code**, enters a wrong code five times. Expect a lock-out message. Wait 10 minutes, or use the other tutor account, before going on.
6. Between 15 and 30 minutes in: the tutor sees the **Mid-visit check** banner. Scan a fresh code; the parent's list shows "Check passed". (Separately, let one visit miss it: it shows "Check missed" and the visit still ends normally.)
7. Tutor scans again to end. The parent's list shows end time and length. The timesheet shows the same length.
8. Parent taps **Agree** (or **Ask a question** and types one). Tapping again does not change it.
9. Online: parent turns on **Online lesson** (QR disappears), reads the six digits aloud, tutor types them. The visit is marked Online.
10. Stand-in: parent creates a link named "Grandma", opens it on a third device (no sign-in). It greets Grandma and shows a code; the tutor's visit shows "Shown by Grandma". Parent taps **Switch off**; the link stops working.
11. Old methods still work on the same day: one QR check-in/out, one face check-in/out, one phone-unlock check-in/out.
12. Switch the flag off and redeploy: the Handshake tab, "Start a visit" and `/handshake/*` are gone; finished visits stay in the timesheet.

## 5. Rollback

Fast (no database change):
1. In Vercel, set `NEXT_PUBLIC_ENABLE_HANDSHAKE` to `false` (or delete it) and redeploy. Every handshake page and API returns 404; nothing else changes.

Full (only if the tables must go):
2. Export anything wanted: `select * from public.handshake_visits;` → download CSV.
3. Run `supabase/migrations/027_handshake_pilot_down.sql` in the SQL editor. It drops the five `handshake_*` tables. If any session was recorded by handshake, it keeps the wider method list (in the CHECK and the trigger) so those sessions stay valid; otherwise it puts both back to the original four values. Sessions and timesheets are never deleted or relabelled.
4. Remove `HANDSHAKE_CODE_SECRET` and `HANDSHAKE_PILOT_PARENT_IDS` from Vercel.

Both rollback paths were exercised on the test project (DB-21, DB-22).

## 6. Not verified – said plainly

- **The real handshake API against a real database.** I did not have the test project's service-role key, which the server needs, so these parts were not run end to end together: code issue, scan, mid-check and end through Next.js routes into Postgres. The route logic is covered by A1–A27 against a fake database, and the SQL by DB-1 to DB-23 against the real one. The join between them, the API's real Supabase queries, is untested.
- **Real phones, cameras and GPS.** The QR scanner and geolocation ran in desktop Chromium emulating a phone. No camera scan happened; E1–E2 typed the code. Section 4 covers this.
- **The 30-second rotation and the 45-second expiry in real time.** These are covered with fake timers (A4) only.
- **Mid-visit check in the browser.** The banner and "End visit now" were not driven in Playwright; only the API logic was tested (A12–A14).
- **Stand-in link with a real token in the browser.** Only the no-token page and headers were tested (E4); the token path is covered by A26.
- **The test project is a partial copy of production.** It has the 7 tables the pilot touches, exactly as in production (columns, constraints, indexes, triggers), and their read rules. It does not have the other 22 tables or production's write rules for those 7 tables. The handshake writes only through the server's service role, so those rules don't apply to it.
- **Firefox, WebKit, tablet and role-based Playwright projects.** Not run, as in the baseline.
- **Signing in from a handshake link.** A signed-out person who opens `/handshake/client` lands on their own dashboard after signing in, not back on the handshake page. Fixing that means changing the login redirect, which the brief rules out. The dashboard buttons are the way in.

## 7. Test project housekeeping

GuruKool-Test holds only made-up data and three test sign-ins (`parent.a`, `tutor.a`, `admin` `@test.invalid`). Their password is in a local file in the working session, not in the repo. Delete or pause the project when the pilot is done; it costs nothing either way.
