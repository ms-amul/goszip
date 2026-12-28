'use client';

import { FormEvent, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  LogIn,
  Sparkles,
  UserPlus,
  UserRound,
} from 'lucide-react';
import GlassDrawer from '@/app/components/chat/GlassDrawer';
import type { ChatroomUser } from '@/app/components/AuthPanel';

const loadProfileImagePicker = () => import('@/app/components/ProfileImagePicker');
const ProfileImagePicker = dynamic(loadProfileImagePicker, {
  loading: () => (
    <div className="h-20 animate-pulse rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-secondary)]" />
  ),
});

interface AuthDrawerModalProps {
  initialMode?: 'login' | 'signup' | 'guest';
  onAuthenticated: (token: string, user: ChatroomUser) => void;
  onClose: () => void;
}

type AuthMode = 'login' | 'signup' | 'guest' | 'bootstrap';

const AUTH_TABS: Array<{ id: 'login' | 'signup' | 'guest'; label: string; icon: typeof LogIn }> = [
  { id: 'login', label: 'Sign in', icon: LogIn },
  { id: 'signup', label: 'Sign up', icon: UserPlus },
  { id: 'guest', label: 'Guest', icon: Sparkles },
];

const GENDER_OPTIONS = [
  { value: 'male', label: 'Male', dot: 'bg-sky-400' },
  { value: 'female', label: 'Female', dot: 'bg-pink-400' },
  { value: 'other', label: 'Others', dot: 'bg-[var(--accent)]' },
] as const;

export default function AuthDrawerModal({
  initialMode = 'login',
  onAuthenticated,
  onClose,
}: AuthDrawerModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [profileImage, setProfileImage] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | 'other' | ''>('');
  const [setupKey, setSetupKey] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/bootstrap')
      .then(response => response.json())
      .then(data => {
        if (active) setBootstrapAvailable(Boolean(data.available));
      })
      .catch(() => {
        if (active) setBootstrapAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const switchMode = (next: AuthMode) => {
    setError('');
    if (next === 'guest') setPassword('');
    setMode(next);
    if (next === 'signup') void loadProfileImagePicker();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const endpoint = mode === 'bootstrap' ? '/api/admin/bootstrap' : `/api/auth/${mode}`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(mode === 'bootstrap' ? { 'x-admin-setup-key': setupKey } : {}),
        },
        body: JSON.stringify({
          username: username.trim(),
          ...(mode !== 'guest' ? { password } : {}),
          ...(mode === 'signup' ? { profileImage, gender } : {}),
          ...(mode === 'guest' ? { gender } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to continue.');
      onAuthenticated(data.token, data.user);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Network error.');
    } finally {
      setSubmitting(false);
    }
  };

  const modeTitle =
    mode === 'guest'
      ? 'Join as a guest'
      : mode === 'signup'
        ? 'Create your account'
        : mode === 'bootstrap'
          ? 'Initialize owner'
          : 'Sign in to GosZip';

  return (
    <GlassDrawer
      title={modeTitle}
      ariaLabel={modeTitle}
      closeDisabled={submitting}
      onClose={onClose}
    >
      {mode !== 'bootstrap' && (
        <div className="pb-3">
          <div
            role="tablist"
            aria-label="Choose sign-in option"
            className="grid grid-cols-3 gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-1"
          >
            {AUTH_TABS.map(tab => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onMouseEnter={tab.id === 'signup' ? () => void loadProfileImagePicker() : undefined}
                  onFocus={tab.id === 'signup' ? () => void loadProfileImagePicker() : undefined}
                  onClick={() => switchMode(tab.id)}
                  className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--cta-bg)] text-[var(--cta-text)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <p className="text-[11px] leading-4 text-[var(--text-secondary)]">
        {mode === 'bootstrap'
          ? 'Enter your environment ADMIN_SETUP_KEY to create the owner account.'
          : mode === 'signup'
            ? 'Pick a handle and avatar to join rooms, watch parties, and direct chats.'
            : mode === 'guest'
              ? 'Instant 6-hour temporary pass — just pick a name and gender.'
              : 'Jump right back into your rooms, watch parties, and direct chats.'}
      </p>

      <form onSubmit={submit} className="mt-3.5 space-y-3">
        {mode === 'bootstrap' && (
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-[var(--text-primary)]">Owner setup key</span>
            <span className="relative block">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={setupKey}
                onChange={event => setSetupKey(event.target.value)}
                required
                type="password"
                autoComplete="off"
                placeholder="Enter ADMIN_SETUP_KEY"
                className="gz-accent-ring h-10 w-full rounded-xl border border-[var(--glass-border-strong)] bg-[var(--surface-secondary)] pl-10 pr-3.5 text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] sm:text-sm"
              />
            </span>
          </label>
        )}

        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-[var(--text-primary)]">Username</span>
          <span className="relative block">
            <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={username}
              onChange={event => setUsername(event.target.value)}
              required
              minLength={3}
              maxLength={24}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              placeholder="3–24 letters, numbers, or _"
              className="gz-accent-ring h-10 w-full rounded-xl border border-[var(--glass-border-strong)] bg-[var(--surface-secondary)] pl-10 pr-3.5 text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] sm:text-sm"
            />
          </span>
        </label>

        {mode === 'signup' && (
          <ProfileImagePicker username={username} value={profileImage} onChange={setProfileImage} />
        )}

        {(mode === 'signup' || mode === 'guest') && (
          <fieldset>
            <legend className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
              Gender (optional)
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {GENDER_OPTIONS.map(option => {
                const active = gender === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setGender(current => (current === option.value ? '' : option.value))}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-transform active:scale-95 ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] shadow-sm'
                        : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:border-[var(--glass-border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${option.dot}`} />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {mode !== 'guest' && (
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium text-[var(--text-primary)]">Password</span>
            <span className="relative block">
              <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={password}
                onChange={event => setPassword(event.target.value)}
                required
                minLength={mode === 'login' ? 1 : 8}
                maxLength={72}
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                className="gz-accent-ring h-10 w-full rounded-xl border border-[var(--glass-border-strong)] bg-[var(--surface-secondary)] pl-10 pr-11 text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] sm:text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword(current => !current)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </span>
          </label>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3 py-2 text-[11px] leading-4 text-[var(--danger)]"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] px-4 text-xs font-semibold text-[var(--cta-text)] shadow-md transition-transform active:scale-95 disabled:cursor-wait disabled:opacity-60"
        >
          {submitting ? (
            <>
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              <span>Please wait…</span>
            </>
          ) : (
            <>
              <span>
                {mode === 'signup'
                  ? 'Create account'
                  : mode === 'guest'
                    ? 'Continue as guest'
                    : mode === 'bootstrap'
                      ? 'Create owner account'
                      : 'Sign in'}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </form>

      {bootstrapAvailable && mode !== 'bootstrap' && (
        <div className="mt-4 border-t border-[var(--glass-border)] pt-3 text-center">
          <button
            type="button"
            onClick={() => switchMode('bootstrap')}
            className="text-xs text-[var(--text-secondary)] underline decoration-[var(--accent-border)] underline-offset-4 hover:text-[var(--accent-text)]"
          >
            Set up GosZip owner
          </button>
        </div>
      )}

      {mode === 'bootstrap' && (
        <div className="mt-4 border-t border-[var(--glass-border)] pt-3 text-center">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className="text-xs font-medium text-[var(--accent-text)] hover:underline"
          >
            Back to sign in
          </button>
        </div>
      )}
    </GlassDrawer>
  );
}
