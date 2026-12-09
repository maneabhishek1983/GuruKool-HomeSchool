'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useAuthContext } from '@/lib/authContext';
import { apiFetch } from '@/lib/api-client';
import { useTabParam } from '@/lib/useTabParam';

type TabId = 'overview' | 'users' | 'visits';
const ADMIN_TABS = ['overview', 'users', 'visits'] as const;
const ADMIN_TITLES: Record<TabId, string> = {
  overview: 'Overview',
  users: 'Users',
  visits: 'Visits',
};

interface Overview {
  counts: {
    users: number;
    parents: number;
    tutors: number;
    admins: number;
    children: number;
    openVisits: number;
    visitsThisWeek: number;
  };
  users: Array<{
    id: string;
    name: string;
    email: string;
    role: 'parent' | 'teacher' | 'admin';
    status: string;
    createdAt: string | null;
    lastActive: string | null;
  }>;
  recentVisits: Array<{
    id: string;
    tutor: string | null;
    child: string | null;
    startedAt: string;
    endedAt: string | null;
    minutes: number | null;
    method: string | null;
  }>;
}

const ROLE_LABEL: Record<string, string> = {
  parent: 'Parent',
  teacher: 'Tutor',
  admin: 'Admin',
};
const METHOD_LABEL: Record<string, string> = {
  qr_code: 'QR code',
  face_recognition: 'Face',
  biometric: 'Fingerprint',
  handshake: 'Handshake',
  manual: 'Manual',
};

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '–';
const clock = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';
const length = (minutes: number | null, open: boolean) => {
  if (open) {
    return 'In progress';
  }
  if (minutes === null) {
    return '–';
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
};

/**
 * The operator's view: real counts, every account and the latest visits.
 * Read only. Accounts are never created here: parents sign up themselves and
 * tutors join from a family's invitation.
 */
export default function AdminDashboard() {
  const { user } = useAuthContext();
  const [activeTab] = useTabParam<TabId>(ADMIN_TABS, 'overview');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch('/api/admin/overview', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || 'Could not load the overview.');
      }
      setData(body as Overview);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the overview.');
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      load();
    }
  }, [user, load]);

  if (!user || user.role !== 'admin') {
    return null; // the admin layout sends others to sign in
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="mb-6 font-display text-2xl font-bold tracking-tight text-gk-ink sm:text-3xl">
        {ADMIN_TITLES[activeTab]}
      </h1>

      {error && (
        <div
          role="alert"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gk-err-bg p-4 text-sm text-gk-err-fg"
        >
          {error}
          <button
            type="button"
            onClick={load}
            className="min-h-[44px] rounded-xl bg-white px-4 font-semibold text-gk-ink"
          >
            Try again
          </button>
        </div>
      )}

      {!data && !error && (
        <div className="h-48 animate-pulse rounded-2xl bg-white" />
      )}

      {data && activeTab === 'overview' && (
        <div className="flex flex-col gap-6">
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-gk-hairline bg-gk-hairline sm:grid-cols-3 lg:grid-cols-6">
            {[
              ['Parents', data.counts.parents],
              ['Tutors', data.counts.tutors],
              ['Children', data.counts.children],
              ['Admins', data.counts.admins],
              ['Visits this week', data.counts.visitsThisWeek],
              ['Visits open now', data.counts.openVisits],
            ].map(([label, value]) => (
              <div key={label} className="bg-white p-4">
                <dt className="text-sm text-gk-muted">{label}</dt>
                <dd className="tabular mt-1 font-display text-2xl font-semibold text-gk-ink">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <VisitList visits={data.recentVisits.slice(0, 6)} />
          <p className="text-sm text-gk-muted">
            Accounts are not created here. Parents sign up themselves; tutors
            join from a family&rsquo;s invitation.
          </p>
        </div>
      )}

      {data && activeTab === 'users' && (
        <section aria-label="All accounts">
          <p className="mb-3 text-sm text-gk-muted">
            {data.counts.users} accounts, newest first.
          </p>
          <ul className="divide-y divide-gk-hairline overflow-hidden rounded-2xl border border-gk-hairline bg-white">
            {data.users.map(u => (
              <li
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-2 p-4"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-gk-ink">{u.name}</p>
                  <p className="truncate text-sm text-gk-muted">{u.email}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="rounded-full bg-gk-sage-tint px-3 py-1 font-semibold text-gk-brand">
                    {ROLE_LABEL[u.role] ?? u.role}
                  </span>
                  {u.status !== 'active' && (
                    <span className="rounded-full bg-gk-wait-bg px-3 py-1 font-semibold text-gk-wait-fg">
                      {u.status}
                    </span>
                  )}
                  <span className="text-gk-subtle">
                    Joined {day(u.createdAt)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data && activeTab === 'visits' && (
        <VisitList visits={data.recentVisits} />
      )}
    </div>
  );
}

function VisitList({ visits }: { visits: Overview['recentVisits'] }) {
  return (
    <section aria-labelledby="admin-visits">
      <h2
        id="admin-visits"
        className="mb-3 font-display text-lg font-semibold text-gk-ink"
      >
        Latest visits
      </h2>
      {visits.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-gk-line-strong bg-white p-5 text-sm text-gk-muted">
          No visits recorded yet.
        </p>
      ) : (
        <ul className="divide-y divide-gk-hairline overflow-hidden rounded-2xl border border-gk-hairline bg-white">
          {visits.map(v => (
            <li
              key={v.id}
              className="flex flex-wrap items-center justify-between gap-2 p-4"
            >
              <div className="min-w-0">
                <p className="font-semibold text-gk-ink">
                  {v.tutor ?? 'Tutor'} with {v.child ?? 'a child'}
                </p>
                <p className="tabular text-sm text-gk-muted">
                  {day(v.startedAt)} · {clock(v.startedAt)}
                  {v.endedAt ? `–${clock(v.endedAt)}` : ''} ·{' '}
                  {METHOD_LABEL[v.method ?? ''] ?? 'Unknown'}
                </p>
              </div>
              <span className="tabular text-sm font-semibold text-gk-ink">
                {length(v.minutes, !v.endedAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
