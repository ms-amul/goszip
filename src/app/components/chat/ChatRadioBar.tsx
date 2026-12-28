'use client';

import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import type { RadioTrack } from '@/lib/radioPlaylist';

export interface ChatRadioState {
  queue: RadioTrack[];
  index: number;
  playing: boolean;
  startedAt: number;
  pausedAtSec: number;
  hostUsername: string;
  updatedAt: number;
}

interface YtPlayerLike {
  loadVideoById?: (opts: { videoId: string; startSeconds?: number }) => void;
  playVideo?: () => void;
  pauseVideo?: () => void;
  seekTo?: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume?: (volume: number) => void;
  mute?: () => void;
  unMute?: () => void;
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

export default function ChatRadioBar({
  state,
  subtitle = 'Top Bollywood',
  headless = false,
  onEnded,
  onClose,
}: ChatRadioBarProps) {
  const [muted, setMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YtPlayerLike | null>(null);
  const lastKeyRef = useRef('');
  const stateRef = useRef(state);
  const onEndedRef = useRef(onEnded);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  const currentTrack = state.queue[state.index % Math.max(1, state.queue.length)] || null;

  useEffect(() => {
    if (!currentTrack || !containerRef.current) return;
    let cancelled = false;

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
        ? Math.max(0, (Date.now() - state.startedAt) / 1000)
        : state.pausedAtSec || 0;
      const applyKey = `${currentTrack.videoId}:${state.playing ? '1' : '0'}:${state.updatedAt}`;

      if (!playerRef.current) {
        const hostEl = document.createElement('div');
        containerRef.current.innerHTML = '';
        containerRef.current.appendChild(hostEl);
        playerRef.current = new YTPlayer(hostEl, {
          height: '1',
          width: '1',
          videoId: currentTrack.videoId,
          playerVars: {
            autoplay: state.playing ? 1 : 0,
            controls: 0,
            playsinline: 1,
            rel: 0,
            start: Math.floor(seekSec),
          },
          events: {
            onReady: (ev: { target: YtPlayerLike }) => {
              ev.target.setVolume?.(80);
              if (muted) ev.target.mute?.();
              if (stateRef.current.playing) {
                ev.target.seekTo?.(seekSec, true);
                ev.target.playVideo?.();
              }
            },
            onStateChange: (ev: { data: number }) => {
              if (ev.data === 0) onEndedRef.current();
              if (ev.data === 1) setAutoplayBlocked(false);
            },
          },
        });
        lastKeyRef.current = applyKey;
        return;
      }

      if (lastKeyRef.current !== applyKey) {
        lastKeyRef.current = applyKey;
        if (state.playing) {
          playerRef.current.loadVideoById?.({
            videoId: currentTrack.videoId,
            startSeconds: Math.floor(seekSec),
          });
          playerRef.current.playVideo?.();
        } else {
          playerRef.current.pauseVideo?.();
        }
      }
    };

    void syncPlayer();
    return () => {
      cancelled = true;
    };
  }, [currentTrack, muted, state.pausedAtSec, state.playing, state.startedAt, state.updatedAt]);

  useEffect(() => {
    return () => {
      playerRef.current?.destroy?.();
      playerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!playerRef.current) return;
    if (muted) playerRef.current.mute?.();
    else playerRef.current.unMute?.();
  }, [muted]);

  useEffect(() => {
    if (!currentTrack) return;
    const tick = () => {
      const pos = state.playing
        ? Math.max(0, (Date.now() - state.startedAt) / 1000)
        : state.pausedAtSec;
      setElapsedSec(Math.min(currentTrack.durationSec, pos));
    };
    const initTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 1000);

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: 'GosZip Bollywood Radio',
          artwork: [
            {
              src: `https://i.ytimg.com/vi/${currentTrack.videoId}/hqdefault.jpg`,
              sizes: '480x360',
              type: 'image/jpeg',
            },
          ],
        });
        navigator.mediaSession.setActionHandler('nexttrack', () => onEndedRef.current());
      } catch {
        // Ignore unsupported MediaSession
      }
    }

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, [currentTrack, state.pausedAtSec, state.playing, state.startedAt]);

  if (!currentTrack) return null;
  const pct = Math.min(100, Math.round((elapsedSec / Math.max(1, currentTrack.durationSec)) * 100));

  return (
    <div className={headless ? 'pointer-events-none fixed -left-[9999px] -top-[9999px] h-px w-px overflow-hidden opacity-0' : 'mb-1.5'}>
      <div
        ref={containerRef}
        aria-hidden="true"
        className="pointer-events-none fixed -left-[9999px] -top-[9999px] h-px w-px overflow-hidden opacity-0"
      />
      {!headless && (
        <div className="ios-glass-tile relative mx-auto max-w-md overflow-hidden rounded-full border border-[var(--accent-border)] py-1 pl-1.5 pr-2 shadow-md">
          <div className="flex items-center gap-2">
            {/* Compact spinning vinyl disc */}
            <div
              className={`relative h-7 w-7 shrink-0 overflow-hidden rounded-full border border-[var(--accent-border)] shadow-sm will-change-transform ${
                state.playing ? 'animate-[spin_9s_linear_infinite]' : ''
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`https://i.ytimg.com/vi/${currentTrack.videoId}/hqdefault.jpg`}
                alt={currentTrack.title}
                className="h-full w-full object-cover"
              />
              <span className="absolute inset-0 m-auto h-2 w-2 rounded-full border border-white/70 bg-[var(--surface-primary)]" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="flex h-2.5 items-end gap-[2px]" aria-hidden="true">
                  {[7, 10, 5].map((h, i) => (
                    <span
                      key={i}
                      className={`w-[2px] rounded-full bg-[var(--accent)] ${
                        state.playing ? 'animate-pulse' : 'opacity-40'
                      }`}
                      style={{
                        height: state.playing ? `${h}px` : '3px',
                        animationDelay: `${i * 150}ms`,
                      }}
                    />
                  ))}
                </span>
                <p className="truncate text-[11px] font-semibold leading-tight text-[var(--text-primary)]">
                  {currentTrack.title}
                </p>
              </div>
              <p className="truncate text-[9px] leading-tight text-[var(--text-secondary)]">
                {currentTrack.artist} · {subtitle}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {autoplayBlocked && (
                <button
                  type="button"
                  onClick={() => {
                    playerRef.current?.unMute?.();
                    playerRef.current?.playVideo?.();
                    setAutoplayBlocked(false);
                  }}
                  className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[9px] font-semibold text-[var(--accent-text)]"
                >
                  Unmute
                </button>
              )}
              <button
                type="button"
                onClick={() => setMuted(m => !m)}
                aria-label={muted ? 'Unmute radio' : 'Mute radio'}
                title={muted ? 'Unmute' : 'Mute'}
                className="grid h-6 w-6 place-items-center rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-primary)] transition-colors hover:bg-[var(--accent-soft)]"
              >
                {muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close radio"
                title="Stop radio"
                className="grid h-6 w-6 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--danger)]/15 hover:text-[var(--danger)]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
          <div className="pointer-events-none absolute inset-x-3 bottom-0 h-[1.5px] overflow-hidden rounded-full bg-[var(--surface-secondary)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-1000 ease-linear"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
