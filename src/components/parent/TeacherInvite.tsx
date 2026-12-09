'use client';

import { useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { WhatsAppShare } from '@/components/shared/WhatsAppShare';
import { invitationMessage } from '@/lib/whatsapp';

interface TeacherInviteProps {
  teacherId: string;
  teacherName: string;
  /** Set once the teacher has an account linked to this profile. */
  hasAccount: boolean;
}

/**
 * Shows whether a teacher can sign in yet and, if not, gives the parent a
 * one-time sign-in link to pass on. No email is sent by the app, so the
 * parent shares the link themselves (message, email, in person).
 */
export default function TeacherInvite({
  teacherId,
  teacherName,
  hasAccount,
}: TeacherInviteProps) {
  const [link, setLink] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (hasAccount) {
    return (
      <p className="text-sm text-emerald-700 mb-4">
        <span aria-hidden="true">● </span>Can sign in
      </p>
    );
  }

  const createLink = async () => {
    setIsLoading(true);
    setError(null);
    setCopied(false);
    try {
      const response = await apiFetch('/api/invitations/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // `resend` replaces any earlier link, so only the newest one works.
        body: JSON.stringify({ teacherId, resend: link !== null }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not create the sign-in link');
      }
      setLink(data.data.invitationUrl);
      setExpiresAt(data.data.expiresAt ?? null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not create the sign-in link'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const copyLink = async () => {
    if (!link) {
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError('Copy failed. Select the link and copy it by hand.');
    }
  };

  return (
    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
      <p className="text-sm text-amber-900">
        {teacherName} has no sign-in yet, so cannot check in.
      </p>

      {link ? (
        <div className="mt-2 space-y-2">
          <label
            htmlFor={`invite-${teacherId}`}
            className="block text-xs font-medium text-amber-900"
          >
            Send this link to {teacherName}. It lets them set a password.
          </label>
          <input
            id={`invite-${teacherId}`}
            readOnly
            value={link}
            onFocus={event => event.currentTarget.select()}
            className="w-full rounded border border-amber-300 bg-white px-2 py-1 text-xs text-slate-800"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyLink}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700"
            >
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <WhatsAppShare
              text={invitationMessage(link, teacherName)}
              label="WhatsApp"
              size="sm"
            />
            <button
              type="button"
              onClick={createLink}
              disabled={isLoading}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-60"
            >
              New link
            </button>
          </div>
          {expiresAt && (
            <p className="text-xs text-amber-800">
              Expires {new Date(expiresAt).toLocaleDateString('en-GB')}.
            </p>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={createLink}
          disabled={isLoading}
          className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-60"
        >
          {isLoading ? 'Creating link…' : 'Create sign-in link'}
        </button>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
