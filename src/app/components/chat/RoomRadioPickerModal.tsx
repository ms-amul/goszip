'use client';

import { useState } from 'react';
import { Play, Radio } from 'lucide-react';
import GlassDrawer from './GlassDrawer';
import { LIVE_AUDIO_STATIONS, type RadioLanguage, type RadioTrack } from '@/lib/radioPlaylist';

interface RoomRadioPickerModalProps {
  roomName?: string;
  activeStreamUrl?: string | null;
  onSelectStation: (station: RadioTrack) => void;
  onClose: () => void;
}

const ROOM_FM_LANGUAGES: Array<{ value: Exclude<RadioLanguage, 'all'>; label: string }> = [
  { value: 'hindi', label: 'Hindi' },
  { value: 'telugu', label: 'Telugu' },
  { value: 'english', label: 'English' },
];

export default function RoomRadioPickerModal({
  roomName,
  activeStreamUrl,
  onSelectStation,
  onClose,
}: RoomRadioPickerModalProps) {
  const [language, setLanguage] = useState<Exclude<RadioLanguage, 'all'>>('hindi');

  const stations = LIVE_AUDIO_STATIONS.filter(station => station.language === language);

  return (
    <GlassDrawer
      title="Live FM Radio"
      eyebrow={roomName ? `${roomName} · Background Audio` : 'Background Audio'}
      ariaLabel="Room Live FM Radio"
      leading={
        <span className="grid h-8 w-8 place-items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
          <Radio className="h-4 w-4" />
        </span>
      }
      onClose={onClose}
    >
      <div className="space-y-3">
        <div>
          <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
            Language
          </span>
          <div className="grid grid-cols-3 gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-1">
            {ROOM_FM_LANGUAGES.map(opt => {
              const active = language === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLanguage(opt.value)}
                  className={`h-7 rounded-full text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--cta-bg)] text-[var(--cta-text)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
            Stations ({stations.length})
          </span>
          <div className="grid gap-1.5">
            {stations.map(station => {
              const isCurrent = Boolean(activeStreamUrl && station.streamUrl === activeStreamUrl);
              return (
                <button
                  key={`${station.language}:${station.title}`}
                  type="button"
                  onClick={() => onSelectStation(station)}
                  className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors active:scale-[0.99] ${
                    isCurrent
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{station.title}</p>
                      {isCurrent && (
                        <span
                          aria-label="Currently playing"
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--success)]"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[10px] text-[var(--text-secondary)]">{station.artist}</p>
                  </div>
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--cta-bg)] text-[var(--cta-text)]">
                    <Play className="h-3 w-3 fill-current" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </GlassDrawer>
  );
}
