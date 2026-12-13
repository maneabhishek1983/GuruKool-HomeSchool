'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  FileText,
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
import { formatDay, formatHm, startOfMonth, visitMinutes } from './format';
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
  studentId,
  onEdit,
  onDelete,
}: {
  name: string;
  studentId: string;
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
          <Link
            role="menuitem"
            href={`/reports/evidence?child=${studentId}`}
            className={`${item} text-gk-ink hover:bg-slate-100`}
          >
            <FileText size={16} strokeWidth={STROKE} aria-hidden="true" />
            Monthly visit report
          </Link>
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
  const [showSetup, setShowSetup] = useState(false);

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
      className="flex scroll-mt-24 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_10px_-3px_rgba(15,23,42,0.06)]"
    >
      {/* 1. Tinted header band */}
      <div
        className="flex items-center gap-4 border-b border-slate-100 px-6 py-5"
        style={{ background: tone.zone }}
      >
        <span
          aria-hidden="true"
          className="flex h-11 w-11 flex-none items-center justify-center rounded-full font-display text-lg font-semibold ring-2 ring-white"
          style={{ background: tone.bg, color: tone.fg }}
        >
          {student.name.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-lg font-bold tracking-tight text-gk-ink">
            {student.name}
          </h3>
          <p className="truncate text-[13px] text-gk-muted">
            <span className="tabular">{student.age}</span> years ·{' '}
            {student.academicStandard?.name ?? student.grade}
          </p>
        </div>
        <CardMenu
          name={student.name}
          studentId={student.id}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </div>

      {/* 2. Inset metric strip */}
      <dl className="grid grid-cols-2 gap-3 px-6 pt-5">
        <div className="rounded-xl border border-slate-200/50 bg-[#F8F8F6] p-3.5">
          <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gk-subtle">
            This month
          </dt>
          <dd className="tabular mt-1 font-display text-lg font-bold text-gk-ink">
            {formatHm(monthMinutes)}
          </dd>
        </div>
        <div className="rounded-xl border border-slate-200/50 bg-[#F8F8F6] p-3.5">
          <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gk-subtle">
            Last session
          </dt>
          <dd className="tabular mt-1.5 text-[15px] font-semibold text-gk-ink">
            {last ? formatDay(last.check_in_time) : 'None yet'}
          </dd>
        </div>
      </dl>

      {typeof progress === 'number' && progress > 0 && (
        <div className="px-6 pt-4">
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

      {/* 3. Tutor and subjects */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-6 py-4">
        <p className="flex min-w-0 items-center gap-2 text-sm">
          <span
            aria-hidden="true"
            className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-gk-muted"
          >
            {(tutors[0] ?? '?').charAt(0).toUpperCase()}
          </span>
          <span className="text-gk-subtle">Tutor:</span>
          <span className="truncate font-medium text-gk-ink">
            {tutors.length > 0 ? tutors.join(', ') : 'none yet'}
          </span>
        </p>
        {subjects.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Subjects">
            {subjects.slice(0, 5).map(name => (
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
            {subjects.length > 5 && (
              <li className="px-1 py-0.5 text-xs text-gk-subtle">
                +{subjects.length - 5}
              </li>
            )}
          </ul>
        )}
      </div>

      {/* 4. Action bar */}
      <div className="grid grid-cols-2 gap-3 px-6 pb-5">
        <button
          type="button"
          onClick={onViewDataSheets}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gk-ink text-sm font-semibold text-white transition-colors duration-150 hover:bg-slate-800"
        >
          <NotebookPen size={17} strokeWidth={STROKE} aria-hidden="true" />
          Lesson notes
        </button>
        <button
          type="button"
          onClick={onAssignTeacher}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-gk-ink transition-colors duration-150 hover:bg-slate-50"
        >
          <Users size={17} strokeWidth={STROKE} aria-hidden="true" />
          Manage tutors
        </button>
      </div>

      {/* Footer: what tutors record, check-in set-up, learning plan */}
      <div className="mt-auto divide-y divide-slate-100 border-t border-slate-100 bg-slate-50/50 px-6">
        {onSaveActivities && (
          <div className="py-2">
            <ActivitiesPanel
              student={student}
              tone={tone}
              onSave={onSaveActivities}
              bare
            />
          </div>
        )}
        <div className="py-2">
          <button
            type="button"
            onClick={() => setShowSetup(v => !v)}
            aria-expanded={showSetup}
            className="flex min-h-[44px] w-full items-center justify-between text-sm font-semibold text-gk-ink"
          >
            Check-in set-up
            <ChevronDown
              size={18}
              strokeWidth={STROKE}
              aria-hidden="true"
              className={`text-gk-muted transition-transform duration-150 ${showSetup ? 'rotate-180' : ''}`}
            />
          </button>
          {/* Kept mounted so their own status checks run once. */}
          <div className={showSetup ? 'flex flex-col gap-3 pb-3' : 'hidden'}>
            <FaceRecognitionSetting
              studentId={student.id}
              studentName={student.name}
            />
            <HomeLocationSetting
              studentId={student.id}
              studentName={student.name}
            />
          </div>
        </div>
        <div className="py-2">
          <button
            type="button"
            onClick={() => setShowPlan(v => !v)}
            aria-expanded={showPlan}
            className="flex min-h-[44px] w-full items-center justify-between text-sm font-semibold text-gk-ink"
          >
            Learning plan
            <ChevronDown
              size={18}
              strokeWidth={STROKE}
              aria-hidden="true"
              className={`text-gk-muted transition-transform duration-150 ${showPlan ? 'rotate-180' : ''}`}
            />
          </button>
          {showPlan && (
            <div className="pb-3">
              <StudentProfileCard
                student={student}
                teachers={teachers}
                hideHeader
              />
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
