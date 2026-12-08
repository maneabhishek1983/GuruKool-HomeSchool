'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { useAuthContext } from '@/lib/authContext';
import { AREA_LABEL, NAV, isActive, type ShellArea } from './nav';

const ICON_STROKE = 1.75;

function BrandMark() {
  return (
    <Link
      href="/"
      className="flex items-center gap-2.5 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gk-brand"
    >
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
        <circle
          cx="14"
          cy="14"
          r="11"
          fill="none"
          stroke="#E2E8F0"
          strokeWidth="4"
        />
        <path
          d="M14 3 A11 11 0 0 1 24.5 17.3"
          fill="none"
          stroke="#1E4D3B"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
      <span className="font-display text-lg font-bold tracking-tight text-gk-ink">
        GuruKool
      </span>
    </Link>
  );
}

function AccountMenu({ area }: { area: ShellArea }) {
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
        className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-2 text-left transition-colors duration-150 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gk-brand"
      >
        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-gk-brand text-sm font-semibold text-white">
          {initial}
        </span>
        <span className="hidden min-w-0 flex-col lg:flex">
          <span className="truncate text-sm font-semibold text-gk-ink">
            {name}
          </span>
          <span className="text-xs text-gk-subtle">{AREA_LABEL[area]}</span>
        </span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-12 z-50 w-56 rounded-xl border border-gk-line bg-white p-1.5 shadow-sm lg:bottom-12 lg:left-0 lg:right-auto lg:top-auto"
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

  return (
    <div className="min-h-screen bg-gk-canvas text-gk-ink">
      {/* Wide screens: left menu */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-gk-line bg-white px-3 py-5 lg:flex">
        <div className="px-2">
          <BrandMark />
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
                className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-[15px] transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gk-brand ${
                  active
                    ? 'bg-gk-brand-tint font-semibold text-gk-brand'
                    : 'text-gk-muted hover:bg-slate-100 hover:text-gk-ink'
                }`}
              >
                <Icon size={20} strokeWidth={ICON_STROKE} aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-gk-line pt-3">
          <AccountMenu area={area} />
        </div>
      </aside>

      {/* Phones: top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-gk-line bg-gk-canvas/95 px-4 backdrop-blur lg:hidden">
        <BrandMark />
        <AccountMenu area={area} />
      </header>

      <main className="pb-24 lg:pb-0 lg:pl-60">{children}</main>

      {/* Phones: bottom menu */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-gk-line bg-white px-1 pb-[max(env(safe-area-inset-bottom),6px)] pt-1 lg:hidden"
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
