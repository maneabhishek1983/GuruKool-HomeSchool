'use client';

import { useCallback, useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import {
  COUNCIL_DEFAULT,
  SCOPES,
  SCOPE_LABEL,
  type Scope,
} from '@/lib/provider/scopes';

interface SharingData {
  children: Array<{ id: string; name: string }>;
  requests: Array<{ id: string; providerName: string; requestedAt: string }>;
  sharing: Array<{
    id: string;
    providerName: string;
    childName: string;
    since: string;
    /** What this share includes beyond dates and hours (migration 031). */
    scopes?: Scope[];
    isCouncil?: boolean;
  }>;
  /** Councils the parent can choose to share with (migration 030). */
  councils?: Array<{ id: string; name: string }>;
  /** Who opened this family's records, newest first. */
  views?: Array<{
    providerName: string;
    childName: string;
    viewer: string | null;
    action: string;
    month: string | null;
    at: string;
  }>;
}

const viewedAt = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/London',
  });

const monthName = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
  });

const STROKE = 1.75;

/**
 * A provider's request to see this family's visit records, with a choice
 * per child, and the list of what the family already shares. Hidden when
 * there is neither.
 */
export function ProviderSharing({ className = '' }: { className?: string }) {
  const [data, setData] = useState<SharingData | null>(null);
  const [picked, setPicked] = useState<Record<string, Record<string, boolean>>>(
    {}
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [councilId, setCouncilId] = useState('');
  const [councilKids, setCouncilKids] = useState<Record<string, boolean>>({});
  const [councilScopes, setCouncilScopes] = useState<Scope[]>(COUNCIL_DEFAULT);
  const [editing, setEditing] = useState<string | null>(null);
  const [draftScopes, setDraftScopes] = useState<Scope[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch('/api/parent/providers');
      if (res.ok) {
        setData((await res.json()) as SharingData);
      }
    } catch {
      // Optional panel; stay hidden.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const councils = data?.councils ?? [];
  const views = data?.views ?? [];
  if (
    !data ||
    (data.requests.length === 0 &&
      data.sharing.length === 0 &&
      councils.length === 0)
  ) {
    return null;
  }
  const chosenKids = data.children
    .filter(c => councilKids[c.id])
    .map(c => c.id);

  const send = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    setError(null);
    try {
      const res = await apiFetch('/api/parent/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? 'Could not save your choice. Try again.');
        return;
      }
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-labelledby="provider-sharing-heading"
      className={`rounded-2xl border border-gk-hairline bg-white p-5 shadow-gk-card ${className}`}
    >
      <h2
        id="provider-sharing-heading"
        className="flex items-center gap-2 font-display text-lg font-semibold text-gk-ink"
      >
        <Building2 className="h-5 w-5 text-gk-brand" strokeWidth={STROKE} />
        Sharing your records
      </h2>

      {data.requests.map(r => {
        const choice = picked[r.id] ?? {};
        const chosen = data.children.filter(c => choice[c.id]).map(c => c.id);
        return (
          <div key={r.id} className="mt-4 rounded-xl bg-gk-sage-tint p-4">
            <p className="font-semibold text-gk-ink">
              {r.providerName} asks to see your children&rsquo;s visit records.
            </p>
            <p className="mt-1 text-sm text-gk-muted">
              They would see each visit&rsquo;s date and times, the tutor, how
              the tutor checked in, whether you confirmed it, and the
              tutor&rsquo;s and lesson notes. Not your address or contact
              details. You can stop sharing at any time.
            </p>
            {data.children.length === 0 ? (
              <p className="mt-3 text-sm text-gk-muted">
                Add a child first, then choose who to share.
              </p>
            ) : (
              <fieldset className="mt-3">
                <legend className="text-sm font-semibold text-gk-ink">
                  Share these children
                </legend>
                {data.children.map(c => (
                  <label
                    key={c.id}
                    className="mt-2 flex min-h-[40px] items-center gap-3 text-[15px]"
                  >
                    <input
                      type="checkbox"
                      checked={!!choice[c.id]}
                      onChange={e =>
                        setPicked(p => ({
                          ...p,
                          [r.id]: { ...choice, [c.id]: e.target.checked },
                        }))
                      }
                      className="h-5 w-5 rounded border-gk-line text-gk-brand"
                    />
                    {c.name}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={chosen.length === 0 || busy === r.id}
                onClick={() =>
                  void send(r.id, {
                    action: 'accept',
                    requestId: r.id,
                    studentIds: chosen,
                  })
                }
                className="min-h-[44px] rounded-lg bg-gk-brand px-4 text-sm font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-50"
              >
                Share{chosen.length ? ` ${chosen.length}` : ''}
              </button>
              <button
                type="button"
                disabled={busy === r.id}
                onClick={() =>
                  void send(r.id, { action: 'decline', requestId: r.id })
                }
                className="min-h-[44px] rounded-lg border border-gk-line bg-white px-4 text-sm font-semibold text-gk-ink"
              >
                Decline
              </button>
            </div>
          </div>
        );
      })}

      {data.sharing.length > 0 && (
        <ul className="mt-4 divide-y divide-gk-hairline">
          {data.sharing.map(s => (
            <li key={s.id} className="py-2 text-[15px]">
              <div className="flex flex-wrap items-center gap-3">
                <span className="mr-auto">
                  <span className="font-semibold">{s.childName}</span> shared
                  with {s.providerName}
                  <span className="block text-xs text-gk-subtle">
                    Visit dates and hours
                    {(s.scopes ?? []).length > 0 &&
                      `, ${(s.scopes ?? [])
                        .map(x => SCOPE_LABEL[x].title.toLowerCase())
                        .join(', ')}`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(editing === s.id ? null : s.id);
                    setDraftScopes(s.scopes ?? []);
                  }}
                  className="min-h-[36px] text-sm font-semibold text-gk-brand hover:underline"
                >
                  {editing === s.id ? 'Close' : 'Change what’s shared'}
                </button>
                <button
                  type="button"
                  disabled={busy === s.id}
                  onClick={() =>
                    void send(s.id, { action: 'revoke', linkId: s.id })
                  }
                  className="min-h-[36px] text-sm font-semibold text-gk-muted hover:text-gk-err-fg"
                >
                  Stop sharing
                </button>
              </div>
              {editing === s.id && (
                <div className="mt-2 rounded-xl bg-gk-canvas p-3">
                  <ScopeChoices value={draftScopes} onChange={setDraftScopes} />
                  <button
                    type="button"
                    disabled={busy === s.id}
                    onClick={async () => {
                      await send(s.id, {
                        action: 'scopes',
                        linkId: s.id,
                        scopes: draftScopes,
                      });
                      setEditing(null);
                    }}
                    className="mt-2 min-h-[44px] rounded-lg bg-gk-brand px-4 text-sm font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {councils.length > 0 && data.children.length > 0 && (
        <details className="mt-4 rounded-xl border border-gk-hairline p-4">
          <summary className="cursor-pointer text-[15px] font-semibold text-gk-ink">
            Share with your council
          </summary>
          <p className="mt-2 text-sm text-gk-muted">
            Your council always sees each visit&rsquo;s date, times and length.
            You choose what else they see below, and can change it later. Only
            council staff with an official council email can see it,
            you&rsquo;ll see each time they open it, and you can stop sharing at
            any time.
          </p>
          <label className="mt-3 block text-sm font-semibold text-gk-ink">
            Council
            <select
              value={councilId}
              onChange={e => setCouncilId(e.target.value)}
              className="mt-1 block min-h-[44px] w-full max-w-sm rounded-lg border border-gk-line bg-white px-3 text-[15px] font-normal"
            >
              <option value="">Choose your council</option>
              {councils.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="mt-3">
            <legend className="text-sm font-semibold text-gk-ink">
              Children to share
            </legend>
            {data.children.map(c => (
              <label
                key={c.id}
                className="mt-2 flex min-h-[40px] items-center gap-3 text-[15px]"
              >
                <input
                  type="checkbox"
                  checked={!!councilKids[c.id]}
                  onChange={e =>
                    setCouncilKids(k => ({ ...k, [c.id]: e.target.checked }))
                  }
                  className="h-5 w-5 rounded border-gk-line text-gk-brand"
                />
                {c.name}
              </label>
            ))}
          </fieldset>
          <div className="mt-3">
            <ScopeChoices value={councilScopes} onChange={setCouncilScopes} />
          </div>
          <button
            type="button"
            disabled={
              !councilId || chosenKids.length === 0 || busy === 'council'
            }
            onClick={async () => {
              await send('council', {
                action: 'share',
                providerId: councilId,
                studentIds: chosenKids,
                scopes: councilScopes,
              });
              setCouncilKids({});
            }}
            className="mt-3 min-h-[44px] rounded-lg bg-gk-brand px-4 text-sm font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-50"
          >
            Share with the council
          </button>
        </details>
      )}

      {views.length > 0 && (
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-gk-muted">
            Who has opened your records
          </h3>
          <ul className="mt-2 divide-y divide-gk-hairline text-sm">
            {views.map((v, i) => (
              <li key={i} className="py-2">
                <span className="font-semibold text-gk-ink">
                  {v.providerName}
                </span>{' '}
                {v.action === 'csv' ? 'downloaded' : 'opened'} {v.childName}
                &rsquo;s {v.month ? `${monthName(v.month)} report` : 'term summary'}
                <span className="block text-xs text-gk-subtle">
                  {viewedAt(v.at)}
                  {v.viewer ? `, ${v.viewer}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-gk-err-fg">
          {error}
        </p>
      )}
    </section>
  );
}

/** Tick boxes for what a share includes beyond dates and hours. */
function ScopeChoices({
  value,
  onChange,
}: {
  value: Scope[];
  onChange: (next: Scope[]) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-gk-ink">Also share</legend>
      {SCOPES.map(scope => (
        <label key={scope} className="mt-2 flex items-start gap-3 text-[15px]">
          <input
            type="checkbox"
            checked={value.includes(scope)}
            onChange={e =>
              onChange(
                e.target.checked
                  ? [...value, scope]
                  : value.filter(x => x !== scope)
              )
            }
            className="mt-0.5 h-5 w-5 flex-none rounded border-gk-line text-gk-brand"
          />
          <span>
            {SCOPE_LABEL[scope].title}
            <span className="block text-xs text-gk-muted">
              {SCOPE_LABEL[scope].detail}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
