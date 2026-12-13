'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Copy, FileText, UserPlus, X } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { useAuthContext } from '@/lib/authContext';
import { Wordmark } from '@/components/brand/BrandLogo';
import { WhatsAppShare } from '@/components/shared/WhatsAppShare';
import { providerRequestMessage } from '@/lib/whatsapp';
import { formatMinutesShort } from '@/lib/evidence/report';

const STROKE = 1.75;

interface Membership {
  providerId: string;
  providerName: string;
  role: 'owner' | 'staff';
}
interface ChildRow {
  studentId: string;
  name: string;
  sharedSince: string;
  visits: number;
  minutes: number;
  openVisits: number;
  withoutNote: number;
  lastVisit: string | null;
}
interface ProviderHome {
  memberships: Membership[];
  provider: {
    id: string;
    name: string;
    role: 'owner' | 'staff';
    kind?: 'provider' | 'council';
  } | null;
  month?: string;
  children?: ChildRow[];
  requests?: Array<{ id: string; parentEmail: string; requestedAt: string }>;
  members?: Array<{ email: string; role: string; signedIn: boolean }>;
}

const ukDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Europe/London',
  });

const monthName = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
  });

const homeFor = (role?: string) =>
  role === 'teacher'
    ? '/teacher/dashboard'
    : role === 'admin'
      ? '/admin/dashboard'
      : '/parent/dashboard';

export default function ProviderPage() {
  const { user, isLoading } = useAuthContext();
  const [providerId, setProviderId] = useState<string | null>(null);
  const [home, setHome] = useState<ProviderHome | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (id: string | null) => {
    setError(null);
    const res = await apiFetch(
      id
        ? `/api/provider?providerId=${encodeURIComponent(id)}`
        : '/api/provider'
    );
    if (!res.ok) {
      setError(
        res.status === 401
          ? 'Sign in to see your provider account.'
          : 'Your provider account could not be loaded. Try again.'
      );
      return;
    }
    setHome((await res.json()) as ProviderHome);
  }, []);

  const userId = user?.id;
  useEffect(() => {
    if (!isLoading && userId) {
      void load(providerId);
    }
  }, [isLoading, userId, providerId, load]);

  return (
    <div className="min-h-screen bg-gk-canvas text-gk-ink">
      <header className="border-b border-gk-hairline bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-5 py-4">
          <Wordmark />
          <span className="text-sm text-gk-muted">
            {home?.provider?.kind === 'council' ? 'Council' : 'Provider'}
          </span>
          <Link
            href={homeFor(user?.role)}
            className="ml-auto inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-gk-brand"
          >
            <ArrowLeft size={18} strokeWidth={STROKE} aria-hidden="true" />
            My GuruKool
          </Link>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-5xl px-5 py-8">
        {!isLoading && !user && (
          <Notice>
            <Link
              href="/login?next=/provider"
              className="font-semibold text-gk-brand"
            >
              Sign in
            </Link>{' '}
            with the email your provider account was set up with.
          </Notice>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        {user && !home && !error && (
          <div className="h-64 animate-pulse rounded-2xl bg-white" />
        )}
        {home && !home.provider && (
          <Notice>
            This account isn&rsquo;t linked to a provider. To set one up, email{' '}
            <a
              href="mailto:info@softsyncos.com"
              className="font-semibold text-gk-brand"
            >
              info@softsyncos.com
            </a>{' '}
            from the address you sign in with.
          </Notice>
        )}
        {home?.provider && (
          <ProviderView
            home={
              home as Required<ProviderHome> & {
                provider: NonNullable<ProviderHome['provider']>;
              }
            }
            onSwitch={setProviderId}
            onChanged={() => load(home.provider?.id ?? null)}
          />
        )}
      </main>
    </div>
  );
}

function Notice({
  children,
  tone = 'info',
}: {
  children: React.ReactNode;
  tone?: 'info' | 'error';
}) {
  return (
    <p
      role={tone === 'error' ? 'alert' : undefined}
      className={`rounded-2xl p-6 ${
        tone === 'error'
          ? 'bg-gk-err-bg text-gk-err-fg'
          : 'bg-white text-gk-muted shadow-gk-card'
      }`}
    >
      {children}
    </p>
  );
}

function ProviderView({
  home,
  onSwitch,
  onChanged,
}: {
  home: Required<ProviderHome> & {
    provider: NonNullable<ProviderHome['provider']>;
  };
  onSwitch: (id: string) => void;
  onChanged: () => void;
}) {
  const { provider, children, requests, members, memberships, month } = home;
  const totalMinutes = children.reduce((s, c) => s + c.minutes, 0);

  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <div className="mr-auto">
          <h1 className="font-display text-3xl font-semibold">
            {provider.name}
          </h1>
          {provider.kind === 'council' && (
            <p className="mt-1 text-sm text-gk-muted">
              Council access. Families choose what to share and can see each
              time you open a report.
            </p>
          )}
          <p className="mt-1 text-gk-muted">
            {children.length === 0
              ? 'No family has shared a child with you yet.'
              : `${children.length} ${children.length === 1 ? 'child' : 'children'} shared with you · ${formatMinutesShort(totalMinutes)} delivered in ${monthName(month)}`}
          </p>
        </div>
        {memberships.length > 1 && (
          <label className="text-sm font-semibold">
            Provider
            <select
              value={provider.id}
              onChange={e => onSwitch(e.target.value)}
              className="mt-1 block rounded-lg border border-gk-line bg-white px-3 py-2 text-[15px] font-normal"
            >
              {memberships.map(m => (
                <option key={m.providerId} value={m.providerId}>
                  {m.providerName}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <section aria-labelledby="children-heading" className="mt-8">
        <h2
          id="children-heading"
          className="font-display text-xl font-semibold"
        >
          Children, {monthName(month)}
        </h2>
        {children.length === 0 ? (
          <p className="mt-3 rounded-2xl bg-white p-6 text-gk-muted shadow-gk-card">
            Ask a family below. Their children appear here once the parent
            agrees to share.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-2xl bg-white shadow-gk-card">
            <table className="w-full text-left text-[15px]">
              <thead className="border-b border-gk-hairline text-sm text-gk-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Child</th>
                  <th className="px-4 py-3 text-right font-semibold">Visits</th>
                  <th className="px-4 py-3 text-right font-semibold">
                    Delivered
                  </th>
                  <th className="px-4 py-3 font-semibold">Last visit</th>
                  <th className="px-4 py-3 font-semibold">To check</th>
                  <th className="px-4 py-3" aria-label="Report" />
                </tr>
              </thead>
              <tbody>
                {children.map(c => (
                  <tr
                    key={c.studentId}
                    className="border-b border-gk-hairline last:border-0"
                  >
                    <td className="px-4 py-3 font-semibold">{c.name}</td>
                    <td className="tabular px-4 py-3 text-right">{c.visits}</td>
                    <td className="tabular whitespace-nowrap px-4 py-3 text-right">
                      {formatMinutesShort(c.minutes)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-gk-muted">
                      {c.lastVisit ? ukDate(c.lastVisit) : 'None yet'}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {c.openVisits > 0 && (
                        <span className="mr-2 whitespace-nowrap rounded bg-gk-wait-bg px-1.5 py-0.5 text-gk-wait-fg">
                          {c.openVisits} still open
                        </span>
                      )}
                      {c.withoutNote > 0 && (
                        <span className="whitespace-nowrap rounded bg-gk-wait-bg px-1.5 py-0.5 text-gk-wait-fg">
                          {c.withoutNote} without a note
                        </span>
                      )}
                      {c.openVisits === 0 && c.withoutNote === 0 && (
                        <span className="text-gk-subtle">Nothing</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/reports/evidence?provider=${provider.id}&child=${c.studentId}&month=${month}`}
                        className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-gk-line px-3 text-sm font-semibold text-gk-ink hover:bg-gk-sage-tint"
                      >
                        <FileText
                          size={16}
                          strokeWidth={STROKE}
                          aria-hidden="true"
                        />
                        Monthly report
                      </Link>
                      <Link
                        href={`/reports/term?provider=${provider.id}&child=${c.studentId}`}
                        className="ml-2 inline-flex min-h-[40px] items-center whitespace-nowrap rounded-lg border border-gk-line px-3 text-sm font-semibold text-gk-ink hover:bg-gk-sage-tint"
                      >
                        Term summary
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        <AskFamily
          providerId={provider.id}
          providerName={provider.name}
          requests={requests}
          onChanged={onChanged}
        />
        {provider.role === 'owner' && (
          <Staff
            providerId={provider.id}
            members={members}
            onChanged={onChanged}
          />
        )}
      </div>
    </>
  );
}

function AskFamily({
  providerId,
  providerName,
  requests,
  onChanged,
}: {
  providerId: string;
  providerName: string;
  requests: Array<{ id: string; parentEmail: string; requestedAt: string }>;
  onChanged: () => void;
}) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch('/api/provider/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, parentEmail: email }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? 'Could not send the request.');
        return;
      }
      setSentTo(email.trim().toLowerCase());
      setEmail('');
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (id: string) => {
    await apiFetch(
      `/api/provider/requests?providerId=${providerId}&id=${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    onChanged();
  };

  const message = sentTo ? providerRequestMessage(providerName, sentTo) : '';

  return (
    <section
      aria-labelledby="ask-heading"
      className="rounded-2xl bg-white p-5 shadow-gk-card"
    >
      <h2 id="ask-heading" className="font-display text-xl font-semibold">
        Ask a family to share
      </h2>
      <p className="mt-1 text-sm text-gk-muted">
        The parent signs in to GuruKool with this email and chooses which
        children to share. You see nothing until they agree, and they can stop
        sharing at any time.
      </p>
      <form onSubmit={submit} className="mt-4 flex flex-wrap gap-2">
        <label htmlFor="parent-email" className="sr-only">
          Parent&rsquo;s email
        </label>
        <input
          id="parent-email"
          type="email"
          required
          value={email}
          onChange={e => setEmail(e.target.value)}
          placeholder="Parent’s email"
          className="min-h-[44px] flex-1 rounded-lg border border-gk-line bg-white px-3 text-[15px] text-neutral-900"
        />
        <button
          type="submit"
          disabled={busy}
          className="min-h-[44px] rounded-lg bg-gk-brand px-4 text-sm font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-50"
        >
          {busy ? 'Sending…' : 'Ask to share'}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-gk-err-fg">
          {error}
        </p>
      )}
      {sentTo && (
        <div className="mt-4 rounded-xl bg-gk-sage-tint p-4">
          <p className="text-sm font-semibold">
            Request saved. Let {sentTo} know:
          </p>
          <p className="mt-2 whitespace-pre-line text-sm text-gk-muted">
            {message}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <WhatsAppShare text={message} size="sm" />
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(message);
                setCopied(true);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-gk-line bg-white px-2.5 text-xs font-semibold"
            >
              <Copy size={14} strokeWidth={STROKE} aria-hidden="true" />
              {copied ? 'Copied' : 'Copy message'}
            </button>
          </div>
        </div>
      )}
      {requests.length > 0 && (
        <>
          <h3 className="mt-5 text-sm font-semibold text-gk-muted">
            Waiting for the family
          </h3>
          <ul className="mt-2 divide-y divide-gk-hairline">
            {requests.map(r => (
              <li
                key={r.id}
                className="flex items-center gap-3 py-2 text-[15px]"
              >
                <span className="mr-auto break-all">{r.parentEmail}</span>
                <span className="whitespace-nowrap text-xs text-gk-subtle">
                  asked {ukDate(r.requestedAt)}
                </span>
                <button
                  type="button"
                  onClick={() => void withdraw(r.id)}
                  className="inline-flex min-h-[36px] items-center gap-1 text-sm font-semibold text-gk-muted hover:text-gk-err-fg"
                >
                  <X size={14} strokeWidth={STROKE} aria-hidden="true" />
                  Withdraw
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Staff({
  providerId,
  members,
  onChanged,
}: {
  providerId: string;
  members: Array<{ email: string; role: string; signedIn: boolean }>;
  onChanged: () => void;
}) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await apiFetch('/api/provider/members', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId, email }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(body.error ?? 'Could not add that person.');
      return;
    }
    setEmail('');
    onChanged();
  };

  const remove = async (staffEmail: string) => {
    await apiFetch(
      `/api/provider/members?providerId=${providerId}&email=${encodeURIComponent(staffEmail)}`,
      { method: 'DELETE' }
    );
    onChanged();
  };

  return (
    <section
      aria-labelledby="staff-heading"
      className="rounded-2xl bg-white p-5 shadow-gk-card"
    >
      <h2 id="staff-heading" className="font-display text-xl font-semibold">
        Staff
      </h2>
      <p className="mt-1 text-sm text-gk-muted">
        Staff see the same children and reports as you. They sign in to GuruKool
        with the email you add here.
      </p>
      <ul className="mt-3 divide-y divide-gk-hairline">
        {members.map(m => (
          <li
            key={m.email}
            className="flex items-center gap-3 py-2 text-[15px]"
          >
            <span className="mr-auto break-all">{m.email}</span>
            <span className="whitespace-nowrap text-xs text-gk-subtle">
              {m.role === 'owner'
                ? 'Owner'
                : m.signedIn
                  ? 'Staff'
                  : 'Not signed in yet'}
            </span>
            {m.role !== 'owner' && (
              <button
                type="button"
                onClick={() => void remove(m.email)}
                className="inline-flex min-h-[36px] items-center gap-1 text-sm font-semibold text-gk-muted hover:text-gk-err-fg"
              >
                <X size={14} strokeWidth={STROKE} aria-hidden="true" />
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-3 flex flex-wrap gap-2">
        <label htmlFor="staff-email" className="sr-only">
          Staff email
        </label>
        <input
          id="staff-email"
          type="email"
          required
          value={email}
          onChange={e => setEmail(e.target.value)}
          placeholder="Colleague’s email"
          className="min-h-[44px] flex-1 rounded-lg border border-gk-line bg-white px-3 text-[15px] text-neutral-900"
        />
        <button
          type="submit"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-gk-line px-4 text-sm font-semibold hover:bg-gk-sage-tint"
        >
          <UserPlus size={16} strokeWidth={STROKE} aria-hidden="true" />
          Add
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-gk-err-fg">
          {error}
        </p>
      )}
    </section>
  );
}
