'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { apiFetch } from '@/lib/api-client';
import { useAuthContext } from '@/lib/authContext';
import { motion, AnimatePresence } from 'framer-motion';
import { DataSheetsManager } from '@/components/teacher/DataSheetsManager';
import { TimesheetManager } from '@/components/teacher/TimesheetManager';
import { QRCheckInOut } from '@/components/teacher/QRCheckInOut';
import { BiometricCheckIn } from '@/components/teacher/BiometricCheckIn';
import { MonthlyTimesheetReport } from '@/components/teacher/MonthlyTimesheetReport';
import { useFaceRecognitionAvailability } from '@/hooks/useFaceRecognitionAvailability';

// Lazy-load FaceCheckIn to avoid bundling face-api.js when not needed
const FaceCheckIn = React.lazy(
  () => import('@/components/teacher/FaceCheckIn')
);
import { GlassStatCard } from '@/components/layouts/LiquidLearningLayout';
import TeacherDashboardHero from '@/components/teacher/TeacherDashboardHero';
import { WorkerHandshake } from '@/components/handshake/WorkerHandshake';
import { HANDSHAKE_ON } from '@/components/handshake/api';
import { useTabParam } from '@/lib/useTabParam';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.1 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

type TabId = 'checkin' | 'timesheet' | 'overview' | 'data-sheets' | 'sessions';

const TAB_IDS = [
  'overview',
  'checkin',
  'timesheet',
  'data-sheets',
  'sessions',
] as const satisfies readonly TabId[];

/** The page heading for each part of the tutor's app. */
const TAB_TITLES: Record<TabId, string> = {
  overview: 'Today',
  checkin: 'Check in or out',
  timesheet: 'Hours',
  'data-sheets': 'Lesson notes',
  sessions: 'Visits',
};

export default function TeacherDashboard() {
  const { user } = useAuthContext();
  const { canUseFaceRecognition } = useFaceRecognitionAvailability();
  const [activeTab, setActiveTab] = useTabParam<TabId>(TAB_IDS, 'overview');
  const [checkInMethod, setCheckInMethod] = useState<
    'code' | 'device' | 'handshake'
  >('code');
  const [dashboardStats, setDashboardStats] = useState({
    assignedStudents: 0,
    activeSessions: 0,
    totalHoursThisWeek: 0,
    completedSessionsThisWeek: 0,
  });
  const [upcomingSession, setUpcomingSession] = useState<{
    studentName: string;
    time: string;
  } | null>(null);
  const [assignedStudents, setAssignedStudents] = useState<
    Array<{
      id: string;
      name: string;
      grade: string;
      country: string;
      progress: number;
    }>
  >([]);
  const [isLoadingStats, setIsLoadingStats] = useState(true);
  // null until the first load; false when no parent has added this teacher.
  const [hasTeacherProfile, setHasTeacherProfile] = useState<boolean | null>(
    null
  );

  const [statsError, setStatsError] = useState(false);
  const statsInFlight = useRef(false);

  // Keyed on the id: the user object is replaced on every token refresh,
  // which used to reload the dashboard three or four times per visit.
  useEffect(() => {
    if (user?.id) {
      loadDashboardStats();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Preload face-api models when face recognition is available
  useEffect(() => {
    if (canUseFaceRecognition) {
      import('@/services/face-recognition.service').then(mod => {
        const service = mod.FaceRecognitionService.getInstance();
        if (!service.isReady()) {
          service.loadModels().catch(() => {
            // Silently fail — FaceCheckIn will handle errors
          });
        }
      });
    }
  }, [canUseFaceRecognition]);

  const loadDashboardStats = async () => {
    if (!user?.id) {
      return;
    }

    if (statsInFlight.current) {
      return;
    }
    statsInFlight.current = true;
    setIsLoadingStats(true);
    setStatsError(false);
    try {
      // apiFetch adds the access token itself, so the first load does not
      // depend on the interceptor being installed yet. One retry covers a
      // token that was still refreshing.
      let response = await apiFetch('/api/teacher/dashboard');
      if (!response.ok && response.status !== 403) {
        await new Promise(r => setTimeout(r, 800));
        response = await apiFetch('/api/teacher/dashboard');
      }
      if (!response.ok) {
        // Zeros here would look like real figures, so say it failed.
        setStatsError(true);
        return;
      }
      const data = await response.json();
      setDashboardStats(data.stats);
      setUpcomingSession(data.upcomingSession);
      setAssignedStudents(data.students || []);
      setHasTeacherProfile(data.hasTeacherProfile !== false);
    } catch {
      setStatsError(true);
    } finally {
      statsInFlight.current = false;
      setIsLoadingStats(false);
    }
  };

  // FAB actions for teacher

  if (!user) {
    return null; // AuthGuard sends signed-out people to sign in
  }

  return (
    <>
      {/* Main Content */}
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
        <h1 className="mb-6 font-display text-2xl font-bold tracking-tight text-gk-ink sm:text-3xl">
          {TAB_TITLES[activeTab]}
        </h1>

        {statsError && (
          <div
            role="alert"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gk-err-bg p-4 text-gk-err-fg"
          >
            <p>
              Your visits and hours did not load, so the figures below may be
              wrong.
            </p>
            <button
              type="button"
              onClick={() => loadDashboardStats()}
              className="min-h-[44px] rounded-xl bg-white px-4 font-semibold text-gk-ink"
            >
              Try again
            </button>
          </div>
        )}

        {/* Today: the hero with the check-in button */}
        {activeTab === 'overview' && (
          <TeacherDashboardHero
            teacherName={user.name}
            activeSessions={dashboardStats.activeSessions}
            totalHours={dashboardStats.totalHoursThisWeek}
            {...(upcomingSession ? { upcomingSession } : {})}
            onCheckIn={() => setActiveTab('checkin')}
            onViewSchedule={() => setActiveTab('sessions')}
            className="mb-8"
          />
        )}

        {hasTeacherProfile === false && (
          <div
            role="status"
            className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900"
          >
            <p className="font-semibold">No family has added you yet</p>
            <p className="mt-1 text-sm">
              Ask the parent to add you as a teacher using this email address (
              {user?.email}). Once they have, your students and check-in will
              appear here.
            </p>
          </div>
        )}
        {hasTeacherProfile === true &&
          !isLoadingStats &&
          assignedStudents.length === 0 && (
            <div
              role="status"
              className="mb-6 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sky-900"
            >
              <p className="font-semibold">No students assigned yet</p>
              <p className="mt-1 text-sm">
                The parent needs to assign you to a student before you can check
                in.
              </p>
            </div>
          )}

        <AnimatePresence mode="wait">
          {/* Check-In/Out Tab */}
          {activeTab === 'checkin' && (
            <motion.div
              key="checkin"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <div
                role="tablist"
                aria-label="Check-in method"
                className="mx-auto mb-2 flex max-w-2xl gap-2 px-6"
              >
                {(
                  [
                    { id: 'code', label: "Child's face or QR code" },
                    { id: 'device', label: 'My fingerprint' },
                    // Two-phone handshake pilot: only when the flag is on.
                    ...(HANDSHAKE_ON
                      ? [{ id: 'handshake', label: 'Handshake' } as const]
                      : []),
                  ] as const
                ).map(option => (
                  <button
                    key={option.id}
                    type="button"
                    role="tab"
                    aria-selected={checkInMethod === option.id}
                    onClick={() => setCheckInMethod(option.id)}
                    className={`flex-1 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
                      checkInMethod === option.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-white/70 text-slate-700 hover:bg-white'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              {HANDSHAKE_ON && checkInMethod === 'handshake' ? (
                <div className="px-4 sm:px-6">
                  <WorkerHandshake onChange={() => loadDashboardStats()} />
                </div>
              ) : checkInMethod === 'device' ? (
                <BiometricCheckIn
                  students={assignedStudents.map(student => ({
                    id: student.id,
                    name: student.name,
                  }))}
                  onSuccess={() => loadDashboardStats()}
                />
              ) : (
                <>
                  {canUseFaceRecognition ? (
                    <Suspense
                      fallback={
                        <div className="flex items-center justify-center py-12">
                          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
                        </div>
                      }
                    >
                      <FaceCheckIn
                        onSuccess={entry => {
                          console.log('Check-in/out successful:', entry);
                          loadDashboardStats();
                        }}
                        onError={error => {
                          console.error('Check-in/out error:', error);
                        }}
                      />
                    </Suspense>
                  ) : (
                    <QRCheckInOut
                      onSuccess={entry => {
                        console.log('Check-in/out successful:', entry);
                        loadDashboardStats();
                      }}
                      onError={error => {
                        console.error('Check-in/out error:', error);
                      }}
                    />
                  )}
                </>
              )}
            </motion.div>
          )}

          {/* Timesheet Report Tab */}
          {activeTab === 'timesheet' && (
            <motion.div
              key="timesheet"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <MonthlyTimesheetReport
                teacherId={user?.id || ''}
                teacherName={user?.name || ''}
              />
            </motion.div>
          )}

          {/* Overview Tab */}
          {activeTab === 'overview' && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              {/* Stats Grid */}
              <motion.div
                variants={containerVariants}
                initial="hidden"
                animate="visible"
                className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8"
              >
                <motion.div variants={itemVariants}>
                  <GlassStatCard
                    title="Assigned Students"
                    value={dashboardStats.assignedStudents}
                    color="primary"
                    icon={
                      <svg
                        className="w-6 h-6"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
                        />
                      </svg>
                    }
                  />
                </motion.div>
                <motion.div variants={itemVariants}>
                  <GlassStatCard
                    title="Active Sessions"
                    value={dashboardStats.activeSessions}
                    color="success"
                    icon={
                      <svg
                        className="w-6 h-6"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.746 0 3.332.477 4.5 1.253v13C19.832 18.477 18.246 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                        />
                      </svg>
                    }
                  />
                </motion.div>
                <motion.div variants={itemVariants}>
                  <GlassStatCard
                    title="Hours This Week"
                    value={`${dashboardStats.totalHoursThisWeek}h`}
                    color="secondary"
                    icon={
                      <svg
                        className="w-6 h-6"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                    }
                  />
                </motion.div>
              </motion.div>

              {/* Recent Students & Quick Actions Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Assigned Students */}
                <motion.div
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.3 }}
                  className="bg-white/90 backdrop-blur-xl rounded-2xl shadow-lg border border-slate-200/50 overflow-hidden"
                >
                  <div className="px-6 py-4 border-b border-slate-200/50 bg-gradient-to-r from-slate-50 to-white">
                    <h2 className="text-lg font-semibold text-slate-900">
                      Assigned Students
                    </h2>
                  </div>
                  <div className="p-6">
                    {isLoadingStats ? (
                      <div className="flex items-center justify-center py-8">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                      </div>
                    ) : assignedStudents.length === 0 ? (
                      <div className="text-center py-8">
                        <div className="text-4xl mb-3">👨‍🎓</div>
                        <p className="text-slate-600">
                          No students assigned yet
                        </p>
                        <p className="text-sm text-slate-500 mt-1">
                          Students will appear here once a parent assigns you
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {assignedStudents.map((student, index) => (
                          <motion.div
                            key={student.id}
                            initial={{ opacity: 0, x: -10 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ delay: index * 0.1 }}
                            className="flex items-center justify-between p-4 bg-gradient-to-r from-slate-50 to-white rounded-xl border border-slate-100 hover:border-blue-200 hover:shadow-md transition-all duration-200"
                          >
                            <div className="flex items-center space-x-3">
                              <div className="w-10 h-10 bg-gradient-to-br from-blue-600 to-teal-500 rounded-full flex items-center justify-center text-white font-medium shadow-lg shadow-blue-500/20">
                                {student.name.charAt(0)}
                              </div>
                              <div>
                                <p className="font-medium text-slate-900">
                                  {student.name}
                                </p>
                                <p className="text-sm text-slate-600">
                                  {student.grade} • {student.country}
                                </p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="text-sm font-semibold text-slate-900">
                                {student.progress}%
                              </p>
                              <div className="w-16 h-1.5 bg-slate-200 rounded-full mt-1 overflow-hidden">
                                <div
                                  className="h-full bg-gradient-to-r from-blue-500 to-teal-500 rounded-full"
                                  style={{ width: `${student.progress}%` }}
                                />
                              </div>
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    )}
                  </div>
                </motion.div>

                {/* Quick Actions */}
                <motion.div
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.4 }}
                  className="bg-white/90 backdrop-blur-xl rounded-2xl shadow-lg border border-slate-200/50 overflow-hidden"
                >
                  <div className="px-6 py-4 border-b border-slate-200/50 bg-gradient-to-r from-slate-50 to-white">
                    <h2 className="text-lg font-semibold text-slate-900">
                      Quick Actions
                    </h2>
                  </div>
                  <div className="p-6">
                    <div className="space-y-3">
                      {[
                        {
                          label: 'Check In / Out',
                          icon: '📍',
                          color: 'from-green-500 to-emerald-600',
                          action: () => setActiveTab('checkin'),
                        },
                        {
                          label: 'View Timesheet',
                          icon: '📊',
                          color: 'from-blue-500 to-blue-600',
                          action: () => setActiveTab('timesheet'),
                        },
                        {
                          label: 'Manage Sessions',
                          icon: '📅',
                          color: 'from-amber-500 to-orange-600',
                          action: () => setActiveTab('sessions'),
                        },
                        {
                          label: 'Refresh Data',
                          icon: '🔄',
                          color: 'from-teal-500 to-teal-600',
                          action: () => loadDashboardStats(),
                        },
                      ].map((action, index) => (
                        <motion.button
                          key={index}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.1 * index }}
                          whileHover={{ scale: 1.02, x: 4 }}
                          whileTap={{ scale: 0.98 }}
                          onClick={action.action}
                          className="w-full flex items-center justify-between p-4 bg-gradient-to-r from-slate-50 to-white rounded-xl border border-slate-100 hover:border-slate-200 hover:shadow-md transition-all duration-200 group"
                        >
                          <div className="flex items-center space-x-3">
                            <div
                              className={`w-10 h-10 bg-gradient-to-br ${action.color} rounded-lg flex items-center justify-center text-white shadow-lg`}
                            >
                              <span className="text-lg">{action.icon}</span>
                            </div>
                            <span className="font-medium text-slate-900">
                              {action.label}
                            </span>
                          </div>
                          <svg
                            className="w-5 h-5 text-slate-400 group-hover:text-slate-600 group-hover:translate-x-1 transition-all"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M9 5l7 7-7 7"
                            />
                          </svg>
                        </motion.button>
                      ))}
                    </div>
                  </div>
                </motion.div>
              </div>

              {/* Academic Standards Support */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
                className="mt-8 bg-white/90 backdrop-blur-xl rounded-2xl shadow-lg border border-slate-200/50 overflow-hidden"
              >
                <div className="px-6 py-4 border-b border-slate-200/50 bg-gradient-to-r from-slate-50 to-white">
                  <h2 className="text-lg font-semibold text-slate-900">
                    Academic Standards Support
                  </h2>
                </div>
                <div className="p-6">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {[
                      {
                        flag: '🇬🇧',
                        title: 'UK Curriculum',
                        desc: 'National Curriculum for England with Reception through Year 11',
                      },
                      {
                        flag: '🇺🇸',
                        title: 'US Standards',
                        desc: 'Common Core State Standards with Kindergarten through Grade 12',
                      },
                      {
                        flag: '🇮🇳',
                        title: 'India NEP 2020',
                        desc: 'National Education Policy with Foundation through Higher Secondary',
                      },
                    ].map((standard, index) => (
                      <motion.div
                        key={index}
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ delay: 0.1 * index }}
                        className="text-center p-6 bg-gradient-to-b from-white to-slate-50 rounded-xl border border-slate-100 hover:border-blue-200 hover:shadow-lg transition-all duration-300"
                      >
                        <div className="w-12 h-12 bg-slate-100 rounded-lg flex items-center justify-center mx-auto mb-3">
                          <span className="text-2xl">{standard.flag}</span>
                        </div>
                        <h3 className="font-medium text-slate-900 mb-2">
                          {standard.title}
                        </h3>
                        <p className="text-sm text-slate-600">
                          {standard.desc}
                        </p>
                      </motion.div>
                    ))}
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}

          {/* Data Sheets Tab */}
          {activeTab === 'data-sheets' && (
            <motion.div
              key="data-sheets"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <DataSheetsManager
                teacherId={user?.id || ''}
                selectedDate={new Date().toISOString().split('T')[0] || ''}
                assignedStudents={assignedStudents}
              />
            </motion.div>
          )}

          {/* Sessions Tab */}
          {activeTab === 'sessions' && (
            <motion.div
              key="sessions"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
            >
              <TimesheetManager
                teacherId={user?.id || ''}
                userId={user?.id || ''}
                onStartSession={() => setActiveTab('checkin')}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
