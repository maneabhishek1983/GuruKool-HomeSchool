import {
  CalendarCheck,
  ChartLine,
  Clock,
  House,
  LayoutDashboard,
  NotebookPen,
  ScanFace,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react';

export type ShellArea = 'parent' | 'teacher' | 'admin';

export interface NavItem {
  label: string;
  /** Path plus optional `?tab=` – the page reads the tab from the address. */
  href: string;
  icon: LucideIcon;
}

/** One list per role. Add an entry only once its page exists. */
export const NAV: Record<ShellArea, NavItem[]> = {
  parent: [
    { label: 'Overview', href: '/parent/dashboard', icon: House },
    {
      label: 'Visits',
      href: '/parent/dashboard?tab=sessions',
      icon: CalendarCheck,
    },
    { label: 'Tutors', href: '/parent/dashboard?tab=tutors', icon: Users },
  ],
  teacher: [
    { label: 'Today', href: '/teacher/dashboard', icon: House },
    {
      label: 'Check in',
      href: '/teacher/dashboard?tab=checkin',
      icon: ScanFace,
    },
    { label: 'Hours', href: '/teacher/dashboard?tab=timesheet', icon: Clock },
    {
      label: 'Notes',
      href: '/teacher/dashboard?tab=data-sheets',
      icon: NotebookPen,
    },
    {
      label: 'Visits',
      href: '/teacher/dashboard?tab=sessions',
      icon: CalendarCheck,
    },
  ],
  admin: [
    { label: 'Overview', href: '/admin/dashboard', icon: LayoutDashboard },
    { label: 'Users', href: '/admin/dashboard?tab=users', icon: Users },
    {
      label: 'Analytics',
      href: '/admin/dashboard?tab=analytics',
      icon: ChartLine,
    },
    {
      label: 'Settings',
      href: '/admin/dashboard?tab=settings',
      icon: Settings,
    },
  ],
};

export const AREA_LABEL: Record<ShellArea, string> = {
  parent: 'Parent',
  teacher: 'Tutor',
  admin: 'Admin',
};

/** The line under the wordmark in the sidebar. */
export const PORTAL_LABEL: Record<ShellArea, string> = {
  parent: 'Parent portal',
  teacher: 'Tutor portal',
  admin: 'Admin',
};

/** How the account card describes the signed-in person. */
export const ACCOUNT_LABEL: Record<ShellArea, string> = {
  parent: 'Parent account',
  teacher: 'Tutor account',
  admin: 'Administrator',
};

/** Whether a nav link points at the page and tab now shown. */
export function isActive(
  href: string,
  pathname: string,
  tab: string | null
): boolean {
  const [path, query] = href.split('?');
  if (path !== pathname) {
    return false;
  }
  const linkTab = new URLSearchParams(query ?? '').get('tab');
  return (linkTab ?? null) === (tab ?? null);
}
