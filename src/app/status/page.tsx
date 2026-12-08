'use client';

import { useCallback, useEffect, useState } from 'react';

interface HealthResponse {
  status?: string;
  timestamp?: string;
  version?: string;
  environment?: string;
  checks?: {
    supabase?: {
      ok?: boolean;
      latencyMs?: number | null;
    };
  };
}

type LoadState = 'loading' | 'ready' | 'unreachable';

export default function StatusPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [checkedAt, setCheckedAt] = useState<string>('');

  const load = useCallback(async () => {
    setState('loading');
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      const body = (await response.json()) as HealthResponse;
      setHealth(body);
      setState('ready');
    } catch {
      setHealth(null);
      setState('unreachable');
    }
    setCheckedAt(new Date().toLocaleString());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const databaseOk = health?.checks?.supabase?.ok === true;
  const overallOk = state === 'ready' && health?.status === 'healthy';

  const rows: Array<{ label: string; value: string; ok: boolean }> = [
    {
      label: 'Application',
      value:
        state === 'loading'
          ? 'Checking…'
          : state === 'unreachable'
            ? 'Not responding'
            : (health?.status ?? 'Unknown'),
      ok: overallOk,
    },
    {
      label: 'Database',
      value:
        state !== 'ready'
          ? '—'
          : databaseOk
            ? `Connected (${health?.checks?.supabase?.latencyMs ?? '?'} ms)`
            : 'Not reachable',
      ok: databaseOk,
    },
  ];

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="mx-auto max-w-2xl">
        <div className="rounded-lg bg-white p-8 shadow-lg">
          <h1 className="mb-2 text-3xl font-bold text-gray-900">
            GuruKool status
          </h1>
          <p className="mb-6 text-sm text-gray-600" aria-live="polite">
            {state === 'loading'
              ? 'Checking system status…'
              : `Last checked: ${checkedAt}`}
          </p>

          <ul className="space-y-2">
            {rows.map(row => (
              <li
                key={row.label}
                className="flex items-center justify-between rounded bg-gray-50 p-3"
              >
                <span className="font-medium text-gray-800">{row.label}</span>
                <span className={row.ok ? 'text-green-700' : 'text-red-700'}>
                  {row.value}
                </span>
              </li>
            ))}
          </ul>

          {state === 'ready' && (
            <p className="mt-4 text-sm text-gray-600">
              Version {health?.version ?? 'unknown'} ·{' '}
              {health?.environment ?? 'unknown'} environment
            </p>
          )}

          <div className="mt-6 flex items-center gap-4">
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-lg bg-gray-900 px-4 py-2 text-sm text-white hover:bg-gray-700"
            >
              Check again
            </button>
            <a href="/" className="text-sm text-gray-600 underline">
              Back to home
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
