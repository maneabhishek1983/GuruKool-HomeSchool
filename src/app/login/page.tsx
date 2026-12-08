'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';
import { useAuthContext } from '@/lib/authContext';

const inputClass =
  'h-12 w-full rounded-xl border border-gk-line-strong bg-white px-4 text-base text-gk-ink placeholder:text-gk-subtle transition-colors duration-150 focus:border-gk-brand focus:outline-none focus:ring-2 focus:ring-gk-brand/20';

function BrandMark() {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gk-brand"
    >
      <svg width="32" height="32" viewBox="0 0 28 28" aria-hidden="true">
        <circle
          cx="14"
          cy="14"
          r="11"
          fill="none"
          stroke="#E2E8F0"
          strokeWidth="4"
        />
        <path
          d="M14 3 A11 11 0 0 1 24.5 17.3"
          fill="none"
          stroke="#1E4D3B"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
      <span className="font-display text-xl font-bold tracking-tight text-gk-ink">
        GuruKool
      </span>
    </Link>
  );
}

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<'parent' | 'teacher' | 'admin' | 'student'>(
    'parent'
  );
  const searchParams = useSearchParams();
  const [isSignup, setIsSignup] = useState(
    searchParams.get('mode') === 'signup'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();
  const { login, signup } = useAuthContext();

  useEffect(() => {
    if (searchParams.get('message') === 'setup-complete') {
      setSuccess('Admin account ready. You may sign in.');
    }
  }, [searchParams]);

  const routeFor = (r?: string) => {
    if (r === 'admin') {
      return '/admin/dashboard';
    }
    if (r === 'teacher') {
      return '/teacher/dashboard';
    }
    if (r === 'student') {
      return '/student/dashboard';
    }
    return '/parent/dashboard';
  };

  /**
   * Where to go after signing in: the page that sent the person here
   * (`?next=`), if it is in their own area of the app, else their home.
   */
  const destinationFor = (r?: string) => {
    const home = routeFor(r);
    const next = searchParams.get('next');
    const area = home.split('/')[1];
    if (
      next &&
      next.startsWith(`/${area}/`) &&
      !next.startsWith('//') &&
      !next.includes('\\')
    ) {
      return next;
    }
    return home;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      if (isSignup) {
        const result = await signup(email, password, name, role);
        if (result.success && result.needsEmailConfirmation) {
          setSuccess(
            'Account opened. Check your email to confirm your address, then sign in.'
          );
          setIsSignup(false);
          setPassword('');
        } else if (result.success) {
          setSuccess('Account opened. Redirecting…');
          setTimeout(() => router.push(routeFor(result.user?.role)), 1400);
        } else {
          setError(result.error || 'Signup failed.');
        }
      } else {
        const result = await login(email, password);
        if (result.success) {
          router.push(destinationFor(result.user?.role));
        } else {
          setError(result.error || 'Sign-in failed.');
        }
      }
    } catch {
      setError('An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  const roles: Array<{ id: typeof role; label: string; hint: string }> = [
    {
      id: 'parent',
      label: 'Parent',
      hint: 'I manage my children and their tutors',
    },
    { id: 'teacher', label: 'Tutor', hint: 'I visit a family to teach' },
  ];

  return (
    <div className="min-h-screen bg-gk-canvas text-gk-ink">
      <div className="mx-auto grid min-h-screen max-w-6xl lg:grid-cols-2">
        {/* What GuruKool does – beside the form on wide screens */}
        <aside className="hidden flex-col justify-between px-10 py-12 lg:flex">
          <BrandMark />
          <div className="max-w-md">
            <p className="font-display text-4xl font-bold leading-tight tracking-tight">
              Every lesson at home, on the record.
            </p>
            <ul className="mt-8 space-y-4 text-gk-muted">
              <li>
                Tutors check in with your child’s face or a QR code, at your
                home.
              </li>
              <li>You see who came, when, and for how long – as it happens.</li>
              <li>Hours add up into a timesheet you can check and download.</li>
            </ul>
          </div>
          <p className="text-sm text-gk-subtle">
            For families in the UK, US and India.
          </p>
        </aside>

        <main className="flex items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-md">
            <div className="lg:hidden">
              <BrandMark />
              <p className="mt-3 text-gk-muted">
                Tutor visits at home, checked in by face or QR code, with the
                hours on record.
              </p>
            </div>
            <section className="mt-8 rounded-2xl border border-gk-line bg-white p-6 sm:p-8 lg:mt-0">
              <h1 className="font-display text-2xl font-bold tracking-tight">
                {isSignup ? 'Create your account' : 'Sign in'}
              </h1>
              <p className="mt-1 text-gk-muted">
                {isSignup
                  ? 'Parents set up the family. Tutors can also join from a family’s invitation.'
                  : 'Welcome back.'}
              </p>

              {success ? (
                <p
                  role="status"
                  className="mt-6 rounded-xl bg-gk-ok-bg px-4 py-3 text-sm text-gk-ok-fg"
                >
                  {success}
                </p>
              ) : null}

              <form
                onSubmit={handleSubmit}
                className="mt-6 space-y-5"
                noValidate={false}
              >
                {isSignup && (
                  <fieldset>
                    <legend className="mb-2 text-sm font-semibold">
                      I am a
                    </legend>
                    <div className="grid grid-cols-2 gap-2">
                      {roles.map(r => {
                        const on = role === r.id;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setRole(r.id)}
                            className={`rounded-xl border p-3 text-left transition-colors duration-150 ${
                              on
                                ? 'border-gk-brand bg-gk-brand-tint'
                                : 'border-gk-line hover:bg-slate-50'
                            }`}
                          >
                            <span className="block font-semibold">
                              {r.label}
                            </span>
                            <span className="mt-0.5 block text-xs text-gk-muted">
                              {r.hint}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                )}

                {isSignup && (
                  <div>
                    <label
                      htmlFor="name"
                      className="mb-1.5 block text-sm font-semibold"
                    >
                      Full name
                    </label>
                    <input
                      id="name"
                      type="text"
                      value={name}
                      onChange={e => setName(e.target.value)}
                      required
                      autoComplete="name"
                      className={inputClass}
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="email"
                    className="mb-1.5 block text-sm font-semibold"
                  >
                    Email
                  </label>
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label
                    htmlFor="password"
                    className="mb-1.5 block text-sm font-semibold"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      required
                      minLength={isSignup ? 6 : undefined}
                      autoComplete={
                        isSignup ? 'new-password' : 'current-password'
                      }
                      aria-describedby={isSignup ? 'password-hint' : undefined}
                      className={`${inputClass} pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(s => !s)}
                      aria-label={
                        showPassword ? 'Hide password' : 'Show password'
                      }
                      className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-gk-muted hover:text-gk-ink"
                    >
                      {showPassword ? (
                        <EyeOff
                          size={20}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : (
                        <Eye size={20} strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {isSignup && (
                    <p
                      id="password-hint"
                      className="mt-1.5 text-sm text-gk-muted"
                    >
                      At least six characters.
                    </p>
                  )}
                </div>

                {error ? (
                  <p
                    role="alert"
                    className="rounded-xl bg-gk-err-bg px-4 py-3 text-sm text-gk-err-fg"
                  >
                    {error}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={loading}
                  className="h-12 w-full rounded-xl bg-gk-brand text-base font-semibold text-white transition-colors duration-150 hover:bg-gk-brand-hover disabled:opacity-60"
                >
                  {loading
                    ? isSignup
                      ? 'Creating account…'
                      : 'Signing in…'
                    : isSignup
                      ? 'Create account'
                      : 'Sign in'}
                </button>
              </form>
            </section>

            <p className="mt-6 text-center text-sm text-gk-muted">
              {isSignup ? 'Already have an account?' : 'New to GuruKool?'}{' '}
              <button
                type="button"
                onClick={() => {
                  setIsSignup(!isSignup);
                  setError('');
                  setSuccess('');
                }}
                className="min-h-[44px] font-semibold text-gk-brand underline-offset-4 hover:underline"
              >
                {isSignup ? 'Sign in' : 'Create an account'}
              </button>
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-gk-canvas">
          <span className="text-gk-muted">Loading…</span>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
