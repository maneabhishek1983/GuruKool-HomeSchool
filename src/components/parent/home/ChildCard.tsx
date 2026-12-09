'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  Trash2,
  Users,
} from 'lucide-react';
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

/** Edit and remove, kept behind a ••• button so remove is never one stray tap. */
function CardMenu({
  name,
  onEdit,
  onDelete,
}: {
  name: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const item =
    'flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors duration-150';
  return (
    <div ref={ref} className="relative flex-none">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More for ${name}`}
        className="flex h-10 w-10 items-center justify-center rounded-xl text-gk-muted transition-colors duration-150 hover:bg-white/70 hover:text-gk-ink"
      >
        <MoreHorizontal size={20} strokeWidth={STROKE} aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-11 z-20 w-48 rounded-xl border border-gk-hairline bg-white p-1.5 shadow-gk-pop"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
            className={`${item} text-gk-ink hover:bg-slate-100`}
          >
            <Pencil size={16} strokeWidth={STROKE} aria-hidden="true" />
            Edit profile
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            className={`${item} text-gk-err-fg hover:bg-gk-err-bg`}
          >
            <Trash2 size={16} strokeWidth={STROKE} aria-hidden="true" />
            Remove child
          </button>
        </div>
      )}
    </div>
  );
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
      id={`child-${student.id}`}
      className="flex scroll-mt-24 flex-col rounded-2xl border border-gk-hairline bg-white shadow-gk-card"
    >
      {/* Header zone */}
      <div
        className="flex items-center gap-4 rounded-t-2xl border-b border-gk-hairline px-5 py-4 sm:px-6"
        style={{ background: tone.zone }}
      >
        <span
          aria-hidden="true"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full font-display text-lg font-bold ring-2 ring-white"
          style={{ background: tone.bg, color: tone.fg }}
        >
          {student.name.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-lg font-semibold tracking-tight text-gk-ink">
            {student.name}
          </h3>
          <p className="truncate text-sm text-gk-muted">
            <span className="tabular">{student.age}</span> years ·{' '}
            {student.academicStandard?.name ?? student.grade}
          </p>
        </div>
        <CardMenu name={student.name} onEdit={onEdit} onDelete={onDelete} />
      </div>

      <div className="flex flex-col gap-5 p-5 sm:p-6">
        {/* Metric tiles */}
        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-gk-canvas px-4 py-3">
            <dt className="text-xs font-medium text-gk-subtle">This month</dt>
            <dd className="tabular mt-1 font-display text-lg font-semibold text-gk-ink">
              {formatMinutes(monthMinutes)}
            </dd>
          </div>
          <div className="rounded-xl bg-gk-canvas px-4 py-3">
            <dt className="text-xs font-medium text-gk-subtle">Last visit</dt>
            <dd className="tabular mt-1 font-display text-lg font-semibold text-gk-ink">
              {last ? formatDay(last.check_in_time) : 'None yet'}
            </dd>
          </div>
        </dl>

        {typeof progress === 'number' && progress > 0 && (
          <div>
            <div className="flex justify-between text-sm">
              <span className="text-gk-muted">Planned activities done</span>
              <span className="tabular font-semibold text-gk-ink">
                {progress}%
              </span>
            </div>
            <div
              className="mt-2 h-1.5 rounded-full bg-slate-100"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${student.name}: planned activities done`}
            >
              <div
                className="h-1.5 rounded-full bg-gk-brand"
                style={{ width: `${Math.min(100, progress)}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <p className="text-sm text-gk-muted">
            <span className="text-gk-subtle">
              Tutor{tutors.length === 1 ? '' : 's'}:{' '}
            </span>
            <span className="font-medium text-gk-ink">
              {tutors.length > 0 ? tutors.join(', ') : 'none assigned yet'}
            </span>
          </p>
          {subjects.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Subjects">
              {subjects.slice(0, 6).map(name => (
                <li
                  key={name}
                  className="rounded-full border px-2.5 py-0.5 text-xs font-medium"
                  style={{
                    background: tone.zone,
                    color: tone.fg,
                    borderColor: tone.bg,
                  }}
                >
                  {name}
                </li>
              ))}
              {subjects.length > 6 && (
                <li className="px-1 py-0.5 text-xs text-gk-subtle">
                  +{subjects.length - 6} more
                </li>
              )}
            </ul>
          )}
        </div>

        {/* Split action bar */}
        <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-gk-hairline">
          <button
            type="button"
            onClick={onViewDataSheets}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 bg-gk-brand text-sm font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover"
          >
            <NotebookPen size={17} strokeWidth={STROKE} aria-hidden="true" />
            Lesson notes
          </button>
          <button
            type="button"
            onClick={onAssignTeacher}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 border-l border-gk-hairline bg-white text-sm font-semibold text-gk-ink transition-colors duration-150 hover:bg-slate-50"
          >
            <Users size={17} strokeWidth={STROKE} aria-hidden="true" />
            Manage tutors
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
