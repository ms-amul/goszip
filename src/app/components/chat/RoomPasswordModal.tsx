'use client';

import type { FormEvent } from 'react';
import { LoaderCircle, LockKeyhole } from 'lucide-react';
import GlassDrawer from './GlassDrawer';

interface RoomPasswordModalProps {
  roomPassDraft: string;
  onRoomPassChange: (value: string) => void;
  roomJoinError: string;
  roomJoinLoading: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}

export default function RoomPasswordModal({
  roomPassDraft,
  onRoomPassChange,
  roomJoinError,
  roomJoinLoading,
  onSubmit,
  onClose,
}: RoomPasswordModalProps) {
  return (
    <GlassDrawer
      title="Enter room password"
      eyebrow="Private room"
      ariaLabel="Enter room password"
      maxWidthClass="sm:max-w-sm"
      leading={<LockKeyhole className="h-4 w-4 text-[var(--accent-text)]" />}
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="space-y-3">
          <input
            autoFocus
            required
            type="password"
            value={roomPassDraft}
            onChange={event => onRoomPassChange(event.target.value)}
            placeholder="Room password"
            autoComplete="current-password"
            className="gz-accent-ring h-11 w-full rounded-xl border border-[var(--glass-border-strong)] bg-[var(--surface-secondary)] px-3 text-sm text-[var(--text-primary)] outline-none"
          />
          {roomJoinError && (
            <p role="alert" className="text-xs text-[var(--danger)]">
              {roomJoinError}
            </p>
          )}
          <button
            disabled={roomJoinLoading}
            className="ios-send-btn flex h-10 w-full items-center justify-center gap-2 rounded-xl text-xs font-semibold disabled:opacity-50"
          >
            {roomJoinLoading && <LoaderCircle className="h-4 w-4 animate-spin" />}
            Enter room
          </button>
      </form>
    </GlassDrawer>
  );
}
