'use client';

import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import type { RadioTrack } from '@/lib/radioPlaylist';
import { getSyncNow } from '@/lib/syncClock';

export interface ChatRadioState {
  queue: RadioTrack[];
  index: number;
  playing: boolean;
  startedAt: number;
  pausedAtSec: number;
  hostUsername: string;
  updatedAt: number;
  playlistId?: string | null;
}

interface YtPlayerLike {
  loadVideoById?: (opts: { videoId: string; startSeconds?: number }) => void;
  loadPlaylist?: (opts: { list: string; listType: string; index?: number; startSeconds?: number }) => void;
  playVideo?: () => void;
  pauseVideo?: () => void;
  seekTo?: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume?: (volume: number) => void;
  mute?: () => void;
  unMute?: () => void;
  getPlayerState?: () => number;
  getCurrentTime?: () => number;
  getVideoData?: () => { video_id?: string; title?: string; author?: string };
  setPlaybackRate?: (suggestedRate: number) => void;
  destroy?: () => void;
}

interface ChatRadioBarProps {
  state: ChatRadioState;
  subtitle?: string;
  headless?: boolean;
  onEnded: () => void;
  onClose: () => void;
}

function getYouTubeConstructor():
  | (new (el: HTMLElement | string, opts: Record<string, unknown>) => YtPlayerLike)
  | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    YT?: { Player?: new (el: HTMLElement | string, opts: Record<string, unknown>) => YtPlayerLike };
  };
  return win.YT?.Player ?? null;
}

const ytMetaCache = new Map<string, { title: string; author: string }>();

function formatCompactSongMeta(rawTitle: string, rawAuthor: string, fallbackTitle: string, fallbackArtist: string) {
  const cleanedTitle = rawTitle.split('|')[0]?.trim() || rawTitle.trim() || fallbackTitle || 'Live Radio';
  const cleanedAuthor = rawAuthor.replace(/\s*-\s*Topic$/i, '').trim();
  const dashParts = cleanedTitle.split(' - ');
  if (dashParts.length === 2 && dashParts[0].trim().length <= 28 && !cleanedAuthor) {
    return { title: dashParts[1].trim(), artist: dashParts[0].trim() };
  }
  return {
    title: cleanedTitle,
    artist: cleanedAuthor || fallbackArtist,
  };
}

export default function ChatRadioBar({
  state,
  subtitle = 'Top Hits',
  headless = false,
  onEnded,
  onClose,
}: ChatRadioBarProps) {
  const [muted, setMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [liveVideoMeta, setLiveVideoMeta] = useState<{ videoId: string; title: string; author: string } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YtPlayerLike | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastKeyRef = useRef('');
  const stateRef = useRef(state);
  const mutedRef = useRef(muted);
  const onEndedRef = useRef(onEnded);
  const needsInitialSyncRef = useRef(true);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  const currentTrack = state.queue[state.index % Math.max(1, state.queue.length)] || null;
  const streamUrl = currentTrack?.streamUrl || '';

  // Native DOM <audio> engine for HTTPS live streams (supports true Android/iOS background & lock-screen play)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentTrack || !streamUrl) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      return;
    }

    if (audio.src !== streamUrl) {
      audio.src = streamUrl;
    }
    audio.volume = 0.85;
    audio.muted = mutedRef.current;

    let retried = false;
    let retryTimer: number | null = null;
    const handleCanPlay = () => {
      retried = false;
      setAutoplayBlocked(false);
    };
    const handleError = () => {
      if (!retried && stateRef.current.playing) {
        retried = true;
        retryTimer = window.setTimeout(() => {
          if (!stateRef.current.playing || !audioRef.current) return;
          audioRef.current.load();
          void audioRef.current.play().catch(() => onEndedRef.current());
        }, 1500);
        return;
      }
      onEndedRef.current();
    };
    audio.addEventListener('playing', handleCanPlay);
    audio.addEventListener('error', handleError);

    if (state.playing) {
      void audio.play().catch(() => {
        setAutoplayBlocked(true);
      });
    } else {
      audio.pause();
    }

    return () => {
      if (retryTimer) window.clearTimeout(retryTimer);
      audio.removeEventListener('playing', handleCanPlay);
      audio.removeEventListener('error', handleError);
    };
  }, [currentTrack, state.playing, streamUrl]);

  // YouTube IFrame Audio Engine (in-viewport 1x1 so browser never throttles audio)
  useEffect(() => {
    if (!currentTrack || streamUrl || !containerRef.current) return;
    let cancelled = false;
    let blockCheckTimer: number | null = null;

    const ensureYtScript = () =>
      new Promise<void>(resolve => {
        if (getYouTubeConstructor()) {
          resolve();
          return;
        }
        const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
        if (!existing) {
          const tag = document.createElement('script');
          tag.src = 'https://www.youtube.com/iframe_api';
          document.head.appendChild(tag);
        }
        const check = window.setInterval(() => {
          if (getYouTubeConstructor() || cancelled) {
            window.clearInterval(check);
            resolve();
          }
        }, 120);
      });

    const syncPlayer = async () => {
      await ensureYtScript();
      if (cancelled || !containerRef.current) return;
      const YTPlayer = getYouTubeConstructor();
      if (!YTPlayer) return;

      const seekSec = state.playing
        ? Math.max(0, (getSyncNow() - state.startedAt) / 1000)
        : state.pausedAtSec || 0;
      const playlistId = state.playlistId || '';
      const applyKey = `${playlistId}:${currentTrack.videoId}:${state.playing ? '1' : '0'}:${state.updatedAt}`;

      if (!playerRef.current) {
        const hostEl = document.createElement('div');
        containerRef.current.innerHTML = '';
        containerRef.current.appendChild(hostEl);
        playerRef.current = new YTPlayer(hostEl, {
          height: '2',
          width: '2',
          ...(playlistId ? {} : { videoId: currentTrack.videoId }),
          playerVars: {
            autoplay: state.playing ? 1 : 0,
            controls: 0,
            playsinline: 1,
            rel: 0,
            ...(typeof window !== 'undefined' ? { origin: window.location.origin } : {}),
            ...(playlistId ? { listType: 'playlist', list: playlistId, loop: 1 } : { start: Math.floor(seekSec) }),
          },
          events: {
            onReady: (ev: { target: YtPlayerLike }) => {
              ev.target.setVolume?.(85);
              if (mutedRef.current) ev.target.mute?.();
              else ev.target.unMute?.();
              if (stateRef.current.playing) {
                const waitMs = stateRef.current.startedAt - getSyncNow();
                if (waitMs > 40) {
                  ev.target.seekTo?.(0, true);
                  ev.target.pauseVideo?.();
                  window.setTimeout(() => {
                    if (stateRef.current.playing) ev.target.playVideo?.();
                  }, Math.min(waitMs, 2000));
                } else {
                  ev.target.seekTo?.(Math.max(0, -waitMs / 1000), true);
                  ev.target.playVideo?.();
                }
                blockCheckTimer = window.setTimeout(() => {
                  const st = ev.target.getPlayerState?.();
                  if (st !== 1 && st !== 3 && stateRef.current.playing) {
                    setAutoplayBlocked(true);
                  }
                }, 2200);
              }
            },
            onStateChange: (ev: { data: number; target: YtPlayerLike }) => {
              if (ev.data === 0) onEndedRef.current();
              if (ev.data === 1 || ev.data === 3 || ev.data === 5) {
                const readMeta = () => {
                  const vData = ev.target.getVideoData?.();
                  if (!vData?.video_id) return;
                  const vid = vData.video_id;
                  const cached = ytMetaCache.get(vid);
                  const title = vData.title || cached?.title || '';
                  const author = vData.author || cached?.author || '';
                  setLiveVideoMeta({ videoId: vid, title, author });
                  if ((!title || !author) && typeof window !== 'undefined') {
                    void fetch(
                      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${vid}`)}&format=json`
                    )
                      .then(r => (r.ok ? r.json() : null))
                      .then((oe: { title?: string; author_name?: string } | null) => {
                        if (!oe?.title) return;
                        const resolved = {
                          title: oe.title,
                          author: oe.author_name || '',
                        };
                        ytMetaCache.set(vid, resolved);
                        setLiveVideoMeta(curr =>
                          curr && curr.videoId !== vid ? curr : { videoId: vid, ...resolved }
                        );
                      })
                      .catch(() => {});
                  }
                };
                readMeta();
                if (ev.data === 1) {
                  window.setTimeout(readMeta, 600);
                }
              }
              if (ev.data === 1) {
                setAutoplayBlocked(false);
                if (!needsInitialSyncRef.current) return;
                needsInitialSyncRef.current = false;
                // Single startup phase lock after initial buffer (never re-triggers on subsequent PLAYING events)
                window.setTimeout(() => {
                  const st = stateRef.current;
                  if (!st.playing || st.playlistId || !playerRef.current) return;
                  const expectedSec = Math.max(0, (getSyncNow() - st.startedAt) / 1000);
                  const actualSec = ev.target.getCurrentTime?.();
                  if (typeof actualSec === 'number' && Math.abs(actualSec - expectedSec) > 0.75) {
                    ev.target.seekTo?.(expectedSec + 0.15, true);
                  }
                }, 300);
              }
            },
            onError: () => {
              onEndedRef.current();
            },
          },
        });
        lastKeyRef.current = applyKey;
        return;
      }

      if (lastKeyRef.current !== applyKey) {
        lastKeyRef.current = applyKey;
        needsInitialSyncRef.current = true;
        if (state.playing) {
          if (mutedRef.current) playerRef.current.mute?.();
          else playerRef.current.unMute?.();
          playerRef.current.setVolume?.(85);
          if (playlistId && playerRef.current.loadPlaylist) {
            playerRef.current.loadPlaylist({ list: playlistId, listType: 'playlist', startSeconds: Math.floor(seekSec) });
          } else {
            playerRef.current.loadVideoById?.({
              videoId: currentTrack.videoId,
              startSeconds: Math.floor(seekSec),
            });
          }
          playerRef.current.playVideo?.();
        } else {
          playerRef.current.pauseVideo?.();
        }
      }
    };

    void syncPlayer();
    return () => {
      cancelled = true;
      if (blockCheckTimer) window.clearTimeout(blockCheckTimer);
    };
  }, [currentTrack, state.pausedAtSec, state.playing, state.playlistId, state.startedAt, state.updatedAt, streamUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      playerRef.current?.destroy?.();
      playerRef.current = null;
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
      }
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = muted;
    }
    if (!playerRef.current) return;
    if (muted) playerRef.current.mute?.();
    else playerRef.current.unMute?.();
  }, [muted]);

  const displayVideoId = (!streamUrl && liveVideoMeta?.videoId) || currentTrack?.videoId || '';
  const compactMeta = formatCompactSongMeta(
    !streamUrl && liveVideoMeta?.title ? liveVideoMeta.title : '',
    !streamUrl && liveVideoMeta?.author ? liveVideoMeta.author : '',
    currentTrack?.title || '',
    currentTrack?.artist || ''
  );
  const displayTitle = compactMeta.title;
  const displayArtist = compactMeta.artist;

  useEffect(() => {
    if (!currentTrack) return;
    const tick = () => {
      const pos = state.playing
        ? Math.max(0, (getSyncNow() - state.startedAt) / 1000)
        : state.pausedAtSec;
      setElapsedSec(Math.min(currentTrack.durationSec, pos));
    };
    const initTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 1000);

    // Re-sync & resume playback immediately when returning from another tab or phone homescreen
    const resyncOnReturn = () => {
      if (document.visibilityState === 'hidden') return;
      const st = stateRef.current;
      const track = st.queue[st.index % Math.max(1, st.queue.length)];
      if (!track) return;
      const liveSec = st.playing
        ? Math.max(0, (getSyncNow() - st.startedAt) / 1000)
        : st.pausedAtSec || 0;
      setElapsedSec(Math.min(track.durationSec, liveSec));
      if (!st.playing) return;
      if (!st.playlistId && track.durationSec > 0 && liveSec >= track.durationSec) {
        onEndedRef.current();
        return;
      }
      if (audioRef.current) {
        if (mutedRef.current) audioRef.current.muted = true;
        void audioRef.current.play().catch(() => setAutoplayBlocked(true));
        return;
      }
      if (playerRef.current) {
        if (!st.playlistId) {
          const actual = playerRef.current.getCurrentTime?.();
          if (typeof actual !== 'number' || Math.abs(actual - liveSec) > 1.2) {
            playerRef.current.seekTo?.(liveSec, true);
          }
        }
        if (playerRef.current.getPlayerState?.() !== 1) {
          playerRef.current.playVideo?.();
        }
      }
    };

    // Only correct genuine drift (> 1.8s) every 8s so normal playback never stutters or cuts
    const driftTimer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      const st = stateRef.current;
      if (!st.playing || st.playlistId || !playerRef.current) return;
      const pState = playerRef.current.getPlayerState?.();
      if (pState !== 1) return;
      const liveSec = Math.max(0, (getSyncNow() - st.startedAt) / 1000);
      const actual = playerRef.current.getCurrentTime?.();
      if (typeof actual === 'number' && Math.abs(actual - liveSec) > 1.8) {
        playerRef.current.seekTo?.(liveSec + 0.15, true);
      }
    }, 8000);

    document.addEventListener('visibilitychange', resyncOnReturn);
    window.addEventListener('pageshow', resyncOnReturn);

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = state.playing ? 'playing' : 'paused';
        navigator.mediaSession.metadata = new MediaMetadata({
          title: displayTitle,
          artist: displayArtist,
          album: 'GosZip Radio',
          artwork: [
            {
              src: `https://i.ytimg.com/vi/${displayVideoId}/hqdefault.jpg`,
              sizes: '480x360',
              type: 'image/jpeg',
            },
          ],
        });
        navigator.mediaSession.setActionHandler('play', () => resyncOnReturn());
        navigator.mediaSession.setActionHandler('pause', () => {
          audioRef.current?.pause();
          playerRef.current?.pauseVideo?.();
        });
        navigator.mediaSession.setActionHandler('nexttrack', () => onEndedRef.current());
      } catch {
        // Ignore unsupported MediaSession
      }
    }

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
      window.clearInterval(driftTimer);
      document.removeEventListener('visibilitychange', resyncOnReturn);
      window.removeEventListener('pageshow', resyncOnReturn);
    };
  }, [currentTrack, displayArtist, displayTitle, displayVideoId, state.pausedAtSec, state.playing, state.startedAt]);

  if (!currentTrack) return null;
  const pct =
    currentTrack.durationSec > 0
      ? Math.min(100, Math.round((elapsedSec / currentTrack.durationSec) * 100))
      : 100;

  const displayElapsed = `${Math.floor(elapsedSec / 60)}:${String(Math.floor(elapsedSec % 60)).padStart(2, '0')}`;

  return (
    <div className={headless ? 'pointer-events-none fixed bottom-0 right-0 z-[1] h-[2px] w-[2px] overflow-hidden opacity-[0.01]' : 'mb-2'}>
      <audio ref={audioRef} playsInline preload="auto" aria-hidden="true" className="hidden" />
      <div
        ref={containerRef}
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 right-0 z-[1] h-[2px] w-[2px] overflow-hidden opacity-[0.01]"
      />
      {!headless && (
        <div className="radio-bar-shell ios-glass-tile relative mx-auto max-w-md overflow-hidden rounded-2xl border border-[var(--accent-border)] bg-[var(--surface-primary)] px-2.5 py-2 shadow-lg">
          <div className="flex items-center gap-2.5">
            <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-[var(--glass-border)] bg-[var(--surface-secondary)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={displayVideoId}
                src={`https://i.ytimg.com/vi/${displayVideoId}/hqdefault.jpg`}
                alt={displayTitle}
                loading="eager"
                decoding="async"
                className="h-full w-full object-cover"
              />
              {state.playing && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-1 right-1 h-2 w-2 rounded-full bg-[var(--success)] ring-2 ring-[var(--surface-primary)]"
                />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold leading-tight text-[var(--text-primary)]">
                {displayTitle}
              </p>
              <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] leading-tight text-[var(--text-secondary)]">
                <span className="truncate">{displayArtist}</span>
                <span aria-hidden="true" className="opacity-45">·</span>
                <span className="shrink-0 font-medium tabular-nums text-[var(--accent-text)]">
                  {currentTrack.durationSec > 0 ? displayElapsed : subtitle}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {autoplayBlocked && (
                <button
                  type="button"
                  onClick={() => {
                    if (audioRef.current) {
                      audioRef.current.muted = false;
                      void audioRef.current.play().then(() => setAutoplayBlocked(false)).catch(() => {});
                    }
                    playerRef.current?.unMute?.();
                    playerRef.current?.setVolume?.(85);
                    playerRef.current?.playVideo?.();
                    setAutoplayBlocked(false);
                  }}
                  className="animate-pulse rounded-full bg-[var(--cta-bg)] px-2.5 py-1 text-[10px] font-semibold text-[var(--cta-text)] shadow-sm"
                >
                  Tap Audio
                </button>
              )}
              <button
                type="button"
                onClick={() => setMuted(m => !m)}
                aria-label={muted ? 'Unmute radio' : 'Mute radio'}
                title={muted ? 'Unmute' : 'Mute'}
                className="grid h-7 w-7 place-items-center rounded-xl border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-primary)] transition-colors hover:bg-[var(--accent-soft)]"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close radio"
                title="Stop radio"
                className="grid h-7 w-7 place-items-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--danger)]/15 hover:text-[var(--danger)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-[var(--surface-secondary)]">
            <div
              className="h-full bg-[var(--accent)] transition-[width] duration-1000 ease-linear"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
