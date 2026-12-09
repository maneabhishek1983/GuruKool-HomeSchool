'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  MessageCircleQuestion,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { WhatsAppShare } from '@/components/shared/WhatsAppShare';
import { standInMessage } from '@/lib/whatsapp';
import { CodeDisplay } from './CodeDisplay';
import { Switch } from './Switch';
import {
  call,
  IssuedCode,
  MID_LABEL,
  newKey,
  ROTATE_MS,
  time,
  type VisitView,
} from './api';

const STROKE = 1.75;

function VisitRow({
  visit,
  familyId,
  onAnswered,
}: {
  visit: VisitView;
  familyId?: string | undefined;
  onAnswered: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keyRef = useRef(newKey());

  const answer = async (response: 'agree' | 'question') => {
    setBusy(true);
    setError(null);
    const res = await call('/api/handshake/response', {
      method: 'POST',
      body: {
        visitId: visit.id,
        response,
        ...(response === 'question' ? { question } : {}),
        idempotencyKey: keyRef.current,
        ...(familyId ? { familyId } : {}),
      },
    });
    setBusy(false);
    if (res.ok) {
      onAnswered();
    } else {
      setError(res.data.error ?? 'Could not save. Try again.');
      keyRef.current = newKey();
    }
  };

  return (
    <li className="rounded-2xl border border-gk-hairline bg-white p-4 shadow-gk-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-gk-ink">
          {visit.teacherName ?? 'Tutor'} with{' '}
          {visit.studentName ?? 'your child'}
        </p>
        <span className="text-xs font-medium text-gk-subtle">
          {visit.mode === 'online' ? 'Online' : 'In person'}
          {visit.shownBy ? ` · code shown by ${visit.shownBy}` : ''}
        </span>
      </div>
      <dl className="tabular mt-2 grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-xs text-gk-subtle">Start</dt>
          <dd className="font-medium">{time(visit.startedAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-gk-subtle">End</dt>
          <dd className="font-medium">
            {visit.endedAt ? time(visit.endedAt) : 'In progress'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-gk-subtle">Length</dt>
          <dd className="font-medium">
            {visit.durationMinutes !== null
              ? `${visit.durationMinutes} min`
              : '–'}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-sm text-gk-muted">
        {MID_LABEL[visit.midCheck.status]}
      </p>

      {visit.endedAt && !visit.clientResponse && (
        <div className="mt-3 border-t border-gk-hairline pt-3">
          {asking ? (
            <div className="flex flex-col gap-2">
              <label
                className="text-sm font-medium text-gk-ink"
                htmlFor={`q-${visit.id}`}
              >
                Your question
              </label>
              <textarea
                id={`q-${visit.id}`}
                rows={2}
                maxLength={1000}
                value={question}
                onChange={e => setQuestion(e.target.value)}
                className="rounded-xl border border-gk-line px-3 py-2 text-sm focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => answer('question')}
                  className="min-h-[44px] rounded-xl bg-gk-brand px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Send question
                </button>
                <button
                  type="button"
                  onClick={() => setAsking(false)}
                  className="min-h-[44px] px-3 text-sm font-semibold text-gk-muted"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => answer('agree')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gk-brand px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Check size={17} strokeWidth={2} aria-hidden="true" />
                Agree
              </button>
              <button
                type="button"
                onClick={() => setAsking(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-gk-line bg-white px-4 text-sm font-semibold text-gk-ink"
              >
                <MessageCircleQuestion
                  size={17}
                  strokeWidth={STROKE}
                  aria-hidden="true"
                />
                Ask a question
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="mt-2 text-sm text-gk-err-fg">
              {error}
            </p>
          )}
        </div>
      )}
      {visit.clientResponse && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-gk-ok-bg px-2.5 py-1 text-xs font-semibold text-gk-ok-fg">
          <ShieldCheck size={13} strokeWidth={2} aria-hidden="true" />
          {visit.clientResponse === 'agree'
            ? 'You agreed'
            : 'You asked a question'}{' '}
          at {time(visit.clientResponseAt)}
        </p>
      )}
    </li>
  );
}

function StandinLinks({ familyId }: { familyId?: string | undefined }) {
  const [links, setLinks] = useState<
    { id: string; name: string; expiresAt: string; revokedAt: string | null }[]
  >([]);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ url: string; name: string } | null>(
    null
  );
  const [copied, setCopied] = useState(false);
  const qs = familyId ? `?familyId=${encodeURIComponent(familyId)}` : '';

  const load = useCallback(async () => {
    const res = await call<{ links: typeof links }>(
      `/api/handshake/standin${qs}`
    );
    if (res.ok) {
      setLinks(res.data.links ?? []);
    }
  }, [qs]);
  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    const res = await call<{ url: string; link: { name: string } }>(
      '/api/handshake/standin',
      {
        method: 'POST',
        body: { name, ...(familyId ? { familyId } : {}) },
      }
    );
    if (res.ok) {
      setCreated({ url: res.data.url, name: res.data.link.name });
      setName('');
      load();
    }
  };
  const revoke = async (id: string) => {
    await call(
      `/api/handshake/standin?id=${encodeURIComponent(id)}${familyId ? `&familyId=${encodeURIComponent(familyId)}` : ''}`,
      { method: 'DELETE' }
    );
    load();
  };
  const live = links.filter(
    l => !l.revokedAt && new Date(l.expiresAt).getTime() > Date.now()
  );

  return (
    <section className="rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card">
      <h2 className="font-display text-lg font-semibold text-gk-ink">
        Stand-in
      </h2>
      <p className="mt-1 text-sm text-gk-muted">
        Not at home? Send a named person a private link. It shows your code for
        12 hours, and you can switch it off any time.
      </p>
      <form
        className="mt-3 flex gap-2"
        onSubmit={e => {
          e.preventDefault();
          if (name.trim()) {
            create();
          }
        }}
      >
        <label className="sr-only" htmlFor="standin-name">
          Stand-in’s name
        </label>
        <input
          id="standin-name"
          value={name}
          onChange={e => setName(e.target.value)}
          maxLength={80}
          placeholder="e.g. Grandma"
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-gk-line px-3 text-sm focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20"
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gk-brand px-4 text-sm font-semibold text-white disabled:opacity-50"
        >
          <Link2 size={16} strokeWidth={2} aria-hidden="true" />
          Make link
        </button>
      </form>
      {created && (
        <div className="mt-3 rounded-xl bg-gk-sage-tint p-3 text-sm">
          <p className="font-medium text-gk-ink">
            Link for {created.name} – send it privately. It is shown only now.
          </p>
          <div className="mt-2 flex gap-2">
            <input
              readOnly
              value={created.url}
              className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-gk-line bg-white px-2 text-xs"
              aria-label="Stand-in link"
            />
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard
                  .writeText(created.url)
                  .catch(() => undefined);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-gk-line bg-white px-3 text-xs font-semibold"
            >
              <Copy size={14} strokeWidth={2} aria-hidden="true" />
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <WhatsAppShare
            text={standInMessage(created.url, created.name)}
            label={`Send to ${created.name} on WhatsApp`}
            size="sm"
            className="mt-2"
          />
        </div>
      )}
      {live.length > 0 && (
        <ul className="mt-3 divide-y divide-gk-hairline">
          {live.map(l => (
            <li
              key={l.id}
              className="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <span>
                <span className="font-medium text-gk-ink">{l.name}</span>
                <span className="tabular ml-2 text-gk-subtle">
                  until {time(l.expiresAt)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => revoke(l.id)}
                className="min-h-[40px] px-2 font-semibold text-gk-err-fg"
              >
                Switch off
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The family's "Start a visit" screen: a fresh code every 30 seconds, an
 * online switch, today's handshake visits with Agree / Ask a question, and
 * stand-in links.
 */
export function ClientHandshake({
  isAdmin,
  onOpenVisitsChange,
}: {
  isAdmin: boolean;
  onOpenVisitsChange?: (open: VisitView[]) => void;
}) {
  const [eligible, setEligible] = useState<boolean | null>(null);
  const [families, setFamilies] = useState<{ id: string; name: string }[]>([]);
  const [familyId, setFamilyId] = useState<string | undefined>(undefined);
  const [online, setOnline] = useState(false);
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const [visits, setVisits] = useState<VisitView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const lastSeen = useRef<string>('');

  useEffect(() => {
    call<{ eligible: boolean; families?: { id: string; name: string }[] }>(
      '/api/handshake/code'
    ).then(res => {
      setEligible(res.ok && res.data.eligible);
      const fams = res.data.families ?? [];
      setFamilies(fams);
      if (isAdmin && fams[0]) {
        setFamilyId(fams[0].id);
      }
    });
  }, [isAdmin]);

  const ready = eligible && (!isAdmin || familyId);

  const fetchCode = useCallback(async () => {
    const res = await call<IssuedCode>('/api/handshake/code', {
      method: 'POST',
      body: {
        mode: online ? 'online' : 'in_person',
        ...(familyId ? { familyId } : {}),
      },
    });
    if (res.ok) {
      setIssued(res.data);
      setError(null);
    } else {
      setError(res.data.error ?? 'Could not get a code.');
    }
  }, [online, familyId]);

  const loadVisits = useCallback(async () => {
    const res = await call<{ visits: VisitView[] }>(
      `/api/handshake/visits${familyId ? `?familyId=${encodeURIComponent(familyId)}` : ''}`
    );
    if (!res.ok) {
      return;
    }
    const list = res.data.visits ?? [];
    setVisits(list);
    onOpenVisitsChange?.(list.filter(v => !v.endedAt));
    // A scan changed something: show a fresh code straight away.
    const sig = list
      .map(v => `${v.id}:${v.midCheck.status}:${v.endedAt ?? ''}`)
      .join('|');
    if (lastSeen.current && sig !== lastSeen.current) {
      fetchCode();
    }
    lastSeen.current = sig;
  }, [familyId, fetchCode, onOpenVisitsChange]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    fetchCode();
    const t = setInterval(fetchCode, ROTATE_MS);
    return () => clearInterval(t);
  }, [ready, fetchCode]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    loadVisits();
    const t = setInterval(loadVisits, 3000);
    return () => clearInterval(t);
  }, [ready, loadVisits]);

  if (eligible === null) {
    return <div className="h-64 animate-pulse rounded-2xl bg-white" />;
  }
  if (!eligible) {
    return (
      <p className="rounded-2xl border border-gk-hairline bg-white p-6 text-gk-muted">
        Handshake check-in is not switched on for your family. Use the QR codes
        or face check as usual.
      </p>
    );
  }

  const openVisits = visits.filter(v => !v.endedAt);
  const today = new Date().toDateString();
  const todays = visits.filter(
    v => v.endedAt && new Date(v.startedAt).toDateString() === today
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="rounded-2xl border border-gk-hairline bg-white p-6 shadow-gk-card">
        {isAdmin && families.length > 0 && (
          <label className="mb-4 block text-sm">
            <span className="text-gk-muted">Acting for family</span>
            <select
              value={familyId}
              onChange={e => setFamilyId(e.target.value)}
              className="mt-1 block min-h-[44px] w-full rounded-xl border border-gk-line bg-white px-3"
            >
              {families.map(f => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-gk-ink">
            Show this to the tutor
          </h2>
          <div className="inline-flex items-center gap-2 text-sm font-medium text-gk-ink">
            <Wifi size={16} strokeWidth={STROKE} aria-hidden="true" />
            <span>Online lesson</span>
            <Switch
              checked={online}
              onChange={setOnline}
              label="Online lesson"
            />
          </div>
        </div>
        <p className="mt-1 text-sm text-gk-muted">
          {online
            ? 'Read the six digits to the tutor; they type them in.'
            : 'The tutor scans the code, or types the six digits.'}
        </p>
        <p className="mt-1 text-sm text-gk-muted">
          One code for every tutor: it starts a visit for a tutor arriving and
          ends it for a tutor leaving.
        </p>
        <div className="mt-6">
          {issued ? (
            <CodeDisplay
              code={issued.code}
              token={issued.token}
              issuedAt={issued.issuedAt}
              rotateMs={ROTATE_MS}
              online={online}
            />
          ) : (
            <div className="mx-auto h-72 w-64 animate-pulse rounded-2xl bg-slate-100" />
          )}
        </div>
        {error && (
          <p role="alert" className="mt-3 text-center text-sm text-gk-err-fg">
            {error}
          </p>
        )}
      </section>

      <div className="flex flex-col gap-6">
        {openVisits.length > 0 && (
          <section aria-labelledby="hs-now">
            <h2
              id="hs-now"
              className="mb-3 font-display text-lg font-semibold text-gk-ink"
            >
              Happening now
            </h2>
            <ul className="flex flex-col gap-2">
              {openVisits.map(v => (
                <li
                  key={v.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-gk-hairline bg-white p-4"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-gk-ink">
                      {v.teacherName ?? 'Tutor'} with{' '}
                      {v.studentName ?? 'your child'}
                    </p>
                    <p className="tabular text-sm text-gk-muted">
                      {v.mode === 'online' ? 'Online · ' : ''}since{' '}
                      {time(v.startedAt)}
                    </p>
                  </div>
                  {v.midCheck.dueNow ? (
                    <span className="shrink-0 rounded-full bg-gk-wait-bg px-3 py-1 text-xs font-semibold text-gk-wait-fg">
                      Mid-visit check due
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full bg-gk-ok-bg px-3 py-1 text-xs font-semibold text-gk-ok-fg">
                      In progress
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-gk-muted">
              To finish, the tutor scans the code again. Another tutor arriving
              uses the same code to start.
            </p>
          </section>
        )}
        <section>
          <h2 className="mb-3 font-display text-lg font-semibold text-gk-ink">
            Finished today
          </h2>
          {todays.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-gk-line-strong bg-white p-5 text-sm text-gk-muted">
              No finished visits yet today.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {todays.map(v => (
                <VisitRow
                  key={v.id}
                  visit={v}
                  familyId={familyId}
                  onAnswered={loadVisits}
                />
              ))}
            </ul>
          )}
        </section>
        <StandinLinks familyId={familyId} />
      </div>
    </div>
  );
}
