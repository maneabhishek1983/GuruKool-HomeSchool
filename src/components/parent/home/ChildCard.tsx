'use client';

import React, { useState } from 'react';
import { ChevronDown, Link2, NotebookPen, Pencil, Trash2 } from 'lucide-react';
import type { StudentProfile, TeacherProfile } from '@/types';
import type { TimesheetEntry } from '@/services/timesheet.service';
import StudentProfileCard from '@/components/parent/StudentProfileCard';
import FaceRecognitionSetting from '@/components/parent/FaceRecognitionSetting';
import HomeLocationSetting from '@/components/parent/HomeLocationSetting';
import { formatDay, formatMinutes, startOfMonth, visitMinutes } from './format';
import ActivitiesPanel from './ActivitiesPanel';
import { toneFor, type ChildTone } from './tones';

const STROKE = 1.75;

interface ChildCardProps {
  student: StudentProfile;
  teachers: TeacherProfile[];
  sessions: TimesheetEntry[];
  /** Share of planned activities completed, 0–100, if known. */
  progress?: number;
  onEdit: () => void;
  onDelete: () => void;
  onViewDataSheets: () => void;
  onAssignTeacher: () => void;
  /** This child's colour; defaults to the first. */
  tone?: ChildTone;
  /** Saves the activities tutors record; resolves false on failure. */
  onSaveActivities?: (updates: Partial<StudentProfile>) => Promise<boolean>;
}

/**
 * One child at a glance: subjects, tutors, hours this month, last visit and
 * activity progress, with face check, home location and the full learning
 * plan one tap away.
 */
export default function ChildCard({
  student,
  teachers,
  sessions,
  progress,
  onEdit,
  onDelete,
  onViewDataSheets,
  onAssignTeacher,
  tone = toneFor(0),
  onSaveActivities,
}: ChildCardProps) {
  const [showPlan, setShowPlan] = useState(false);

  const visits = sessions.filter(s => s.student_id === student.id);
  const monthStart = startOfMonth().getTime();
  const monthMinutes = visits
    .filter(v => new Date(v.check_in_time).getTime() >= monthStart)
    .reduce((sum, v) => sum + visitMinutes(v), 0);
  const last = [...visits].sort(
    (a, b) =>
      new Date(b.check_in_time).getTime() - new Date(a.check_in_time).getTime()
  )[0];
  const tutors = (student.assignedTeachers ?? [])
    .map(id => teachers.find(t => t.id === id)?.name)
    .filter((n): n is string => Boolean(n));
  const subjects = (student.selectedSubjects ?? []).map(s => s.name);

  return (
    <article
      className="flex flex-col overflow-hidden rounded-2xl border border-gk-line bg-white"
      style={{ boxShadow: `inset 0 4px 0 ${tone.edge}` }}
    >
      <div className="flex items-start gap-4 p-6 pb-4">
        <span
          aria-hidden="true"
          className="flex h-12 w-12 flex-none items-center justify-center rounded-full font-display text-lg font-bold"
          style={{ background: tone.bg, color: tone.fg }}
        >
          {student.name.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-lg font-bold text-gk-ink">
            {student.name}
          </h3>
          <p className="text-sm text-gk-muted">
            {student.age} years ·{' '}
            {student.academicStandard?.name ?? student.grade}
          </p>
        </div>
        <div className="flex flex-none gap-1">
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${student.name}`}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-gk-muted transition-colors duration-150 hover:bg-slate-100 hover:text-gk-ink"
          >
            <Pencil size={18} strokeWidth={STROKE} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Remove ${student.name}`}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-gk-muted transition-colors duration-150 hover:bg-gk-err-bg hover:text-gk-err-fg"
          >
            <Trash2 size={18} strokeWidth={STROKE} aria-hidden="true" />
          </button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-px border-y border-gk-line bg-gk-line">
        <div className="bg-white px-6 py-3">
          <dt className="text-xs text-gk-muted">This month</dt>
          <dd className="tabular mt-0.5 font-semibold text-gk-ink">
            {formatMinutes(monthMinutes)}
          </dd>
        </div>
        <div className="bg-white px-6 py-3">
          <dt className="text-xs text-gk-muted">Last visit</dt>
          <dd className="tabular mt-0.5 font-semibold text-gk-ink">
            {last ? formatDay(last.check_in_time) : 'None yet'}
          </dd>
        </div>
      </dl>

      <div className="flex flex-col gap-4 p-6">
        {typeof progress === 'number' && progress > 0 && (
          <div>
            <div className="flex justify-between text-sm">
              <span className="text-gk-muted">Planned activities done</span>
              <span className="tabular font-semibold text-gk-ink">
                {progress}%
              </span>
            </div>
            <div
              className="mt-2 h-2 rounded-full bg-slate-100"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${student.name}: planned activities done`}
            >
              <div
                className="h-2 rounded-full bg-gk-brand"
                style={{ width: `${Math.min(100, progress)}%` }}
              />
            </div>
          </div>
        )}

        <div>
          <p className="text-xs text-gk-muted">Tutors</p>
          {tutors.length > 0 ? (
            <p className="mt-0.5 text-sm text-gk-ink">{tutors.join(', ')}</p>
          ) : (
            <p className="mt-0.5 text-sm text-gk-ink">None assigned yet</p>
          )}
        </div>

        {subjects.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Subjects">
            {subjects.slice(0, 6).map(name => (
              <li
                key={name}
                className="rounded-full px-2.5 py-1 text-xs font-medium"
                style={{ background: tone.bg, color: tone.fg }}
              >
                {name}
              </li>
            ))}
            {subjects.length > 6 && (
              <li className="px-1 py-1 text-xs text-gk-subtle">
                +{subjects.length - 6} more
              </li>
            )}
          </ul>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onViewDataSheets}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gk-line px-4 text-sm font-semibold text-gk-ink transition-colors duration-150 hover:bg-slate-50"
          >
            <NotebookPen size={18} strokeWidth={STROKE} aria-hidden="true" />
            Lesson notes
          </button>
          <button
            type="button"
            onClick={onAssignTeacher}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gk-line px-4 text-sm font-semibold text-gk-ink transition-colors duration-150 hover:bg-slate-50"
          >
            <Link2 size={18} strokeWidth={STROKE} aria-hidden="true" />
            Assign tutor
          </button>
        </div>

        {onSaveActivities && (
          <ActivitiesPanel
            student={student}
            tone={tone}
            onSave={onSaveActivities}
          />
        )}

        <FaceRecognitionSetting
          studentId={student.id}
          studentName={student.name}
        />
        <HomeLocationSetting
          studentId={student.id}
          studentName={student.name}
        />

        <button
          type="button"
          onClick={() => setShowPlan(v => !v)}
          aria-expanded={showPlan}
          className="flex min-h-[44px] items-center justify-between rounded-xl px-1 text-sm font-semibold text-gk-ink transition-colors duration-150 hover:text-gk-brand"
        >
          Learning plan
          <ChevronDown
            size={18}
            strokeWidth={STROKE}
            aria-hidden="true"
            className={`transition-transform duration-150 ${showPlan ? 'rotate-180' : ''}`}
          />
        </button>
        {showPlan && (
          <StudentProfileCard
            student={student}
            teachers={teachers}
            hideHeader
          />
        )}
      </div>
    </article>
  );
}
