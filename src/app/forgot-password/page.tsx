'use client';

import React, { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { AuthCard, buttonClass, inputClass } from '@/components/site/AuthCard';

/**
 * Ask for a password reset link. The reply is the same whether or not the
 * address has an account, so the page cannot be used to find out who is
 * signed up.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    const { error: err } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      { redirectTo: `${window.location.origin}/reset-password` }
    );
    setSending(false);
    if (err && err.status === 429) {
      setError('Too many requests. Wait a few minutes, then try again.');
      return;
    }
    // Any other outcome looks the same, by design.
    setSent(true);
  };

  return (
    <AuthCard
      title="Reset your password"
      intro="We'll email you a link to choose a new one."
    >
      {sent ? (
        <p
          role="status"
          className="rounded-xl bg-gk-ok-bg p-4 text-sm text-gk-ok-fg"
        >
          If an account uses {email.trim()}, a reset link is on its way. Open it
          on this device, in this browser. It works once and expires after an
          hour.
        </p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <label className="text-sm font-semibold" htmlFor="reset-email">
            Email
          </label>
          <input
            id="reset-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={e => setEmail(e.target.value)}
            className={`${inputClass} -mt-2`}
          />
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-gk-err-bg px-4 py-3 text-sm text-gk-err-fg"
            >
              {error}
            </p>
          )}
          <button type="submit" disabled={sending} className={buttonClass}>
            {sending ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
