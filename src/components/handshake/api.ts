'use client';

import { apiFetch } from '@/lib/api-client';

export const HANDSHAKE_ON = process.env.NEXT_PUBLIC_ENABLE_HANDSHAKE === 'true';
export const ROTATE_MS = 30_000;

export interface VisitView {
  id: string;
  sessionId: string;
  familyId: string;
  teacherName: string | null;
  studentId: string;
  studentName: string | null;
  mode: 'in_person' | 'online';
  shownBy: string | null;
  startedAt: string;
  midCheck: {
    status: 'pending' | 'passed' | 'missed' | 'not_due';
    dueAt: string;
    windowEndsAt: string;
    at: string | null;
    dueNow: boolean;
  };
  endedAt: string | null;
  durationMinutes: number | null;
  clientResponse: 'agree' | 'question' | null;
  clientQuestion: string | null;
  clientResponseAt: string | null;
}

export interface IssuedCode {
  code: string;
  token: string;
  mode: 'in_person' | 'online';
  issuedAt: string;
  expiresAt: string;
}

export function newKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export async function call<T>(
  url: string,
  init?: { method?: string; body?: unknown }
): Promise<{
  ok: boolean;
  status: number;
  data: T & { error?: string; code?: string };
}> {
  const res = await apiFetch(url, {
    method: init?.method ?? 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export const time = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '–';

export const MID_LABEL: Record<VisitView['midCheck']['status'], string> = {
  pending: 'Mid-visit check to come',
  passed: 'Mid-visit check passed',
  missed: 'Mid-visit check missed',
  not_due: 'Ended before the mid-visit check',
};
