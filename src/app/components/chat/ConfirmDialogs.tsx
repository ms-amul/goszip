'use client';

import { LoaderCircle, LogOut, Shield, Trash2, X } from 'lucide-react';
import GlassDrawer from './GlassDrawer';
import type { Contact } from './types';

const DANGER_AMBIENT_BG =
  'radial-gradient(circle at 12% 8%, color-mix(in srgb, var(--danger) 16%, transparent) 0%, transparent 54%), radial-gradient(circle at 90% 94%, color-mix(in srgb, var(--accent-soft-2) 55%, transparent) 0%, transparent 58%)';

export function LogoutConfirmModal({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <GlassDrawer
      title="Sign out of Goszip?"
      eyebrow="Account"
      ariaLabel="Sign out of Goszip"
      maxWidthClass="sm:max-w-sm"
      zIndexClass="z-[80]"
      role="alertdialog"
      ambientBackground={DANGER_AMBIENT_BG}
      leading={
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[var(--danger)]/25 bg-[var(--danger)]/10 text-[var(--danger)]">
          <LogOut className="h-3.5 w-3.5" />
        </span>
      }
      onClose={onCancel}
    >
      <div className="space-y-3.5">
        <p className="text-xs leading-5 text-[var(--text-secondary)]">
          You can sign back in whenever you’re ready.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 rounded-full border border-[var(--glass-border-strong)] bg-[var(--surface-secondary)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--accent-soft)]"
          >
            Stay signed in
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-9 rounded-full bg-[var(--danger)] px-3 text-xs font-semibold text-white transition-colors hover:brightness-110 active:scale-95"
          >
            Sign out
          </button>
        </div>
      </div>
    </GlassDrawer>
  );
}

export function StaffAccessModal({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="profile-overlay fixed inset-0 z-50 grid place-items-center p-4"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-access-title"
        className="profile-panel ios-glass-panel w-full max-w-sm rounded-3xl p-5"
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="gz-accent-soft flex h-9 w-9 items-center justify-center rounded-xl border">
              <Shield className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[9px] font-semibold uppercase tracking-[.16em] text-[var(--accent-text)]">Restricted room</p>
              <h2 id="staff-access-title" className="text-sm font-semibold text-[var(--text-primary)]">
                Staff Room
              </h2>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--accent-soft)]" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-xs leading-5 text-[var(--text-secondary)]">Contact an admin for access to join the Staff Room.</p>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="ios-send-btn rounded-xl px-4 py-2 text-xs font-semibold"
          >
            Got it
          </button>
        </div>
      </section>
    </div>
  );
}

export function DeleteChatModal({
  target,
  deletingChat,
  onConfirm,
  onCancel,
}: {
  target: Contact;
  deletingChat: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <GlassDrawer
      title={`Delete chat with ${target.username}?`}
      eyebrow="Permanent action"
      ariaLabel={`Delete chat with ${target.username}`}
      maxWidthClass="sm:max-w-sm"
      zIndexClass="z-[80]"
      role="alertdialog"
      closeDisabled={deletingChat}
      ambientBackground={DANGER_AMBIENT_BG}
      leading={
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[var(--danger)]/25 bg-[var(--danger)]/10 text-[var(--danger)]">
          <Trash2 className="h-3.5 w-3.5" />
        </span>
      }
      onClose={onCancel}
    >
      <div className="space-y-3.5">
        <p className="text-xs leading-5 text-[var(--text-secondary)]">
          This permanently deletes every message in this conversation for both of you and cannot be undone.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={deletingChat}
            onClick={onCancel}
            className="h-9 rounded-full border border-[var(--glass-border-strong)] bg-[var(--surface-secondary)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--accent-soft)] disabled:opacity-45"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deletingChat}
            onClick={onConfirm}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[var(--danger)] px-3 text-xs font-semibold text-white transition-colors hover:brightness-110 active:scale-95 disabled:opacity-60"
          >
            {deletingChat && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
            <span>{deletingChat ? 'Deleting…' : 'Delete chat'}</span>
          </button>
        </div>
      </div>
    </GlassDrawer>
  );
}
