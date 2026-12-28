'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link2, Music2, Play, Radio, Sparkles, X } from 'lucide-react';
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

const RECENT_PLAYLISTS_KEY = 'goszip-recent-radio-playlists-v1';
const MAX_RECENT_PLAYLISTS = 6;

interface RecentRadioPlaylist {
  key: string;
  url: string;
  label: string;
  videoId: string | null;
  playlistId: string | null;
}

function readRecentPlaylists(): RecentRadioPlaylist[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_PLAYLISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentRadioPlaylist =>
          Boolean(item && typeof item.key === 'string' && typeof item.url === 'string' && (item.videoId || item.playlistId))
      )
      .slice(0, MAX_RECENT_PLAYLISTS);
  } catch {
    return [];
  }
}

function writeRecentPlaylists(items: RecentRadioPlaylist[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RECENT_PLAYLISTS_KEY, JSON.stringify(items.slice(0, MAX_RECENT_PLAYLISTS)));
  } catch {
    // Ignore storage quota errors
  }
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
  const allPersonalPlaylists = useMemo(() => getPlaylistsForContext('personal'), []);

  const availableLanguages = useMemo(() => {
    const present = new Set<string>();
    for (const pl of allPersonalPlaylists) {
      for (const l of pl.language) present.add(l.toLowerCase());
    }
    return MUSIC_LANGUAGE_OPTIONS.filter(lang => present.has(lang.toLowerCase()));
  }, [allPersonalPlaylists]);

  const defaultLang = (availableLanguages[0]?.toLowerCase() || 'hindi') as RadioLanguage;
  const [tab, setTab] = useState<'curated' | 'custom'>('curated');
  const [mood, setMood] = useState<RadioMood>('all');
  const [language, setLanguage] = useState<RadioLanguage>(defaultLang);
  const [curatedError, setCuratedError] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customError, setCustomError] = useState('');
  const [recentPlaylists, setRecentPlaylists] = useState<RecentRadioPlaylist[]>(() => readRecentPlaylists());
  const [myExtracted, setMyExtracted] = useState<string | null>(null);
  const [partnerExtracted, setPartnerExtracted] = useState<string | null>(null);

  const playlistsForLanguage = useMemo(
    () =>
      allPersonalPlaylists.filter(pl =>
        pl.language.some(l => l.toLowerCase() === language)
      ),
    [allPersonalPlaylists, language]
  );

  const availableMoods = useMemo(() => {
    const present = new Set<string>();
    for (const pl of playlistsForLanguage) {
      for (const m of pl.moods) present.add(m.toLowerCase());
    }
    return MUSIC_MOOD_OPTIONS.filter(opt => present.has(opt.id.toLowerCase()));
  }, [playlistsForLanguage]);

  const matchingCount = useMemo(
    () =>
      playlistsForLanguage.filter(
        pl => mood === 'all' || pl.moods.some(m => m.toLowerCase() === mood)
      ).length,
    [mood, playlistsForLanguage]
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

  const saveRecentCustom = (url: string, videoId: string | null, playlistId: string | null) => {
    const key = playlistId ? `pl:${playlistId}` : `vid:${videoId}`;
    const fallbackLabel = playlistId ? `YouTube Playlist · ${playlistId.slice(0, 8)}…` : `YouTube Track · ${videoId}`;
    const nextItem: RecentRadioPlaylist = {
      key,
      url,
      label: fallbackLabel,
      videoId,
      playlistId,
    };
    setRecentPlaylists(prev => {
      const updated = [nextItem, ...prev.filter(item => item.key !== key)].slice(0, MAX_RECENT_PLAYLISTS);
      writeRecentPlaylists(updated);
      return updated;
    });
    const oembedUrl = playlistId
      ? `https://www.youtube.com/playlist?list=${playlistId}`
      : `https://www.youtube.com/watch?v=${videoId}`;
    void fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(oembedUrl)}&format=json`)
      .then(r => (r.ok ? r.json() : null))
      .then((data: { title?: string } | null) => {
        if (!data?.title) return;
        setRecentPlaylists(prev => {
          const updated = prev.map(item => (item.key === key ? { ...item, label: data.title || item.label } : item));
          writeRecentPlaylists(updated);
          return updated;
        });
      })
      .catch(() => {});
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (tab === 'curated') {
      if (!language || language === 'all') {
        setCuratedError('Select at least one language.');
        return;
      }
      setCuratedError('');
      onStartCurated(mood, language);
      return;
    }
    if (!hasValidCustom) {
      setCustomError('Paste a valid YouTube video or playlist link.');
      return;
    }
    saveRecentCustom(customUrl.trim(), parsedCustom.videoId, parsedCustom.playlistId);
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
                  {availableLanguages.map(lang => {
                    const val = lang.toLowerCase() as RadioLanguage;
                    const active = language === val;
                    return (
                      <button
                        key={lang}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setLanguage(val);
                          setCuratedError('');
                          if (mood !== 'all') {
                            const validForLang = allPersonalPlaylists.some(
                              pl =>
                                pl.language.some(l => l.toLowerCase() === val) &&
                                pl.moods.some(m => m.toLowerCase() === mood)
                            );
                            if (!validForLang) setMood('all');
                          }
                        }}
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

              {curatedError && (
                <p role="alert" className="text-[11px] font-medium text-[var(--danger)]">
                  {curatedError}
                </p>
              )}

              <p className="text-[10.5px] text-[var(--text-secondary)]">
                Shuffles across {matchingCount} {language.charAt(0).toUpperCase() + language.slice(1)}{mood !== 'all' ? ` · ${mood}` : ''} playlist{matchingCount === 1 ? '' : 's'}
              </p>
            </>
          ) : (
            <div className="space-y-2.5">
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
                  className="gz-accent-ring h-9 w-full rounded-xl border border-[var(--glass-border-strong)] bg-[var(--surface-secondary)] px-3 text-base text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] sm:text-xs"
                />
              </label>

              {hasValidCustom && (
                <div className="flex items-center gap-2 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2 text-xs">
                  <Music2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />
                  <p className="truncate font-semibold text-[var(--text-primary)]">
                    {parsedCustom.playlistId ? 'YouTube Playlist Ready' : 'YouTube Track Ready'}
                  </p>
                </div>
              )}

              {customError && (
                <p role="alert" className="text-[11px] font-medium text-[var(--danger)]">
                  {customError}
                </p>
              )}

              {recentPlaylists.length > 0 && (
                <div>
                  <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
                    Recent Playlists
                  </span>
                  <div className="grid max-h-36 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
                    {recentPlaylists.map(item => (
                      <div
                        key={item.key}
                        className="flex items-center gap-1 rounded-xl border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2 py-1.5 transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            saveRecentCustom(item.url, item.videoId, item.playlistId);
                            onStartCustom(item.videoId, item.playlistId);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--cta-bg)] text-[var(--cta-text)]">
                            <Play className="h-2.5 w-2.5 fill-current" />
                          </span>
                          <span className="truncate text-[11px] font-semibold text-[var(--text-primary)]">
                            {item.label}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${item.label}`}
                          onClick={() => {
                            setRecentPlaylists(prev => {
                              const next = prev.filter(r => r.key !== item.key);
                              writeRecentPlaylists(next);
                              return next;
                            });
                          }}
                          className="grid h-5 w-5 shrink-0 place-items-center rounded-md text-[var(--text-muted)] hover:text-[var(--danger)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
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
