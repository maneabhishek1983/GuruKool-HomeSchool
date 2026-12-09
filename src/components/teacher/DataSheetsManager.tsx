'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from 'lucide-react';
import {
  BEHAVIOUR_OPTIONS,
  CATEGORY_ORDER,
  COOPERATION_SCALE,
  categoryLabel,
} from '@/lib/lesson-notes';

const STROKE = 1.75;

interface AssignedStudent {
  id: string;
  name: string;
  grade: string;
  country: string;
  parentId?: string;
  /** Activity lists the parent chose, keyed like the student profile. */
  activities?: Record<string, string[]>;
}

interface StudentActivity {
  id: string;
  name: string;
  category:
    | 'socialization'
    | 'physical_education'
    | 'extracurricular'
    | 'community'
    | 'sensory'
    | 'writing'
    | 'communication'
    | 'social'
    | 'motor'
    | 'academic';
}

interface ActivityEntry {
  id: string;
  activityId: string;
  activityName: string;
  category: string;
  completed: boolean;
  cooperationLevel: string;
  behaviour: string;
  comments: string;
  date: string;
}

interface DataSheetsManagerProps {
  teacherId: string;
  selectedDate?: string;
  assignedStudents?: AssignedStudent[];
}

export const DataSheetsManager: React.FC<DataSheetsManagerProps> = ({
  teacherId,
  selectedDate: initialDate,
  assignedStudents: propStudents,
}) => {
  const [selectedDate, setSelectedDate] = useState(
    initialDate || new Date().toISOString().split('T')[0]
  );
  const [students, setStudents] = useState<AssignedStudent[]>([]);
  const [selectedStudent, setSelectedStudent] =
    useState<AssignedStudent | null>(null);
  const [studentActivities, setStudentActivities] = useState<StudentActivity[]>(
    []
  );
  const [activityEntries, setActivityEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showAllBehaviours, setShowAllBehaviours] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    loadStudents();
  }, [teacherId, propStudents]);

  useEffect(() => {
    if (selectedStudent) {
      loadStudentActivities(selectedStudent.id);
    }
  }, [selectedStudent, selectedDate]);

  const loadStudents = async () => {
    setLoading(true);
    try {
      if (propStudents && propStudents.length > 0) {
        setStudents(propStudents);
        setLoading(false);
        return;
      }

      const response = await fetch(
        `/api/teacher/dashboard?userId=${teacherId}`
      );
      if (response.ok) {
        const data = await response.json();
        if (data.students && data.students.length > 0) {
          setStudents(data.students);
        }
      }
    } catch (error) {
      console.error('Error loading students:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadStudentActivities = async (studentId: string) => {
    setLoading(true);
    try {
      // Fetch student profile to get their selected activities
      // The teacher dashboard sends each child's chosen activities; fall back
      // to the student record for callers that don't.
      const fromDashboard = students.find(
        st => st.id === studentId
      )?.activities;
      let student: Record<string, any> | null = fromDashboard ?? null;
      if (!student) {
        const response = await fetch(`/api/students/${studentId}`);
        if (response.ok) {
          const body = await response.json();
          student = body?.data ?? body;
        }
      }
      if (student) {
        const activities: StudentActivity[] = [];

        // Add socialization activities
        if (student.selectedSocialization) {
          student.selectedSocialization.forEach(
            (item: { id: string; name: string }) => {
              activities.push({
                id: item.id,
                name: item.name,
                category: 'socialization',
              });
            }
          );
        }

        // Add physical education activities
        if (student.selectedPhysicalEducation) {
          student.selectedPhysicalEducation.forEach(
            (item: { id: string; name: string }) => {
              activities.push({
                id: item.id,
                name: item.name,
                category: 'physical_education',
              });
            }
          );
        }

        // Add extracurricular activities
        if (student.selectedExtracurricular) {
          student.selectedExtracurricular.forEach(
            (item: { id: string; name: string }) => {
              activities.push({
                id: item.id,
                name: item.name,
                category: 'extracurricular',
              });
            }
          );
        }

        // Add community involvement
        if (student.selectedCommunityInvolvement) {
          student.selectedCommunityInvolvement.forEach(
            (item: { id: string; name: string }) => {
              activities.push({
                id: item.id,
                name: item.name,
                category: 'community',
              });
            }
          );
        }

        // Add sensory activities
        if (student.selectedSensoryActivities) {
          student.selectedSensoryActivities.forEach(
            (name: string, index: number) => {
              activities.push({
                id: `sensory-${index}`,
                name,
                category: 'sensory',
              });
            }
          );
        }

        // Add writing activities
        if (student.selectedWritingActivities) {
          student.selectedWritingActivities.forEach(
            (name: string, index: number) => {
              activities.push({
                id: `writing-${index}`,
                name,
                category: 'writing',
              });
            }
          );
        }

        // Add communication activities
        if (student.selectedCommunicationActivities) {
          student.selectedCommunicationActivities.forEach(
            (name: string, index: number) => {
              activities.push({
                id: `comm-${index}`,
                name,
                category: 'communication',
              });
            }
          );
        }

        // Add social activities
        if (student.selectedSocialActivities) {
          student.selectedSocialActivities.forEach(
            (name: string, index: number) => {
              activities.push({
                id: `social-${index}`,
                name,
                category: 'social',
              });
            }
          );
        }

        // Add motor activities
        if (student.selectedMotorActivities) {
          student.selectedMotorActivities.forEach(
            (name: string, index: number) => {
              activities.push({
                id: `motor-${index}`,
                name,
                category: 'motor',
              });
            }
          );
        }

        // Add academic activities
        if (student.selectedAcademicActivities) {
          student.selectedAcademicActivities.forEach(
            (name: string, index: number) => {
              activities.push({
                id: `academic-${index}`,
                name,
                category: 'academic',
              });
            }
          );
        }

        setStudentActivities(activities);

        // Initialize activity entries for the selected date
        const dateStr =
          selectedDate || new Date().toISOString().split('T')[0] || '';
        const entries: ActivityEntry[] = activities.map(activity => ({
          id: `${activity.id}-${dateStr}`,
          activityId: activity.id,
          activityName: activity.name,
          category: activity.category,
          completed: false,
          cooperationLevel: '',
          behaviour: '',
          comments: '',
          date: dateStr,
        }));

        setActivityEntries(entries);

        // Try to load saved entries from database
        await loadSavedEntries(studentId, dateStr);
      }
    } catch (error) {
      console.error('Error loading student activities:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadSavedEntries = async (studentId: string, date: string) => {
    try {
      const response = await fetch(
        `/api/data-sheets/entries?studentId=${studentId}&date=${date}`
      );
      if (response.ok) {
        const savedEntries = await response.json();
        if (savedEntries && savedEntries.length > 0) {
          // Merge saved entries with current entries
          setActivityEntries(prev =>
            prev.map(entry => {
              const saved = savedEntries.find(
                (s: ActivityEntry) => s.activityId === entry.activityId
              );
              return saved ? { ...entry, ...saved } : entry;
            })
          );
        }
      }
    } catch (error) {
      console.error('Error loading saved entries:', error);
    }
  };

  const updateEntry = (
    entryId: string,
    field: keyof ActivityEntry,
    value: string | boolean
  ) => {
    setActivityEntries(prev =>
      prev.map(entry =>
        entry.id === entryId ? { ...entry, [field]: value } : entry
      )
    );
  };

  const handleSave = async () => {
    if (!selectedStudent) return;

    setSaving(true);
    setSaveMessage(null);

    try {
      const response = await fetch('/api/data-sheets/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: selectedStudent.id,
          teacherId,
          date: selectedDate,
          entries: activityEntries.filter(e => e.completed),
        }),
      });

      if (response.ok) {
        setSaveMessage('Data sheet saved successfully!');
        setTimeout(() => setSaveMessage(null), 3000);
      } else {
        setSaveMessage('Error saving data sheet. Please try again.');
      }
    } catch (error) {
      console.error('Error saving data sheet:', error);
      setSaveMessage('Error saving data sheet. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const covered = activityEntries.filter(e => e.completed);
  const q = search.trim().toLowerCase();
  const groups = CATEGORY_ORDER.concat(
    Array.from(new Set(activityEntries.map(e => e.category))).filter(
      c => !CATEGORY_ORDER.includes(c)
    )
  )
    .map(cat => ({
      cat,
      entries: activityEntries.filter(
        e =>
          e.category === cat && (!q || e.activityName.toLowerCase().includes(q))
      ),
    }))
    .filter(g => g.entries.length > 0);

  const shiftDate = (days: number) => {
    const d = new Date(`${selectedDate}T12:00:00`);
    d.setDate(d.getDate() + days);
    setSelectedDate(d.toISOString().split('T')[0] ?? selectedDate);
  };
  const isToday = selectedDate === new Date().toISOString().split('T')[0];

  if (loading && students.length === 0) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading">
        {[0, 1].map(i => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-white" />
        ))}
      </div>
    );
  }

  const dateControl = (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => shiftDate(-1)}
        aria-label="Previous day"
        className="flex h-11 w-11 items-center justify-center rounded-xl text-gk-muted hover:bg-slate-100 hover:text-gk-ink"
      >
        <ChevronLeft size={20} strokeWidth={STROKE} aria-hidden="true" />
      </button>
      <label className="relative">
        <span className="sr-only">Lesson date</span>
        <input
          type="date"
          value={selectedDate}
          onChange={e => setSelectedDate(e.target.value)}
          className="tabular min-h-[44px] rounded-xl border border-gk-line bg-white px-3 text-sm font-semibold text-gk-ink focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20"
        />
      </label>
      <button
        type="button"
        onClick={() => shiftDate(1)}
        disabled={isToday}
        aria-label="Next day"
        className="flex h-11 w-11 items-center justify-center rounded-xl text-gk-muted hover:bg-slate-100 hover:text-gk-ink disabled:opacity-30"
      >
        <ChevronRight size={20} strokeWidth={STROKE} aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Choose the child */}
      {!selectedStudent && (
        <section className="rounded-2xl border border-gk-line bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-lg font-bold text-gk-ink">
              Who did you teach?
            </h3>
            {dateControl}
          </div>
          {students.length === 0 ? (
            <p className="py-8 text-center text-gk-muted">
              No children are assigned to you yet. The parent assigns you from
              their Home page.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-gk-line overflow-hidden rounded-xl border border-gk-line">
              {students.map(student => (
                <li key={student.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedStudent(student)}
                    className="flex min-h-[64px] w-full items-center gap-3 px-4 text-left transition-colors duration-150 hover:bg-slate-50"
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-gk-brand-tint font-display font-bold text-gk-brand"
                    >
                      {student.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-gk-ink">
                        {student.name}
                      </span>
                      <span className="block text-sm text-gk-muted">
                        {student.grade}
                      </span>
                    </span>
                    <ChevronRight
                      size={20}
                      strokeWidth={STROKE}
                      className="text-gk-subtle"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {selectedStudent && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedStudent(null);
                  setStudentActivities([]);
                  setActivityEntries([]);
                  setSearch('');
                }}
                aria-label="Back to children"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-gk-muted hover:bg-slate-100 hover:text-gk-ink"
              >
                <ArrowLeft size={20} strokeWidth={STROKE} aria-hidden="true" />
              </button>
              <h3 className="font-display text-lg font-bold text-gk-ink">
                {selectedStudent.name}
              </h3>
            </div>
            {dateControl}
          </div>

          {loading ? (
            <div className="h-40 animate-pulse rounded-2xl bg-white" />
          ) : studentActivities.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gk-line-strong bg-white p-8 text-center">
              <p className="mb-2 font-semibold text-gk-ink">
                No activities to record yet
              </p>
              <p className="mx-auto max-w-sm text-sm text-gk-muted">
                The parent chooses these on their Home page: the child&apos;s
                card, then &ldquo;What tutors record&rdquo;. They will show here
                as soon as they are saved.
              </p>
            </div>
          ) : (
            <>
              {/* Step 1: what was covered */}
              <section className="rounded-2xl border border-gk-line bg-white p-5 sm:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="font-display font-bold text-gk-ink">
                    What did you cover?
                  </h4>
                  <p className="text-sm text-gk-muted">Tap each one you did</p>
                </div>
                {activityEntries.length > 12 && (
                  <label className="relative mt-3 block">
                    <span className="sr-only">Find an activity</span>
                    <Search
                      size={16}
                      strokeWidth={2}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gk-subtle"
                      aria-hidden="true"
                    />
                    <input
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="Find an activity"
                      className="min-h-[44px] w-full rounded-xl border border-gk-line pl-9 pr-3 text-sm text-gk-ink placeholder:text-gk-subtle focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20"
                    />
                  </label>
                )}
                <div className="mt-4 space-y-4">
                  {groups.map(g => (
                    <div key={g.cat}>
                      <p className="mb-2 text-xs font-semibold text-gk-subtle">
                        {categoryLabel(g.cat)}
                      </p>
                      <ul className="flex flex-wrap gap-2">
                        {g.entries.map(entry => (
                          <li key={entry.id}>
                            <button
                              type="button"
                              aria-pressed={entry.completed}
                              onClick={() =>
                                updateEntry(
                                  entry.id,
                                  'completed',
                                  !entry.completed
                                )
                              }
                              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 text-sm transition-colors duration-150 ${
                                entry.completed
                                  ? 'border-gk-brand bg-gk-brand text-white'
                                  : 'border-gk-line text-gk-muted hover:border-gk-line-strong hover:text-gk-ink'
                              }`}
                            >
                              {entry.completed && (
                                <Check
                                  size={14}
                                  strokeWidth={2.5}
                                  aria-hidden="true"
                                />
                              )}
                              {entry.activityName}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  {groups.length === 0 && (
                    <p className="text-sm text-gk-muted">
                      Nothing matches &ldquo;{search}&rdquo;.
                    </p>
                  )}
                </div>
              </section>

              {/* Step 2: how it went */}
              {covered.length > 0 && (
                <section aria-labelledby="how-it-went">
                  <h4
                    id="how-it-went"
                    className="mb-3 font-display font-bold text-gk-ink"
                  >
                    How did it go?
                  </h4>
                  <ul className="space-y-3">
                    <AnimatePresence initial={false}>
                      {covered.map(entry => (
                        <motion.li
                          key={entry.id}
                          layout
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.15 }}
                          className="rounded-2xl border border-gk-line bg-white p-4 sm:p-5"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <p className="font-semibold text-gk-ink">
                              {entry.activityName}
                              <span className="ml-2 text-xs font-normal text-gk-subtle">
                                {categoryLabel(entry.category)}
                              </span>
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                updateEntry(entry.id, 'completed', false)
                              }
                              aria-label={`Remove ${entry.activityName}`}
                              className="-m-2 flex h-10 w-10 flex-none items-center justify-center rounded-lg text-gk-subtle hover:bg-slate-100 hover:text-gk-ink"
                            >
                              <X
                                size={18}
                                strokeWidth={STROKE}
                                aria-hidden="true"
                              />
                            </button>
                          </div>

                          <fieldset className="mt-3">
                            <legend className="mb-2 text-xs font-semibold text-gk-muted">
                              Co-operation
                            </legend>
                            <div className="grid grid-cols-5 gap-1 rounded-xl bg-slate-100 p-1">
                              {COOPERATION_SCALE.map(c => {
                                const on = entry.cooperationLevel === c.value;
                                return (
                                  <button
                                    key={c.value}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() =>
                                      updateEntry(
                                        entry.id,
                                        'cooperationLevel',
                                        on ? '' : c.value
                                      )
                                    }
                                    className="min-h-[40px] rounded-lg px-1 text-xs font-semibold transition-colors duration-150 sm:text-sm"
                                    style={
                                      on
                                        ? {
                                            background: c.bg,
                                            color: c.fg,
                                            boxShadow: `inset 0 0 0 1.5px ${c.dot}`,
                                          }
                                        : { color: '#475569' }
                                    }
                                  >
                                    {c.label}
                                  </button>
                                );
                              })}
                            </div>
                          </fieldset>

                          <fieldset className="mt-3">
                            <legend className="mb-2 text-xs font-semibold text-gk-muted">
                              How they seemed
                            </legend>
                            <ul className="flex flex-wrap gap-1.5">
                              {BEHAVIOUR_OPTIONS.filter(
                                (b, i) =>
                                  i < 6 ||
                                  showAllBehaviours[entry.id] ||
                                  b.value === entry.behaviour
                              ).map(b => {
                                const on = entry.behaviour === b.value;
                                return (
                                  <li key={b.value}>
                                    <button
                                      type="button"
                                      aria-pressed={on}
                                      onClick={() =>
                                        updateEntry(
                                          entry.id,
                                          'behaviour',
                                          on ? '' : b.value
                                        )
                                      }
                                      className={`min-h-[36px] rounded-full border px-3 text-sm transition-colors duration-150 ${
                                        on
                                          ? 'border-gk-ink bg-gk-ink text-white'
                                          : 'border-gk-line text-gk-muted hover:text-gk-ink'
                                      }`}
                                    >
                                      {b.label}
                                    </button>
                                  </li>
                                );
                              })}
                              {!showAllBehaviours[entry.id] && (
                                <li>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setShowAllBehaviours(s => ({
                                        ...s,
                                        [entry.id]: true,
                                      }))
                                    }
                                    className="min-h-[36px] px-2 text-sm font-semibold text-gk-brand"
                                  >
                                    More…
                                  </button>
                                </li>
                              )}
                            </ul>
                          </fieldset>

                          <label className="mt-3 block">
                            <span className="mb-2 block text-xs font-semibold text-gk-muted">
                              Comment for the parent
                            </span>
                            <textarea
                              rows={2}
                              value={entry.comments}
                              onChange={e =>
                                updateEntry(
                                  entry.id,
                                  'comments',
                                  e.target.value
                                )
                              }
                              placeholder="What went well, what to practise next"
                              className="w-full resize-y rounded-xl border border-gk-line px-3 py-2 text-sm text-gk-ink placeholder:text-gk-subtle focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20"
                            />
                          </label>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                </section>
              )}

              {/* Save bar */}
              <div className="sticky bottom-20 z-10 flex items-center justify-between gap-3 rounded-2xl border border-gk-line bg-white/95 p-3 pl-5 shadow-sm backdrop-blur lg:bottom-4">
                <p className="text-sm text-gk-muted" aria-live="polite">
                  {saveMessage ? (
                    <span
                      className={
                        saveMessage.includes('success')
                          ? 'font-semibold text-gk-ok-fg'
                          : 'font-semibold text-gk-err-fg'
                      }
                    >
                      {saveMessage.includes('success')
                        ? 'Saved. The parent can see these notes now.'
                        : saveMessage}
                    </span>
                  ) : (
                    <>
                      <span className="tabular font-semibold text-gk-ink">
                        {covered.length}
                      </span>{' '}
                      {covered.length === 1 ? 'activity' : 'activities'} noted
                    </>
                  )}
                </p>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving || covered.length === 0}
                  className="inline-flex min-h-[44px] flex-none items-center gap-2 rounded-xl bg-gk-brand px-5 font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save lesson notes'}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
