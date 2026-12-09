'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { AuthCard, buttonClass, inputClass } from '@/components/site/AuthCard';

type Stage = 'checking' | 'ready' | 'invalid' | 'saving' | 'done';

/**
 * Landing page for the emailed reset link. Supabase sends the person here
 * signed in for recovery (a `code` to exchange, or a session in the URL
 * fragment); they then choose a new password.
 */
export default function ResetPasswordPage() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>('checking');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      const code = new URLSearchParams(window.location.search).get('code');
      if (code) {
        const { error: err } = await supabase.auth.exchangeCodeForSession(code);
        if (!cancelled) {
          setStage(err ? 'invalid' : 'ready');
        }
        return;
      }
      // Fragment-style links are picked up by the client on load.
      const { data } = await supabase.auth.getSession();
      if (!cancelled) {
        setStage(data.session ? 'ready' : 'invalid');
      }
    };
    start();
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Use at least eight characters.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords are different.');
      return;
    }
    setStage('saving');
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) {
      setStage('ready');
      setError(err.message || 'Could not save the new password. Try again.');
      return;
    }
    setStage('done');
    await supabase.auth.signOut();
    setTimeout(() => router.push('/login'), 2000);
  };

  return (
    <AuthCard title="Choose a new password">
      {stage === 'checking' && (
        <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
      )}
      {stage === 'invalid' && (
        <div className="flex flex-col gap-4">
          <p
            role="alert"
            className="rounded-xl bg-gk-err-bg p-4 text-sm text-gk-err-fg"
          >
            This link has expired or was opened in a different browser from the
            one you asked for it in.
          </p>
          <Link
            href="/forgot-password"
            className={`${buttonClass} inline-flex items-center justify-center`}
          >
            Send a new link
          </Link>
        </div>
      )}
      {stage === 'done' && (
        <p
          role="status"
          className="rounded-xl bg-gk-ok-bg p-4 text-sm text-gk-ok-fg"
        >
          Password changed. Taking you to sign in…
        </p>
      )}
      {(stage === 'ready' || stage === 'saving') && (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div>
            <label className="text-sm font-semibold" htmlFor="new-password">
              New password
            </label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={e => setPassword(e.target.value)}
              aria-describedby="new-password-hint"
              className={`${inputClass} mt-1.5`}
            />
            <p id="new-password-hint" className="mt-1.5 text-sm text-gk-muted">
              At least eight characters.
            </p>
          </div>
          <div>
            <label className="text-sm font-semibold" htmlFor="confirm-password">
              Type it again
            </label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              className={`${inputClass} mt-1.5`}
            />
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-gk-err-bg px-4 py-3 text-sm text-gk-err-fg"
            >
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={stage === 'saving'}
            className={buttonClass}
          >
            {stage === 'saving' ? 'Saving…' : 'Save new password'}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
