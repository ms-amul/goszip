'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link2, Music2, Play, Radio, Sparkles } from 'lucide-react';
import UserAvatar from '@/app/components/UserAvatar';
import GlassDrawer from './GlassDrawer';
import {
  getPlaylistsForContext,
  MUSIC_LANGUAGE_OPTIONS,
  MUSIC_MOOD_OPTIONS,
} from '@/lib/musicPlaylists';
import {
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
  onStartPlaylist?: (playlistId: string) => void;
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
  onStartPlaylist,
  onStartCustom,
  onClose,
}: RadioPickerModalProps) {
  const [tab, setTab] = useState<'curated' | 'custom'>('curated');
  const [mood, setMood] = useState<RadioMood>('all');
  const [language, setLanguage] = useState<RadioLanguage>('all');
  const [customUrl, setCustomUrl] = useState('');
  const [customError, setCustomError] = useState('');
  const [myExtracted, setMyExtracted] = useState<string | null>(null);
  const [partnerExtracted, setPartnerExtracted] = useState<string | null>(null);

  const allPersonalPlaylists = useMemo(() => getPlaylistsForContext('personal'), []);

  const availableMoods = useMemo(() => {
    const present = new Set<string>();
    for (const pl of allPersonalPlaylists) {
      for (const m of pl.moods) present.add(m.toLowerCase());
    }
    return MUSIC_MOOD_OPTIONS.filter(opt => present.has(opt.id.toLowerCase()));
  }, [allPersonalPlaylists]);

  const availableLanguages = useMemo(() => {
    const present = new Set<string>();
    for (const pl of allPersonalPlaylists) {
      for (const l of pl.language) present.add(l.toLowerCase());
    }
    return MUSIC_LANGUAGE_OPTIONS.filter(lang => present.has(lang.toLowerCase()));
  }, [allPersonalPlaylists]);

  const matchingPlaylists = useMemo(
    () =>
      allPersonalPlaylists.filter(pl => {
        if (mood !== 'all' && !pl.moods.some(m => m.toLowerCase() === mood)) return false;
        if (language !== 'all' && !pl.language.some(l => l.toLowerCase() === language)) return false;
        return true;
      }),
    [allPersonalPlaylists, language, mood]
  );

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

  const ambientBackground = `radial-gradient(circle at 12% 10%, color-mix(in srgb, ${myAccent} 24%, transparent) 0%, transparent 56%), radial-gradient(circle at 88% 92%, color-mix(in srgb, ${partnerAccent} 24%, transparent) 0%, transparent 58%)`;

  return (
    <GlassDrawer
      title="Start Radio"
      eyebrow={partnerName ? `Synced with ${partnerName}` : 'Synced Audio'}
      ariaLabel="Start Radio"
      ambientBackground={ambientBackground}
      leading={
        myUser && partnerUser ? (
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
        )
      }
      onClose={onClose}
    >
      {/* Pill Navigation */}
      <div className="pb-3">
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

        <form onSubmit={handleSubmit} className="space-y-3 pt-0.5">
          {tab === 'curated' ? (
            <>
              <div>
                <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
                  Mood
                </span>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    aria-pressed={mood === 'all'}
                    onClick={() => setMood('all')}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors active:scale-95 ${
                      mood === 'all'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    All
                  </button>
                  {availableMoods.map(opt => {
                    const active = mood === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setMood(opt.id as RadioMood)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors active:scale-95 ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
                  Language
                </span>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    aria-pressed={language === 'all'}
                    onClick={() => setLanguage('all')}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors active:scale-95 ${
                      language === 'all'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    All
                  </button>
                  {availableLanguages.map(lang => {
                    const val = lang.toLowerCase() as RadioLanguage;
                    const active = language === val;
                    return (
                      <button
                        key={lang}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setLanguage(val)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors active:scale-95 ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {lang}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
                    Playlists ({matchingPlaylists.length})
                  </span>
                </div>
                {matchingPlaylists.length === 0 ? (
                  <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 py-2.5 text-center text-[11px] text-[var(--text-secondary)]">
                    No playlists match those filters.
                  </div>
                ) : (
                  <div className="grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
                    {matchingPlaylists.map(pl => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          if (onStartPlaylist) onStartPlaylist(pl.id);
                          else onStartCurated(mood, language);
                        }}
                        className="group flex items-center justify-between gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 py-1.5 text-left transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] active:scale-[0.98]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
                            {pl.name}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] leading-tight text-[var(--text-secondary)]">
                            {pl.language[0]}
                          </p>
                        </div>
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--cta-bg)] text-[var(--cta-text)]">
                          <Play className="h-2.5 w-2.5 fill-current" />
                        </span>
                      </button>
                    ))}
                  </div>
                )}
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
      </GlassDrawer>
  );
}
