'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '@/lib/api-client';

interface ProviderRow {
  id: string;
  name: string;
  contactEmail: string | null;
  createdAt: string;
  members: Array<{ email: string; role: string; signedIn: boolean }>;
  children: number;
}

/**
 * Admin: set up a provider and its owner. The owner then signs in with that
 * email, adds staff and asks families to share.
 */
export function ProvidersPanel() {
  const [rows, setRows] = useState<ProviderRow[] | null>(null);
  const [name, setName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const load = useCallback(async () => {
    const res = await apiFetch('/api/admin/providers');
    if (res.ok) {
      setRows(((await res.json()) as { providers: ProviderRow[] }).providers);
    } else {
      setRows([]);
      setMessage({ ok: false, text: 'Providers could not be loaded.' });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch('/api/admin/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, ownerEmail }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setMessage({
          ok: false,
          text: body.error ?? 'Could not create the provider.',
        });
        return;
      }
      setMessage({
        ok: true,
        text: `${name} is set up. Ask ${ownerEmail.trim()} to sign in at gurukool.co.uk/provider with that email.`,
      });
      setName('');
      setOwnerEmail('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="admin-providers">
      <h2
        id="admin-providers"
        className="mb-3 font-display text-lg font-semibold text-gk-ink"
      >
        Providers
      </h2>

      <form
        onSubmit={create}
        className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-5 shadow-gk-card"
      >
        <label className="flex-1 text-sm font-semibold text-gk-ink">
          Provider name
          <input
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={e => setName(e.target.value)}
            className="mt-1 block min-h-[44px] w-full rounded-lg border border-gk-line bg-white px-3 text-[15px] font-normal text-neutral-900"
          />
        </label>
        <label className="flex-1 text-sm font-semibold text-gk-ink">
          Owner&rsquo;s email
          <input
            required
            type="email"
            value={ownerEmail}
            onChange={e => setOwnerEmail(e.target.value)}
            className="mt-1 block min-h-[44px] w-full rounded-lg border border-gk-line bg-white px-3 text-[15px] font-normal text-neutral-900"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="min-h-[44px] rounded-lg bg-gk-brand px-4 text-sm font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-50"
        >
          {busy ? 'Creating…' : 'Create provider'}
        </button>
      </form>
      {message && (
        <p
          role={message.ok ? 'status' : 'alert'}
          className={`mt-2 text-sm ${message.ok ? 'text-gk-ok-fg' : 'text-gk-err-fg'}`}
        >
          {message.text}
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white shadow-gk-card">
        {rows === null ? (
          <div className="h-24 animate-pulse" />
        ) : rows.length === 0 ? (
          <p className="p-5 text-gk-muted">No providers yet.</p>
        ) : (
          <table className="w-full text-left text-[15px]">
            <thead className="border-b border-gk-hairline text-sm text-gk-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Provider</th>
                <th className="px-4 py-3 font-semibold">Staff</th>
                <th className="px-4 py-3 text-right font-semibold">
                  Children shared
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(p => (
                <tr
                  key={p.id}
                  className="border-b border-gk-hairline align-top last:border-0"
                >
                  <td className="px-4 py-3 font-semibold">{p.name}</td>
                  <td className="px-4 py-3 text-sm">
                    {p.members.map(m => (
                      <span key={m.email} className="block">
                        {m.email}{' '}
                        <span className="text-gk-subtle">
                          ({m.role === 'owner' ? 'owner' : 'staff'}
                          {m.signedIn ? '' : ', not signed in yet'})
                        </span>
                      </span>
                    ))}
                  </td>
                  <td className="tabular px-4 py-3 text-right">{p.children}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
