'use client';

import React from 'react';
import { BarChart3, Users } from 'lucide-react';

interface SystemMetric {
  label: string;
  value: string | number;
  /** Kept for compatibility; not shown (no source for trends yet). */
  icon?: string;
  trend?: 'up' | 'down' | 'neutral';
  trendValue?: string;
}

interface AdminDashboardHeroProps {
  adminName?: string;
  metrics?: SystemMetric[];
  onViewReports?: () => void;
  onManageUsers?: () => void;
  className?: string;
}

/**
 * The admin's overview: real counts only. (It used to show invented uptime,
 * response times and growth figures.)
 */
export default function AdminDashboardHero({
  adminName,
  metrics = [],
  onViewReports,
  onManageUsers,
  className = '',
}: AdminDashboardHeroProps) {
  return (
    <section className={`flex flex-col gap-5 ${className}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-gk-muted">
          {adminName ? `Signed in as ${adminName}.` : 'Platform overview.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {onViewReports && (
            <button
              type="button"
              onClick={onViewReports}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gk-line bg-white px-4 text-sm font-semibold text-gk-ink transition-colors duration-150 hover:bg-slate-50"
            >
              <BarChart3 size={18} strokeWidth={1.75} aria-hidden="true" />
              Analytics
            </button>
          )}
          {onManageUsers && (
            <button
              type="button"
              onClick={onManageUsers}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gk-brand px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover"
            >
              <Users size={18} strokeWidth={1.75} aria-hidden="true" />
              Manage users
            </button>
          )}
        </div>
      </div>
      {metrics.length > 0 && (
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-gk-line bg-gk-line sm:grid-cols-4">
          {metrics.map(metric => (
            <div key={metric.label} className="bg-white p-5">
              <dt className="text-sm text-gk-muted">{metric.label}</dt>
              <dd className="tabular mt-1 font-display text-3xl font-bold text-gk-ink">
                {metric.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
