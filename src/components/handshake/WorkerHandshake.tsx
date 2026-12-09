'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CircleAlert, Keyboard, QrCode, ShieldCheck } from 'lucide-react';
import { QRScanner } from '@/components/shared/QRScanner';
import { call, MID_LABEL, newKey, time, type VisitView } from './api';

const STROKE = 1.75;

interface Family {
  familyId: string;
  students: { id: string; name: string }[];
}

function getLocation(): Promise<
  { latitude: number; longitude: number; accuracy?: number } | undefined
> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(undefined);
  }
  return new Promise(resolve => {
    navigator.geolocation.getCurrentPosition(
      p =>
        resolve({
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          accuracy: p.coords.accuracy,
        }),
      () => resolve(undefined),
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 30_000 }
    );
  });
}

/**
 * The tutor's Handshake screen. Scan the family's code (or type the six
 * digits) to start; the server decides whether the next scan is the
 * mid-visit check or the end.
 */
export function WorkerHandshake({ onChange }: { onChange?: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const [visit, setVisit] = useState<VisitView | null>(null);
  const [families, setFamilies] = useState<Family[]>([]);
  const [studentId, setStudentId] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<'idle' | 'scan' | 'type'>('idle');
  const [intentEnd, setIntentEnd] = useState(false);
  const [digits, setDigits] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [choose, setChoose] = useState<{ id: string; name: string }[] | null>(
    null
  );
  const pending = useRef<{ code?: string; token?: string } | null>(null);

  const load = useCallback(async () => {
    const res = await call<{ visit: VisitView | null; families: Family[] }>(
      '/api/handshake/active'
    );
    if (res.ok) {
      setVisit(res.data.visit);
      setFamilies(res.data.families ?? []);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);

  const submit = async (
    value: { code?: string; token?: string },
    chosen?: string
  ) => {
    setBusy(true);
    setMessage(null);
    const location = await getLocation();
    const res = await call<{
      step: string;
      visit: VisitView;
      message: string;
      students?: { id: string; name: string }[];
    }>('/api/handshake/scan', {
      method: 'POST',
      body: {
        ...value,
        idempotencyKey: newKey(),
        ...((chosen ?? studentId) ? { studentId: chosen ?? studentId } : {}),
        ...(intentEnd ? { intent: 'end' } : {}),
        ...(location ? { location } : {}),
      },
    });
    setBusy(false);
    setMode('idle');
    setDigits('');
    setIntentEnd(false);
    if (res.ok) {
      setChoose(null);
      setMessage({ tone: 'ok', text: res.data.message });
      setVisit(res.data.step === 'ended' ? null : res.data.visit);
      onChange?.();
      load();
      return;
    }
    if (res.data.code === 'CHOOSE_STUDENT' && res.data.students) {
      pending.current = value;
      setChoose(res.data.students);
      return;
    }
    setMessage({
      tone: 'err',
      text: res.data.error ?? 'That did not work. Try again.',
    });
  };

  if (!loaded) {
    return <div className="h-48 animate-pulse rounded-2xl bg-white" />;
  }
  if (!visit && families.length === 0) {
    return (
      <p className="rounded-2xl border border-gk-hairline bg-white p-6 text-gk-muted">
        Handshake is not available for the families you teach. Use the QR code,
        face check or fingerprint.
      </p>
    );
  }

  const allStudents = families.flatMap(f => f.students);
  const midDue = visit?.midCheck.dueNow ?? false;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      {visit ? (
        <section className="rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card">
          <p className="text-sm font-medium text-gk-subtle">
            Visit in progress ·{' '}
            {visit.mode === 'online' ? 'Online' : 'In person'}
          </p>
          <p className="mt-1 font-display text-xl font-semibold text-gk-ink">
            {visit.studentName}
          </p>
          <p className="tabular mt-1 text-sm text-gk-muted">
            Started {time(visit.startedAt)} · {MID_LABEL[visit.midCheck.status]}
          </p>
          {midDue && (
            <div
              role="status"
              className="mt-4 rounded-xl bg-gk-ochre-tint p-3 text-sm text-gk-wait-fg"
            >
              <p className="font-semibold">Mid-visit check</p>
              <p>
                Scan a fresh code from the parent’s phone by{' '}
                {time(visit.midCheck.windowEndsAt)}. Missing it does not stop
                the visit.
              </p>
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card">
          <p className="font-display text-lg font-semibold text-gk-ink">
            Waiting for client
          </p>
          <p className="mt-1 text-sm text-gk-muted">
            Ask the parent, or their stand-in, to open “Start a visit” and show
            you the code.
          </p>
          {allStudents.length > 1 && (
            <label className="mt-4 block text-sm">
              <span className="text-gk-muted">
                Which child are you teaching?
              </span>
              <select
                value={studentId ?? ''}
                onChange={e => setStudentId(e.target.value || undefined)}
                className="mt-1 block min-h-[44px] w-full rounded-xl border border-gk-line bg-white px-3"
              >
                <option value="">Choose…</option>
                {allStudents.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </section>
      )}

      {choose && (
        <section className="rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card">
          <p className="font-semibold text-gk-ink">Which child?</p>
          <div className="mt-3 grid gap-2">
            {choose.map(s => (
              <button
                key={s.id}
                type="button"
                disabled={busy}
                onClick={() => pending.current && submit(pending.current, s.id)}
                className="min-h-[48px] rounded-xl border border-gk-line bg-white px-4 text-left font-semibold text-gk-ink hover:bg-slate-50"
              >
                {s.name}
              </button>
            ))}
          </div>
        </section>
      )}

      {mode === 'scan' && (
        <section className="overflow-hidden rounded-2xl border border-gk-hairline bg-white p-3">
          <QRScanner
            onScan={data => {
              if (data.startsWith('GKH:')) {
                submit({ token: data });
              } else {
                setMessage({
                  tone: 'err',
                  text: 'That is not a handshake code. Ask the parent to open “Start a visit”.',
                });
                setMode('idle');
              }
            }}
            onError={err => setMessage({ tone: 'err', text: err })}
            width={Math.min(
              typeof window !== 'undefined' ? window.innerWidth - 48 : 400,
              400
            )}
            qrbox={Math.min(
              typeof window !== 'undefined' ? window.innerWidth - 96 : 250,
              250
            )}
            fps={10}
          />
        </section>
      )}

      {mode === 'type' && (
        <form
          className="rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card"
          onSubmit={e => {
            e.preventDefault();
            if (/^\d{6}$/.test(digits)) {
              submit({ code: digits });
            }
          }}
        >
          <label
            htmlFor="hs-digits"
            className="text-sm font-medium text-gk-ink"
          >
            Six-digit code
          </label>
          <input
            id="hs-digits"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={digits}
            onChange={e => setDigits(e.target.value.replace(/\D/g, ''))}
            className="tabular mt-2 block min-h-[56px] w-full rounded-xl border border-gk-line px-4 text-center font-display text-3xl tracking-[0.3em] focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20"
          />
          <button
            type="submit"
            disabled={busy || digits.length !== 6}
            className="mt-3 min-h-[48px] w-full rounded-xl bg-gk-brand font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Checking…' : 'Confirm'}
          </button>
        </form>
      )}

      {mode === 'idle' && !choose && (
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={busy || (!visit && allStudents.length > 1 && !studentId)}
            onClick={() => setMode('scan')}
            className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-gk-brand font-semibold text-white disabled:opacity-50"
          >
            <QrCode size={20} strokeWidth={STROKE} aria-hidden="true" />
            {visit
              ? midDue
                ? 'Scan for the check'
                : 'Scan to end visit'
              : 'Scan to start'}
          </button>
          <button
            type="button"
            disabled={busy || (!visit && allStudents.length > 1 && !studentId)}
            onClick={() => setMode('type')}
            className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-gk-line bg-white font-semibold text-gk-ink disabled:opacity-50"
          >
            <Keyboard size={20} strokeWidth={STROKE} aria-hidden="true" />
            Type the code
          </button>
          {midDue && (
            <button
              type="button"
              onClick={() => {
                setIntentEnd(true);
                setMode('scan');
              }}
              className="min-h-[48px] rounded-xl border border-gk-line bg-white text-sm font-semibold text-gk-ink sm:col-span-2"
            >
              End visit now instead
            </button>
          )}
        </div>
      )}
      {mode !== 'idle' && (
        <button
          type="button"
          onClick={() => {
            setMode('idle');
            setIntentEnd(false);
          }}
          className="min-h-[44px] text-sm font-semibold text-gk-muted"
        >
          Cancel
        </button>
      )}

      {message && (
        <p
          role={message.tone === 'err' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl p-3 text-sm ${message.tone === 'ok' ? 'bg-gk-ok-bg text-gk-ok-fg' : 'bg-gk-err-bg text-gk-err-fg'}`}
        >
          {message.tone === 'ok' ? (
            <ShieldCheck size={18} strokeWidth={STROKE} aria-hidden="true" />
          ) : (
            <CircleAlert size={18} strokeWidth={STROKE} aria-hidden="true" />
          )}
          {message.text}
        </p>
      )}
    </div>
  );
}
