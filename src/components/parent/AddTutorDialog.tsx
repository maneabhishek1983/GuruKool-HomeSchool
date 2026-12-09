'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import TeacherInvite from '@/components/parent/TeacherInvite';

const STROKE = 1.75;

export const TUTOR_SUBJECTS = [
  'Mathematics',
  'English',
  'Science',
  'History',
  'Geography',
  'Languages',
  'Music',
  'Art',
  'Computing',
  'Speech and language',
  'Occupational therapy',
  'Special educational needs',
] as const;

export interface NewTutor {
  name: string;
  email: string;
  phone: string;
  subjects: string[];
  /** Pounds per hour; empty when not set. */
  hourlyRate: string;
}

/** What the parent page gives back once the tutor is saved. */
export type CreateTutorResult =
  | { ok: true; teacher: { id: string; name: string; hasAccount: boolean } }
  | { ok: false; error: string };

const inputClass =
  'block min-h-[48px] w-full rounded-xl border border-gk-line bg-white px-4 text-base text-gk-ink focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20';

/**
 * Add a tutor in two steps: who they are, then their sign-in link to send
 * (by WhatsApp or copied). Only what the app needs is asked for.
 */
export function AddTutorDialog({
  onCreate,
  onClose,
}: {
  onCreate: (tutor: NewTutor) => Promise<CreateTutorResult>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<NewTutor>({
    name: '',
    email: '',
    phone: '',
    subjects: [],
    hourlyRate: '',
  });
  const [errors, setErrors] = useState<Partial<Record<keyof NewTutor, string>>>(
    {}
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    id: string;
    name: string;
    hasAccount: boolean;
  } | null>(null);
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstField.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = <K extends keyof NewTutor>(key: K, value: NewTutor[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const toggleSubject = (s: string) =>
    set(
      'subjects',
      form.subjects.includes(s)
        ? form.subjects.filter(x => x !== s)
        : [...form.subjects, s]
    );

  const validate = () => {
    const e: Partial<Record<keyof NewTutor, string>> = {};
    if (!form.name.trim()) {
      e.name = 'Enter their name.';
    }
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) {
      e.email = 'Enter an email address like name@example.com.';
    }
    if (form.subjects.length === 0) {
      e.subjects = 'Choose at least one subject.';
    }
    if (
      form.hourlyRate.trim() &&
      !(Number(form.hourlyRate) > 0 && Number(form.hourlyRate) < 1000)
    ) {
      e.hourlyRate = 'Enter an amount in pounds, like 25, or leave it empty.';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaveError(null);
    if (!validate()) {
      return;
    }
    setSaving(true);
    const result = await onCreate({
      ...form,
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      phone: form.phone.trim(),
    });
    setSaving(false);
    if (result.ok) {
      setCreated(result.teacher);
    } else {
      setSaveError(result.error);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-tutor-title"
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-6 shadow-gk-card sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <h2
            id="add-tutor-title"
            className="font-display text-xl font-semibold text-gk-ink"
          >
            {created ? `${created.name} is added` : 'Add a tutor'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 -mt-1 flex h-11 w-11 items-center justify-center rounded-xl text-gk-muted hover:bg-slate-100"
          >
            <X size={22} strokeWidth={STROKE} aria-hidden="true" />
          </button>
        </div>

        {created ? (
          <div className="mt-4">
            {created.hasAccount ? (
              <p className="flex items-center gap-2 rounded-xl bg-gk-ok-bg p-4 text-sm text-gk-ok-fg">
                <Check size={18} strokeWidth={STROKE} aria-hidden="true" />
                They already use GuruKool, so they can sign in and check in with
                your children now.
              </p>
            ) : (
              <>
                <p className="mb-3 text-sm text-gk-muted">
                  Next, send them a sign-in link so they can set a password and
                  check in at your home.
                </p>
                <TeacherInvite
                  teacherId={created.id}
                  teacherName={created.name}
                  hasAccount={false}
                />
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="mt-2 h-12 w-full rounded-xl bg-gk-brand font-semibold text-white hover:bg-gk-brand-hover"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="mt-4 space-y-4">
            <div>
              <label htmlFor="tutor-name" className="text-sm font-semibold">
                Name
              </label>
              <input
                id="tutor-name"
                ref={firstField}
                value={form.name}
                onChange={e => set('name', e.target.value)}
                autoComplete="off"
                aria-invalid={!!errors.name}
                aria-describedby={errors.name ? 'tutor-name-error' : undefined}
                className={`${inputClass} mt-1.5`}
              />
              {errors.name && (
                <p
                  id="tutor-name-error"
                  className="mt-1 text-sm text-gk-err-fg"
                >
                  {errors.name}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="tutor-email" className="text-sm font-semibold">
                Email
              </label>
              <input
                id="tutor-email"
                type="email"
                inputMode="email"
                value={form.email}
                onChange={e => set('email', e.target.value)}
                autoComplete="off"
                aria-invalid={!!errors.email}
                aria-describedby="tutor-email-hint"
                className={`${inputClass} mt-1.5`}
              />
              <p
                id="tutor-email-hint"
                className={`mt-1 text-sm ${errors.email ? 'text-gk-err-fg' : 'text-gk-muted'}`}
              >
                {errors.email ?? 'They sign in with this email.'}
              </p>
            </div>

            <fieldset>
              <legend className="text-sm font-semibold">What they teach</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {TUTOR_SUBJECTS.map(s => {
                  const on = form.subjects.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleSubject(s)}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 text-sm ${
                        on
                          ? 'border-gk-brand bg-gk-sage-tint font-semibold text-gk-brand'
                          : 'border-gk-line bg-white text-gk-ink hover:bg-slate-50'
                      }`}
                    >
                      {on && (
                        <Check size={14} strokeWidth={2} aria-hidden="true" />
                      )}
                      {s}
                    </button>
                  );
                })}
              </div>
              {errors.subjects && (
                <p className="mt-1 text-sm text-gk-err-fg">{errors.subjects}</p>
              )}
            </fieldset>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="tutor-phone" className="text-sm font-semibold">
                  Mobile{' '}
                  <span className="font-normal text-gk-muted">(optional)</span>
                </label>
                <input
                  id="tutor-phone"
                  type="tel"
                  inputMode="tel"
                  value={form.phone}
                  onChange={e => set('phone', e.target.value)}
                  className={`${inputClass} mt-1.5`}
                />
              </div>
              <div>
                <label htmlFor="tutor-rate" className="text-sm font-semibold">
                  £ per hour{' '}
                  <span className="font-normal text-gk-muted">(optional)</span>
                </label>
                <input
                  id="tutor-rate"
                  inputMode="decimal"
                  value={form.hourlyRate}
                  onChange={e => set('hourlyRate', e.target.value)}
                  aria-invalid={!!errors.hourlyRate}
                  className={`${inputClass} mt-1.5`}
                />
              </div>
            </div>
            {errors.hourlyRate && (
              <p className="-mt-2 text-sm text-gk-err-fg">
                {errors.hourlyRate}
              </p>
            )}

            {saveError && (
              <p
                role="alert"
                className="rounded-xl bg-gk-err-bg px-4 py-3 text-sm text-gk-err-fg"
              >
                {saveError}
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="h-12 w-full rounded-xl bg-gk-brand font-semibold text-white hover:bg-gk-brand-hover disabled:opacity-60"
            >
              {saving ? 'Adding…' : 'Add tutor'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
