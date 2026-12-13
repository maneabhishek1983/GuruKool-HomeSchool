'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Wordmark } from '@/components/brand/BrandLogo';
import { usePathname, useSearchParams } from 'next/navigation';
import { ChevronsUpDown, LogOut } from 'lucide-react';
import { useAuthContext } from '@/lib/authContext';
import {
  ACCOUNT_LABEL,
  NAV,
  PORTAL_LABEL,
  isActive,
  type ShellArea,
} from './nav';
import { ProviderLink } from './ProviderLink';
import { LiveLessonBar } from './LiveLessonBar';
import { TimesheetService } from '@/services/timesheet.service';
import {
  formatHm,
  startOfTerm,
  termLabel,
  visitMinutes,
} from '@/components/parent/home/format';

const ICON_STROKE = 1.75;

function BrandMark({ label }: { label?: string }) {
  return (
    <Link
      href="/"
      className="inline-flex flex-col rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gk-brand"
    >
      <Wordmark className="text-[22px]" />
      {label && (
        <span className="mt-0.5 text-xs font-medium text-gk-subtle">
          {label}
        </span>
      )}
    </Link>
  );
}

function AccountMenu({
  area,
  variant = 'compact',
}: {
  area: ShellArea;
  /** 'card' is the sidebar profile card; 'compact' the phone top-bar avatar. */
  variant?: 'card' | 'compact';
}) {
  const { user, logout } = useAuthContext();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const name = user?.name || user?.email || 'Account';
  const initial = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`flex min-h-[44px] w-full items-center gap-3 text-left transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gk-brand ${
          variant === 'card'
            ? 'rounded-xl border border-gk-hairline bg-white p-2.5 shadow-gk-card hover:border-gk-line-strong'
            : 'rounded-full p-0.5 hover:bg-slate-100'
        }`}
      >
        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-gk-brand font-display text-sm font-semibold text-white">
          {initial}
        </span>
        {variant === 'card' && (
          <>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-semibold text-gk-ink">
                {name}
              </span>
              <span className="text-xs text-gk-subtle">
                {ACCOUNT_LABEL[area]}
              </span>
            </span>
            <ChevronsUpDown
              size={16}
              strokeWidth={ICON_STROKE}
              className="flex-none text-gk-subtle"
              aria-hidden="true"
            />
          </>
        )}
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute z-50 w-60 rounded-xl border border-gk-hairline bg-white p-1.5 shadow-gk-pop ${
            variant === 'card' ? 'bottom-full left-0 mb-2' : 'right-0 top-12'
          }`}
        >
          <p className="px-3 py-2 text-sm text-gk-muted">
            Signed in as{' '}
            <span className="font-semibold text-gk-ink">{name}</span>
          </p>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void logout();
            }}
            className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-gk-ink transition-colors duration-150 hover:bg-slate-100"
          >
            <LogOut size={18} strokeWidth={ICON_STROKE} aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** This term so far, for the parent sidebar: hours and visits. */
function TermSummary({ userId }: { userId: string }) {
  const [stats, setStats] = useState<{
    minutes: number;
    visits: number;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    TimesheetService.getParentTimesheet(userId, startOfTerm())
      .then(entries => {
        if (cancelled) return;
        setStats({
          minutes: entries.reduce((m, e) => m + visitMinutes(e), 0),
          visits: entries.length,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!stats) return null;
  return (
    <div className="mb-3 rounded-xl border border-gk-hairline bg-gk-canvas/70 p-3.5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-gk-subtle">
        {termLabel()}
      </p>
      <p className="tabular mt-1 font-display text-lg font-semibold text-gk-ink">
        {formatHm(stats.minutes)}
      </p>
      <p className="tabular text-xs text-gk-muted">
        {stats.visits} {stats.visits === 1 ? 'visit' : 'visits'} so far
      </p>
    </div>
  );
}

/**
 * The app frame for signed-in people: a left menu on wide screens, a top
 * bar and bottom menu on phones. Pages render inside it on the warm canvas.
 */
export function AppShell({
  area,
  children,
}: {
  area: ShellArea;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const tab = useSearchParams().get('tab');
  const items = NAV[area];
  const { user } = useAuthContext();

  return (
    <div className="gk-canvas-wash min-h-screen text-gk-ink">
      {/* Wide screens: left menu */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-gk-hairline bg-white/80 px-3 py-6 backdrop-blur lg:flex">
        <div className="px-3 pt-1">
          <BrandMark label={PORTAL_LABEL[area]} />
        </div>
        <nav aria-label="Main" className="mt-8 flex flex-col gap-1">
          {items.map(item => {
            const active = isActive(item.href, pathname, tab);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gk-brand ${
                  active
                    ? 'bg-gk-brand/[0.08] font-semibold text-gk-brand'
                    : 'text-gk-muted hover:bg-slate-100/80 hover:text-gk-ink'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute -left-3 top-2 bottom-2 w-[3px] rounded-r-full bg-gk-brand"
                  />
                )}
                <Icon size={20} strokeWidth={ICON_STROKE} aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto pt-3">
          <ProviderLink userId={user?.id} />
          {area === 'parent' && user?.id && <TermSummary userId={user.id} />}
          <AccountMenu area={area} variant="card" />
        </div>
      </aside>

      {/* Phones: top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-gk-hairline bg-gk-canvas/90 px-4 backdrop-blur lg:hidden">
        <BrandMark />
        <AccountMenu area={area} />
      </header>

      <main className="pb-24 lg:pb-0 lg:pl-60">
        <ProviderLink userId={user?.id} variant="bar" />
        <LiveLessonBar area={area} userId={user?.id} />
        {children}
      </main>

      {/* Phones: bottom menu */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-gk-hairline bg-white/95 backdrop-blur px-1 pb-[max(env(safe-area-inset-bottom),6px)] pt-1 lg:hidden"
      >
        {items.map(item => {
          const active = isActive(item.href, pathname, tab);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-xs transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gk-brand ${
                active ? 'font-semibold text-gk-brand' : 'text-gk-subtle'
              }`}
            >
              <Icon
                size={22}
                strokeWidth={active ? 2.1 : ICON_STROKE}
                aria-hidden="true"
              />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
