'use client';

import { Plus } from 'lucide-react';
import { StudentProfile, TeacherProfile } from '@/types';
import type { TimesheetEntry } from '@/services/timesheet.service';
import ChildCard from '@/components/parent/home/ChildCard';
import { toneFor } from '@/components/parent/home/tones';

interface StudentListProps {
  students: StudentProfile[];
  teachers?: TeacherProfile[];
  /** Visits, for each child's hours and last visit. */
  sessions?: TimesheetEntry[];
  /** Planned-activity progress per child, from /api/parent/dashboard. */
  progress?: { studentId: string; progress: number }[];
  onAddStudent: () => void;
  onEditStudent: (student: StudentProfile) => void;
  onDeleteStudent: (studentId: string) => void;
  onViewDataSheets: (student: StudentProfile) => void;
  onAssignTeacher: (student: StudentProfile) => void;
  /** Saves changes to one child; resolves false on failure. */
  onSaveStudent?: (
    student: StudentProfile,
    updates: Partial<StudentProfile>
  ) => Promise<boolean>;
}

export default function StudentList({
  students,
  teachers = [],
  sessions = [],
  progress = [],
  onAddStudent,
  onEditStudent,
  onDeleteStudent,
  onViewDataSheets,
  onAssignTeacher,
  onSaveStudent,
}: StudentListProps) {
  return (
    <section aria-labelledby="children-heading">
      <h2
        id="children-heading"
        className="mb-4 font-display text-xl font-semibold tracking-tight text-gk-ink"
      >
        Children{' '}
        {students.length > 0 && (
          <span className="tabular font-normal text-gk-subtle">
            ({students.length})
          </span>
        )}
      </h2>

      {students.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gk-line-strong bg-white p-10 text-center">
          <p className="font-display text-lg font-bold text-gk-ink">
            No children added yet
          </p>
          <p className="mx-auto mt-2 max-w-md text-gk-muted">
            Add your child to set up face check-in, their home location and
            their tutors.
          </p>
          <button
            type="button"
            onClick={onAddStudent}
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gk-brand px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover"
          >
            <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
            Add child
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {students.map((student, index) => {
            const childProgress = progress.find(
              p => p.studentId === student.id
            )?.progress;
            return (
              <ChildCard
                key={student.id}
                student={student}
                teachers={teachers}
                sessions={sessions}
                {...(typeof childProgress === 'number'
                  ? { progress: childProgress }
                  : {})}
                onEdit={() => onEditStudent(student)}
                onDelete={() => onDeleteStudent(student.id)}
                onViewDataSheets={() => onViewDataSheets(student)}
                onAssignTeacher={() => onAssignTeacher(student)}
                tone={toneFor(index)}
                {...(onSaveStudent
                  ? {
                      onSaveActivities: (updates: Partial<StudentProfile>) =>
                        onSaveStudent(student, updates),
                    }
                  : {})}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
