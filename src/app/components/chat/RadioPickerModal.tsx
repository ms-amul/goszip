'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Disc3, Link2, Music2, Play, Radio, Sparkles, X } from 'lucide-react';
import UserAvatar from '@/app/components/UserAvatar';
import {
  RADIO_LANGUAGE_OPTIONS,
  RADIO_MOOD_OPTIONS,
  type RadioLanguage,
  type RadioMood,
} from '@/lib/radioPlaylist';
import { parseYouTubeShare } from './types';

interface RadioAvatarUser {
  username: string;
  profileImage?: string;
  gender?: string;
}

interface RadioPickerModalProps {
  myUser?: RadioAvatarUser;
  partnerUser?: RadioAvatarUser;
  onStartCurated: (mood: RadioMood, language: RadioLanguage) => void;
  onStartCustom: (videoId: string | null, playlistId: string | null) => void;
  onClose: () => void;
}

const pfpAccentCache = new Map<string, string>();

function fallbackAccentForUser(user?: RadioAvatarUser, side: 'left' | 'right' = 'left'): string {
  if (user?.gender === 'female') return '#EC4899';
  if (user?.gender === 'male') return '#3B82F6';
  return side === 'left' ? '#6890D8' : '#E87545';
}

function extractPfpAccent(src: string): Promise<string | null> {
  if (!src || typeof window === 'undefined') return Promise.resolve(null);
  const cached = pfpAccentCache.get(src);
  if (cached) return Promise.resolve(cached);

  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 8;
        canvas.height = 8;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, 8, 8);
        const data = ctx.getImageData(0, 0, 8, 8).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          count += 1;
        }
        if (!count) {
          resolve(null);
          return;
        }
        const hex = `rgb(${Math.round(r / count)}, ${Math.round(g / count)}, ${Math.round(b / count)})`;
        pfpAccentCache.set(src, hex);
        resolve(hex);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export default function RadioPickerModal({
  myUser,
  partnerUser,
  onStartCurated,
  onStartCustom,
  onClose,
}: RadioPickerModalProps) {
  const [tab, setTab] = useState<'curated' | 'custom'>('curated');
  const [mood, setMood] = useState<RadioMood>('all');
  const [language, setLanguage] = useState<RadioLanguage>('hindi');
  const [customUrl, setCustomUrl] = useState('');
  const [customError, setCustomError] = useState('');
  const [myExtracted, setMyExtracted] = useState<string | null>(null);
  const [partnerExtracted, setPartnerExtracted] = useState<string | null>(null);

  const partnerName = partnerUser?.username;
  const mySrc = myUser?.profileImage || '';
  const partnerSrc = partnerUser?.profileImage || '';

  useEffect(() => {
    let active = true;
    if (!mySrc) return;
    void extractPfpAccent(mySrc).then(color => {
      if (active && color) setMyExtracted(color);
    });
    return () => {
      active = false;
    };
  }, [mySrc]);

  useEffect(() => {
    let active = true;
    if (!partnerSrc) return;
    void extractPfpAccent(partnerSrc).then(color => {
      if (active && color) setPartnerExtracted(color);
    });
    return () => {
      active = false;
    };
  }, [partnerSrc]);

  const myAccent = myExtracted || fallbackAccentForUser(myUser, 'left');
  const partnerAccent = partnerExtracted || fallbackAccentForUser(partnerUser, 'right');

  const parsedCustom = useMemo(() => {
    const trimmed = customUrl.trim();
    if (!trimmed) return { videoId: null, playlistId: null };
    return parseYouTubeShare(trimmed);
  }, [customUrl]);

  const hasValidCustom = Boolean(parsedCustom.videoId || parsedCustom.playlistId);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (tab === 'curated') {
      onStartCurated(mood, language);
      return;
    }
    if (!hasValidCustom) {
      setCustomError('Paste a valid YouTube video or playlist link.');
      return;
    }
    onStartCustom(parsedCustom.videoId, parsedCustom.playlistId);
  };

  return (
    <div
      className="profile-overlay fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-5"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="radio-picker-title"
        className="profile-panel ios-glass-panel relative w-full overflow-hidden rounded-t-3xl border border-[var(--glass-border-strong)] shadow-2xl sm:max-w-md sm:rounded-3xl"
      >
        {/* Zero-jitter CSS radial gradient mesh derived from both users' PFPs */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `radial-gradient(circle at 12% 10%, color-mix(in srgb, ${myAccent} 24%, transparent) 0%, transparent 56%), radial-gradient(circle at 88% 92%, color-mix(in srgb, ${partnerAccent} 24%, transparent) 0%, transparent 58%)`,
          }}
        />

        <header className="relative z-[1] flex items-center justify-between bg-transparent px-5 pb-2 pt-5">
          <div className="flex items-center gap-3">
            {myUser && partnerUser ? (
              <div className="flex shrink-0 items-center -space-x-2">
                <UserAvatar
                  username={myUser.username}
                  src={myUser.profileImage}
                  gender={myUser.gender}
                  size="sm"
                  className="ring-2 ring-[var(--surface-primary)]"
                />
                <UserAvatar
                  username={partnerUser.username}
                  src={partnerUser.profileImage}
                  gender={partnerUser.gender}
                  size="sm"
                  className="ring-2 ring-[var(--surface-primary)]"
                />
              </div>
            ) : (
              <span className="grid h-8 w-8 place-items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
                <Radio className="h-4 w-4" />
              </span>
            )}
            <div>
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-text)]">
                {partnerName ? `Synced with ${partnerName}` : 'Synced Audio'}
              </p>
              <h2 id="radio-picker-title" className="text-sm font-semibold text-[var(--text-primary)]">
                Start Radio
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close radio picker"
            className="grid h-7 w-7 place-items-center rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </header>

        {/* Pill Navigation */}
        <div className="relative z-[1] mt-3 px-5 pb-2">
          <div
            role="tablist"
            aria-label="Radio source"
            className="grid grid-cols-2 gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'curated'}
              onClick={() => setTab('curated')}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-colors ${
                tab === 'curated'
                  ? 'bg-[var(--cta-bg)] text-[var(--cta-text)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Curated Vibes</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'custom'}
              onClick={() => setTab('custom')}
              className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-colors ${
                tab === 'custom'
                  ? 'bg-[var(--cta-bg)] text-[var(--cta-text)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Your Playlist</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="relative z-[1] space-y-4 px-5 pb-5 pt-2">
          {tab === 'curated' ? (
            <>
              <div>
                <span className="mb-2 block text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
                  Mood
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {RADIO_MOOD_OPTIONS.map(opt => {
                    const active = mood === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setMood(opt.value)}
                        className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-transform active:scale-95 ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] shadow-sm'
                            : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:border-[var(--glass-border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mb-2 block text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
                  Language
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {RADIO_LANGUAGE_OPTIONS.map(opt => {
                    const active = language === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setLanguage(opt.value)}
                        className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-transform active:scale-95 ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] shadow-sm'
                            : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:border-[var(--glass-border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3.5 py-2 text-[11px] text-[var(--text-secondary)]">
                <span className="flex items-center gap-1.5">
                  <Disc3 className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                  <span>Audio-only · Auto-shuffled</span>
                </span>
                <span className="font-semibold text-[var(--accent-text)]">
                  Continuous ∞
                </span>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
                  YouTube playlist or video link
                </span>
                <input
                  type="url"
                  autoFocus
                  value={customUrl}
                  onChange={event => {
                    setCustomUrl(event.target.value);
                    if (customError) setCustomError('');
                  }}
                  placeholder="https://youtube.com/playlist?list=..."
                  className="gz-accent-ring h-10 w-full rounded-xl border border-[var(--glass-border-strong)] bg-[var(--surface-secondary)] px-3 text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] sm:text-xs"
                />
              </label>

              {hasValidCustom && (
                <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs">
                  <Music2 className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {parsedCustom.playlistId ? 'YouTube Playlist Ready' : 'YouTube Track Ready'}
                    </p>
                    <p className="truncate text-[10px] text-[var(--text-secondary)]">
                      Plays audio-only in sync with {partnerName || 'your chat'}
                    </p>
                  </div>
                </div>
              )}

              {customError && (
                <p role="alert" className="text-[11px] font-medium text-[var(--danger)]">
                  {customError}
                </p>
              )}
            </div>
          )}

          <button
            type="submit"
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[var(--cta-bg)] px-4 text-xs font-semibold text-[var(--cta-text)] shadow-md transition-transform active:scale-95"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{tab === 'curated' ? 'Shuffle & Play' : 'Play Playlist'}</span>
          </button>
        </form>
      </section>
    </div>
  );
}
