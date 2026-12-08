/**
 * @jest-environment node
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getAssignedStudents,
  getTeacherForStudent,
  getStudentRecord,
} from '@/lib/teacher-context';
import { FakeDb } from '@/test-utils/fake-db';

const teacher = {
  id: 't1',
  user_id: 'u1',
  parent_id: 'p1',
  name: 'Asha',
  email: 'a@x.test',
};

const db = () =>
  new FakeDb({
    students: [
      { id: 's1', name: 'Ravi', parent_id: 'p1', assigned_teachers: ['t1'] },
      { id: 's2', name: 'Meera', parent_id: 'p1', assigned_teachers: ['t1'] },
      { id: 's3', name: 'Other', parent_id: 'p2', assigned_teachers: ['t9'] },
    ],
    teacher_qr_codes: [],
    teacher_assignments: [],
  });

describe('teacher-context', () => {
  it('finds every student assigned through students.assigned_teachers', async () => {
    const students = await getAssignedStudents(
      db() as unknown as SupabaseClient,
      [teacher],
      'u1'
    );
    expect(students.map(s => s.name)).toEqual(['Meera', 'Ravi']);
  });

  it('matches a teacher to a student assigned to them, and only then', async () => {
    const client = db() as unknown as SupabaseClient;
    const ravi = await getStudentRecord(client, 's1');
    const other = await getStudentRecord(client, 's3');
    expect(
      await getTeacherForStudent(client, [teacher], ravi!, 'u1')
    ).toMatchObject({ id: 't1' });
    expect(
      await getTeacherForStudent(client, [teacher], other!, 'u1')
    ).toBeNull();
  });
});
