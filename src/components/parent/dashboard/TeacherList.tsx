'use client';

import { QrCode, Trash2, UserPlus } from 'lucide-react';
import { TeacherProfile } from '@/types';
import TeacherInvite from '@/components/parent/TeacherInvite';

const STROKE = 1.75;

interface TeacherListProps {
  teachers: TeacherProfile[];
  onAddTeacher: () => void;
  onViewQRCodes: (teacher: TeacherProfile) => void;
  onDeleteTeacher: (teacherId: string) => void;
}

export default function TeacherList({
  teachers,
  onAddTeacher,
  onViewQRCodes,
  onDeleteTeacher,
}: TeacherListProps) {
  return (
    <section className="mb-10" aria-labelledby="tutors-heading">
      <h2
        id="tutors-heading"
        className="mb-4 font-display text-xl font-bold text-gk-ink"
      >
        Tutors
      </h2>

      {teachers.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gk-line-strong bg-white p-10 text-center">
          <p className="font-display text-lg font-bold text-gk-ink">
            No tutors added yet
          </p>
          <p className="mx-auto mt-2 max-w-md text-gk-muted">
            Add a tutor, then send them an invitation so they can check in at
            your home.
          </p>
          <button
            type="button"
            onClick={onAddTeacher}
            className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gk-brand px-5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover"
          >
            <UserPlus size={18} strokeWidth={STROKE} aria-hidden="true" />
            Add tutor
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {teachers.map(teacher => (
            <article
              key={teacher.id}
              className="flex flex-col gap-4 rounded-2xl border border-gk-line bg-white p-6"
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-slate-100 font-display font-bold text-gk-ink"
                >
                  {teacher.name.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <h3 className="truncate font-semibold text-gk-ink">
                    {teacher.name}
                  </h3>
                  <p className="truncate text-sm text-gk-muted">
                    {teacher.email}
                  </p>
                </div>
              </div>

              <dl className="grid gap-2 text-sm">
                {teacher.subjects.length > 0 && (
                  <div>
                    <dt className="text-xs text-gk-muted">Subjects</dt>
                    <dd className="text-gk-ink">
                      {teacher.subjects.join(', ')}
                    </dd>
                  </div>
                )}
                {teacher.hourlyRate ? (
                  <div>
                    <dt className="text-xs text-gk-muted">Rate</dt>
                    <dd className="tabular text-gk-ink">
                      {teacher.hourlyRate} an hour
                    </dd>
                  </div>
                ) : null}
              </dl>

              <TeacherInvite
                teacherId={teacher.id}
                teacherName={teacher.name}
                hasAccount={Boolean(teacher.userId)}
              />

              <div className="mt-auto flex gap-2">
                <button
                  type="button"
                  onClick={() => onViewQRCodes(teacher)}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-gk-line text-sm font-semibold text-gk-ink transition-colors duration-150 hover:bg-slate-50"
                >
                  <QrCode size={18} strokeWidth={STROKE} aria-hidden="true" />
                  QR codes
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTeacher(teacher.id)}
                  aria-label={`Remove ${teacher.name}`}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-gk-line text-gk-muted transition-colors duration-150 hover:bg-gk-err-bg hover:text-gk-err-fg"
                >
                  <Trash2 size={18} strokeWidth={STROKE} aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
