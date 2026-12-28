'use client';

import type { ReactNode } from 'react';
import { X } from 'lucide-react';

interface GlassDrawerProps {
  title: string;
  eyebrow?: string;
  leading?: ReactNode;
  ariaLabel?: string;
  maxWidthClass?: string;
  zIndexClass?: string;
  role?: 'dialog' | 'alertdialog';
  ambientBackground?: string;
  closeDisabled?: boolean;
  onClose: () => void;
  children: ReactNode;
}

const DEFAULT_AMBIENT_BG =
  'radial-gradient(circle at 12% 8%, color-mix(in srgb, var(--accent) 20%, transparent) 0%, transparent 54%), radial-gradient(circle at 90% 94%, color-mix(in srgb, var(--accent-soft-2) 70%, transparent) 0%, transparent 58%)';

export default function GlassDrawer({
  title,
  eyebrow,
  leading,
  ariaLabel,
  maxWidthClass = 'sm:max-w-md',
  zIndexClass = 'z-50',
  role = 'dialog',
  ambientBackground = DEFAULT_AMBIENT_BG,
  closeDisabled = false,
  onClose,
  children,
}: GlassDrawerProps) {
  return (
    <div
      className={`profile-overlay fixed inset-0 ${zIndexClass} flex items-end justify-center p-0 sm:items-center sm:p-5`}
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget && !closeDisabled) onClose();
      }}
    >
      <section
        role={role}
        aria-modal="true"
        aria-label={ariaLabel || title}
        className={`profile-panel ios-glass-panel relative flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-[var(--glass-border-strong)] shadow-2xl sm:rounded-3xl ${maxWidthClass}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ backgroundImage: ambientBackground }}
        />

        <div className="relative z-[1] shrink-0 px-5 pb-2 pt-3 sm:pt-4">
          <div
            aria-hidden="true"
            className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-[var(--text-primary)]/20 sm:hidden"
          />
          <header className="flex items-center justify-between gap-3 bg-transparent">
            <div className="flex min-w-0 items-center gap-2.5">
              {leading}
              <div className="min-w-0">
                {eyebrow && (
                  <p className="truncate text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-text)]">
                    {eyebrow}
                  </p>
                )}
                <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
              </div>
            </div>
            <button
              type="button"
              disabled={closeDisabled}
              onClick={onClose}
              aria-label={`Close ${title}`}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </header>
        </div>

        <div className="relative z-[1] min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 sm:pb-5">
          {children}
        </div>
      </section>
    </div>
  );
}
