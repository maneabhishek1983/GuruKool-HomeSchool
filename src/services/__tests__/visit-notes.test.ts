/**
 * @jest-environment node
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  VisitNoteError,
  recentFinishedVisits,
  saveVisitNote,
} from '@/services/teacher-session-recorder';
import { FakeDb } from '@/test-utils/fake-db';

const asClient = (db: FakeDb) => db as unknown as SupabaseClient;
const NOW = new Date('2026-12-13T15:00:00Z');

function seed() {
  return new FakeDb({
    teacher_sessions: [
      {
        id: 's-recent',
        teacher_id: 't-1',
        student_id: 'c-1',
        session_start: '2026-12-13T13:00:00Z',
        session_end: '2026-12-13T14:00:00Z',
        duration_minutes: 60,
        visit_note: null,
      },
      {
        id: 's-old',
        teacher_id: 't-1',
        student_id: 'c-1',
        session_start: '2026-12-10T13:00:00Z',
        session_end: '2026-12-10T14:00:00Z',
        duration_minutes: 60,
      },
      {
        id: 's-open',
        teacher_id: 't-1',
        student_id: 'c-1',
        session_start: '2026-12-13T14:30:00Z',
        session_end: null,
      },
      {
        id: 's-other',
        teacher_id: 't-2',
        student_id: 'c-2',
        session_start: '2026-12-13T13:00:00Z',
        session_end: '2026-12-13T14:00:00Z',
      },
    ],
  });
}

describe('visit notes', () => {
  it('lists only the tutor’s visits that ended in the last 48 hours', async () => {
    const db = seed();
    const rows = await recentFinishedVisits(asClient(db), ['t-1'], NOW);
    expect(rows.map(r => r.id)).toEqual(['s-recent']);
  });

  it('saves a trimmed note and when it was saved', async () => {
    const db = seed();
    const row = await saveVisitNote(asClient(db), {
      sessionId: 's-recent',
      teacherIds: ['t-1'],
      note: '  Fractions, worked well.  ',
      now: NOW,
    });
    expect(row.visit_note).toBe('Fractions, worked well.');
    expect(row.visit_note_updated_at).toBe(NOW.toISOString());
    // Times are not touched.
    expect(row.session_end).toBe('2026-12-13T14:00:00Z');
  });

  it('clears the note when it is empty', async () => {
    const db = seed();
    const row = await saveVisitNote(asClient(db), {
      sessionId: 's-recent',
      teacherIds: ['t-1'],
      note: '   ',
      now: NOW,
    });
    expect(row.visit_note).toBeNull();
  });

  it.each([
    ['another tutor’s visit', 's-other', 404],
    ['a visit that does not exist', 'nope', 404],
    ['a visit still open', 's-open', 409],
    ['a visit older than 48 hours', 's-old', 409],
  ])('refuses %s', async (_label, sessionId, status) => {
    const db = seed();
    await expect(
      saveVisitNote(asClient(db), {
        sessionId,
        teacherIds: ['t-1'],
        note: 'x',
        now: NOW,
      })
    ).rejects.toMatchObject({ name: 'VisitNoteError', status });
  });

  it('refuses a note over 1000 characters', async () => {
    const db = seed();
    await expect(
      saveVisitNote(asClient(db), {
        sessionId: 's-recent',
        teacherIds: ['t-1'],
        note: 'a'.repeat(1001),
        now: NOW,
      })
    ).rejects.toBeInstanceOf(VisitNoteError);
  });
});
