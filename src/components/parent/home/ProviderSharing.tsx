'use client';

import { useCallback, useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

interface SharingData {
  children: Array<{ id: string; name: string }>;
  requests: Array<{ id: string; providerName: string; requestedAt: string }>;
  sharing: Array<{
    id: string;
    providerName: string;
    childName: string;
    since: string;
  }>;
}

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

  if (!data || (data.requests.length === 0 && data.sharing.length === 0)) {
    return null;
  }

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
        Sharing with providers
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
            <li key={s.id} className="flex items-center gap-3 py-2 text-[15px]">
              <span className="mr-auto">
                <span className="font-semibold">{s.childName}</span> shared with{' '}
                {s.providerName}
              </span>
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
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-gk-err-fg">
          {error}
        </p>
      )}
    </section>
  );
}
