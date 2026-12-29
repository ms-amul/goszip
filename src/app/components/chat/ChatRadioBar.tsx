'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
  getPlaylistIndex?: () => number;
  setShuffle?: (shufflePlaylist: boolean) => void;
  playVideoAt?: (index: number) => void;
  getVideoData?: () => { video_id?: string; title?: string; author?: string };
  setPlaybackRate?: (suggestedRate: number) => void;
  destroy?: () => void;
}

interface ChatRadioBarProps {
  state: ChatRadioState;
  subtitle?: string;
  headless?: boolean;
  uiOnly?: boolean;
  merged?: boolean;
  showSpeaker?: boolean;
  listening?: boolean;
  onToggleListening?: () => void;
  liveTitle?: string;
  onLiveTitleChange?: (title: string) => void;
  autoplayBlocked?: boolean;
  onAutoplayBlockedChange?: (blocked: boolean) => void;
  onTapAudio?: () => void;
  tapAudioSeq?: number;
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
  headless = false,
  uiOnly = false,
  merged = false,
  showSpeaker = false,
  listening: controlledListening,
  onToggleListening,
  liveTitle,
  onLiveTitleChange,
  autoplayBlocked: controlledAutoplayBlocked,
  onAutoplayBlockedChange,
  onTapAudio,
  tapAudioSeq = 0,
  onEnded,
  onClose,
}: ChatRadioBarProps) {
  const [internalListening, setInternalListening] = useState(true);
  const listening = controlledListening !== undefined ? controlledListening : internalListening;
  const [elapsedSec, setElapsedSec] = useState(0);
  const [internalAutoplayBlocked, setInternalAutoplayBlocked] = useState(false);
  const autoplayBlocked = controlledAutoplayBlocked !== undefined ? controlledAutoplayBlocked : internalAutoplayBlocked;
  const onAutoplayBlockedChangeRef = useRef(onAutoplayBlockedChange);
  useEffect(() => {
    onAutoplayBlockedChangeRef.current = onAutoplayBlockedChange;
  }, [onAutoplayBlockedChange]);
  const updateAutoplayBlocked = useCallback((blocked: boolean) => {
    setInternalAutoplayBlocked(blocked);
    onAutoplayBlockedChangeRef.current?.(blocked);
  }, []);
  const [liveVideoMeta, setLiveVideoMeta] = useState<{ videoId: string; title: string; author: string } | null>(null);
  const [liveStreamMeta, setLiveStreamMeta] = useState<{ streamUrl: string; title: string; artist: string } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YtPlayerLike | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastKeyRef = useRef('');
  const stateRef = useRef(state);
  const onEndedRef = useRef(onEnded);
  const needsInitialSyncRef = useRef(true);
  const prevListeningRef = useRef(listening);
  const elapsedSecRef = useRef(elapsedSec);
  const liveVideoIdRef = useRef<string | undefined>(undefined);
  const settledPlaylistVidRef = useRef<{ key: string; videoId: string } | null>(null);
  const resumeSnapshotRef = useRef<{
    updatedAt: number;
    videoId?: string;
    playlistIndex?: number;
    timeSec: number;
    mutedAtMs: number;
  } | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  useEffect(() => {
    elapsedSecRef.current = elapsedSec;
  }, [elapsedSec]);

  useEffect(() => {
    liveVideoIdRef.current = liveVideoMeta?.videoId;
  }, [liveVideoMeta]);

  const currentTrack = state.queue[state.index % Math.max(1, state.queue.length)] || null;
  const streamUrl = currentTrack?.streamUrl || '';

  // Snapshot position before destroying player when listening switches true -> false
  useEffect(() => {
    const wasListening = prevListeningRef.current;
    prevListeningRef.current = listening;
    if (uiOnly) return;
    if (wasListening && !listening) {
      const vData = playerRef.current?.getVideoData?.();
      const pIdx = playerRef.current?.getPlaylistIndex?.();
      const curTime = playerRef.current?.getCurrentTime?.();
      resumeSnapshotRef.current = {
        updatedAt: stateRef.current.updatedAt,
        videoId: vData?.video_id || liveVideoIdRef.current,
        playlistIndex: typeof pIdx === 'number' && pIdx >= 0 ? pIdx : currentTrack?.playlistIndex,
        timeSec: typeof curTime === 'number' && Number.isFinite(curTime) ? curTime : elapsedSecRef.current,
        mutedAtMs: Date.now(),
      };
    } else if (!wasListening && listening) {
      needsInitialSyncRef.current = true;
    }
  }, [currentTrack?.playlistIndex, listening, uiOnly]);

  // Fetch live Now-Playing song title for AzuraCast FM streams (Mixify & AP9FM)
  useEffect(() => {
    if (uiOnly || !streamUrl || !listening || !state.playing) return;
    const mixifyMatch = streamUrl.match(/^https:\/\/server\.mixify\.in\/listen\/([^/]+)\//i);
    const isAp9Fm = /^https:\/\/stream\.ap9fm\.in\//i.test(streamUrl);
    if (!mixifyMatch?.[1] && !isAp9Fm) return;

    const endpoint = mixifyMatch?.[1]
      ? `https://server.mixify.in/api/nowplaying/${encodeURIComponent(mixifyMatch[1])}`
      : 'https://stream.ap9fm.in/api/nowplaying';

    let cancelled = false;
    let timer: number | null = null;

    const pollNowPlaying = () => {
      void fetch(endpoint)
        .then(r => (r.ok ? r.json() : null))
        .then((raw: unknown) => {
          if (cancelled || !raw) return;
          const entry = (Array.isArray(raw) ? raw[0] : raw) as {
            now_playing?: { remaining?: number; song?: { title?: string; artist?: string } };
          } | null;
          const song = entry?.now_playing?.song;
          if (song?.title) {
            setLiveStreamMeta({
              streamUrl,
              title: song.title,
              artist: song.artist || '',
            });
          }
          const remainingSec = typeof entry?.now_playing?.remaining === 'number' ? entry.now_playing.remaining : 20;
          const nextMs = Math.min(Math.max((remainingSec + 2) * 1000, 8000), 30000);
          timer = window.setTimeout(pollNowPlaying, nextMs);
        })
        .catch(() => {
          if (!cancelled) {
            timer = window.setTimeout(pollNowPlaying, 20000);
          }
        });
    };

    pollNowPlaying();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [listening, state.playing, streamUrl, uiOnly]);

  // Native DOM <audio> engine for HTTPS live streams (supports true Android/iOS background & lock-screen play)
  useEffect(() => {
    if (uiOnly) return;
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentTrack || !streamUrl || !listening) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      return;
    }

    if (audio.src !== streamUrl) {
      audio.src = streamUrl;
      audio.load();
    }
    audio.volume = 0.85;
    audio.muted = false;

    let retried = false;
    let retryTimer: number | null = null;
    const handleCanPlay = () => {
      retried = false;
      updateAutoplayBlocked(false);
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
        updateAutoplayBlocked(true);
      });
    } else {
      audio.pause();
    }

    return () => {
      if (retryTimer) window.clearTimeout(retryTimer);
      audio.removeEventListener('playing', handleCanPlay);
      audio.removeEventListener('error', handleError);
    };
  }, [currentTrack, listening, state.playing, streamUrl, uiOnly, updateAutoplayBlocked]);

  // Trigger playback when Tap Audio is clicked from a decoupled uiOnly bar
  useEffect(() => {
    if (uiOnly || tapAudioSeq <= 0 || !listening) return;
    if (audioRef.current && streamUrl) {
      audioRef.current.muted = false;
      audioRef.current.volume = 0.85;
      void audioRef.current.play().then(() => updateAutoplayBlocked(false)).catch(() => {});
    }
    if (playerRef.current) {
      playerRef.current.unMute?.();
      playerRef.current.setVolume?.(85);
      playerRef.current.playVideo?.();
      updateAutoplayBlocked(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tapAudioSeq]);

  // YouTube IFrame Audio Engine (in-viewport 1x1 so browser never throttles audio)
  useEffect(() => {
    if (uiOnly) return;
    if (!listening || !currentTrack || streamUrl || !containerRef.current) {
      playerRef.current?.destroy?.();
      playerRef.current = null;
      lastKeyRef.current = '';
      if (containerRef.current) containerRef.current.innerHTML = '';
      return;
    }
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
      const playlistId = currentTrack.playlistId || state.playlistId || '';
      const snap =
        resumeSnapshotRef.current && resumeSnapshotRef.current.updatedAt === state.updatedAt
          ? resumeSnapshotRef.current
          : null;
      resumeSnapshotRef.current = null;
      const mutedElapsed = snap ? Math.max(0, (Date.now() - snap.mutedAtMs) / 1000) : 0;
      const resumeIndex =
        snap && typeof snap.playlistIndex === 'number' && snap.playlistIndex >= 0
          ? mutedElapsed >= 180
            ? (snap.playlistIndex + 1 + Math.floor(mutedElapsed / 210)) % 15
            : snap.playlistIndex
          : null;
      const resumeVideoId = snap && mutedElapsed < 180 ? snap.videoId : undefined;
      const resumeTimeSec = snap && mutedElapsed < 180 ? Math.floor(snap.timeSec + Math.min(mutedElapsed, 25)) : 0;
      const playlistIndex = resumeIndex ?? currentTrack.playlistIndex ?? 0;
      const applyKey = `${playlistId}:${playlistIndex}:${currentTrack.videoId}:${state.playing ? '1' : '0'}:${state.updatedAt}`;

      if (!playerRef.current) {
        const hostEl = document.createElement('div');
        containerRef.current.innerHTML = '';
        containerRef.current.appendChild(hostEl);
        playerRef.current = new YTPlayer(hostEl, {
          height: '2',
          width: '2',
          ...(playlistId ? {} : { videoId: resumeVideoId || currentTrack.videoId }),
          playerVars: {
            autoplay: state.playing ? 1 : 0,
            controls: 0,
            playsinline: 1,
            rel: 0,
            ...(typeof window !== 'undefined' ? { origin: window.location.origin } : {}),
            ...(playlistId
              ? {
                  listType: 'playlist',
                  list: playlistId,
                  index: playlistIndex,
                  loop: 1,
                  ...(resumeTimeSec > 0 ? { start: resumeTimeSec } : {}),
                }
              : { start: resumeTimeSec > 0 ? resumeTimeSec : Math.floor(seekSec) }),
          },
          events: {
            onReady: (ev: { target: YtPlayerLike }) => {
              ev.target.setVolume?.(85);
              ev.target.unMute?.();
              if (playlistId) {
                ev.target.setShuffle?.(true);
              }
              if (stateRef.current.playing) {
                const waitMs = stateRef.current.startedAt - getSyncNow();
                if (playlistId) {
                  const startPlay = () => {
                    if (!stateRef.current.playing) return;
                    if (resumeTimeSec > 0 && resumeVideoId) {
                      ev.target.seekTo?.(resumeTimeSec, true);
                    }
                    ev.target.playVideo?.();
                  };
                  if (waitMs > 40 && !snap) {
                    window.setTimeout(startPlay, Math.min(waitMs, 1500));
                  } else {
                    startPlay();
                  }
                } else if (waitMs > 40 && !snap) {
                  ev.target.seekTo?.(0, true);
                  ev.target.pauseVideo?.();
                  window.setTimeout(() => {
                    if (stateRef.current.playing) ev.target.playVideo?.();
                  }, Math.min(waitMs, 2000));
                } else {
                  ev.target.seekTo?.(resumeTimeSec > 0 ? resumeTimeSec : Math.max(0, -waitMs / 1000), true);
                  ev.target.playVideo?.();
                }
                blockCheckTimer = window.setTimeout(() => {
                  const st = ev.target.getPlayerState?.();
                  if (st !== 1 && st !== 3 && stateRef.current.playing) {
                    updateAutoplayBlocked(true);
                  }
                }, 2600);
              }
            },
            onStateChange: (ev: { data: number; target: YtPlayerLike }) => {
              if (ev.data === 0) onEndedRef.current();
              if (ev.data === 1 || ev.data === 3 || ev.data === 5) {
                const readMeta = () => {
                  const vData = ev.target.getVideoData?.();
                  if (!vData?.video_id) return;
                  const vid = vData.video_id;
                  if (playlistId && ev.data === 1 && stateRef.current.queue.length > 1) {
                    const slotKey = `${stateRef.current.index}:${playlistId}:${stateRef.current.updatedAt}`;
                    if (!settledPlaylistVidRef.current || settledPlaylistVidRef.current.key !== slotKey) {
                      settledPlaylistVidRef.current = { key: slotKey, videoId: vid };
                    } else if (settledPlaylistVidRef.current.videoId !== vid) {
                      // Song inside this playlist finished and YouTube moved to next track -> advance to next shuffled playlist slot
                      settledPlaylistVidRef.current = null;
                      onEndedRef.current();
                      return;
                    }
                  }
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
                updateAutoplayBlocked(false);
                if (!needsInitialSyncRef.current) return;
                needsInitialSyncRef.current = false;
                // Single startup phase lock after initial buffer (never re-triggers on subsequent PLAYING events)
                window.setTimeout(() => {
                  const st = stateRef.current;
                  const activeTr = st.queue[st.index % Math.max(1, st.queue.length)];
                  if (!st.playing || st.playlistId || activeTr?.playlistId || !playerRef.current) return;
                  const expectedSec = Math.max(0, (getSyncNow() - st.startedAt) / 1000);
                  const actualSec = ev.target.getCurrentTime?.();
                  if (typeof actualSec === 'number' && Math.abs(actualSec - expectedSec) > 0.55) {
                    ev.target.seekTo?.(expectedSec + 0.12, true);
                  }
                }, 260);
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
          playerRef.current.unMute?.();
          playerRef.current.setVolume?.(85);
          if (playlistId && playerRef.current.loadPlaylist) {
            playerRef.current.setShuffle?.(true);
            playerRef.current.loadPlaylist({
              list: playlistId,
              listType: 'playlist',
              index: playlistIndex,
              startSeconds: resumeTimeSec > 0 ? resumeTimeSec : Math.floor(seekSec),
            });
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
  }, [currentTrack, listening, state.pausedAtSec, state.playing, state.playlistId, state.startedAt, state.updatedAt, streamUrl, uiOnly, updateAutoplayBlocked]);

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

  const displayVideoId = (!streamUrl && liveVideoMeta?.videoId) || currentTrack?.videoId || '';
  const activeStreamMeta = streamUrl && liveStreamMeta?.streamUrl === streamUrl ? liveStreamMeta : null;
  const compactMeta = formatCompactSongMeta(
    activeStreamMeta ? activeStreamMeta.title : !streamUrl && liveVideoMeta?.title ? liveVideoMeta.title : '',
    activeStreamMeta ? activeStreamMeta.artist : !streamUrl && liveVideoMeta?.author ? liveVideoMeta.author : '',
    currentTrack?.title || '',
    currentTrack?.artist || ''
  );
  const displayTitle = (uiOnly && liveTitle) || compactMeta.title;
  const displayArtist = compactMeta.artist;

  useEffect(() => {
    if (!uiOnly && onLiveTitleChange) {
      onLiveTitleChange(compactMeta.title);
    }
  }, [compactMeta.title, onLiveTitleChange, uiOnly]);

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
      if (document.visibilityState === 'hidden' || !listening) return;
      const st = stateRef.current;
      const track = st.queue[st.index % Math.max(1, st.queue.length)];
      if (!track) return;
      const liveSec = st.playing
        ? Math.max(0, (getSyncNow() - st.startedAt) / 1000)
        : st.pausedAtSec || 0;
      setElapsedSec(Math.min(track.durationSec, liveSec));
      if (!st.playing) return;
      const hasPlaylist = Boolean(st.playlistId || track.playlistId);
      if (!hasPlaylist && track.durationSec > 0 && liveSec >= track.durationSec) {
        onEndedRef.current();
        return;
      }
      if (audioRef.current) {
        void audioRef.current.play().catch(() => updateAutoplayBlocked(true));
        return;
      }
      if (playerRef.current) {
        if (!hasPlaylist) {
          const actual = playerRef.current.getCurrentTime?.();
          if (typeof actual !== 'number' || Math.abs(actual - liveSec) > 0.9) {
            playerRef.current.seekTo?.(liveSec + 0.12, true);
          }
        }
        if (playerRef.current.getPlayerState?.() !== 1) {
          playerRef.current.playVideo?.();
        }
      }
    };

    // Only correct genuine drift (> 1.2s) every 6s so normal playback never stutters or cuts
    const driftTimer = window.setInterval(() => {
      if (document.visibilityState === 'hidden' || !listening) return;
      const st = stateRef.current;
      const activeTr = st.queue[st.index % Math.max(1, st.queue.length)];
      if (!st.playing || st.playlistId || activeTr?.playlistId || !playerRef.current) return;
      const pState = playerRef.current.getPlayerState?.();
      if (pState !== 1) return;
      const liveSec = Math.max(0, (getSyncNow() - st.startedAt) / 1000);
      const actual = playerRef.current.getCurrentTime?.();
      if (typeof actual === 'number' && Math.abs(actual - liveSec) > 1.2) {
        playerRef.current.seekTo?.(liveSec + 0.12, true);
      }
    }, 6000);

    document.addEventListener('visibilitychange', resyncOnReturn);
    window.addEventListener('pageshow', resyncOnReturn);

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = state.playing && listening ? 'playing' : 'paused';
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
  }, [currentTrack, displayArtist, displayTitle, displayVideoId, listening, state.pausedAtSec, state.playing, state.startedAt, updateAutoplayBlocked]);

  if (!currentTrack) return null;

  const isAnimating = state.playing && listening;
  const displayElapsed = `${Math.floor(elapsedSec / 60)}:${String(Math.floor(elapsedSec % 60)).padStart(2, '0')}`;

  return (
    <div
      className={
        headless
          ? 'pointer-events-none fixed bottom-0 right-0 z-[1] h-[2px] w-[2px] overflow-hidden opacity-[0.01]'
          : merged
            ? 'w-full'
            : 'mb-2'
      }
    >
      {!uiOnly && <audio ref={audioRef} playsInline preload="auto" aria-hidden="true" className="hidden" />}
      {!uiOnly && (
        <div
          ref={containerRef}
          aria-hidden="true"
          className="pointer-events-none fixed bottom-0 right-0 z-[1] h-[2px] w-[2px] overflow-hidden opacity-[0.01]"
        />
      )}
      {!headless && (
        <div
          className={`relative overflow-hidden bg-[var(--surface-primary)] px-2.5 py-1 shadow-none ${
            merged
              ? 'w-full rounded-t-[13px] rounded-b-none border border-b border-[var(--glass-border)]'
              : 'mx-auto max-w-md rounded-lg border border-[var(--accent-border)]'
          }`}
        >
          <div
            aria-hidden="true"
            style={{ contain: 'layout paint' }}
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            <div
              className={`radio-fluid-sweep absolute inset-y-0 -left-1/2 w-[200%] ${
                isAnimating ? '' : 'radio-fluid-paused'
              }`}
            />
            <div
              className={`radio-top-glow absolute inset-x-0 top-0 h-[1.5px] ${
                isAnimating ? '' : 'radio-fluid-paused'
              }`}
            />
          </div>

          <div className="relative z-10 flex items-center gap-2">
            <div
              aria-hidden="true"
              className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full"
            >
              {listening ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src="/radio.gif"
                  alt=""
                  loading="eager"
                  decoding="async"
                  className="radio-gif-thumb h-full w-full object-cover"
                />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              )}
            </div>

            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <p className="truncate text-[12.5px] font-semibold leading-none text-[var(--text-primary)]">
                {displayTitle}
              </p>
              {currentTrack.durationSec > 0 && (
                <span className="shrink-0 text-[10px] font-medium leading-none tabular-nums text-[var(--accent-text)]">
                  {displayElapsed}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {isAnimating && (
                <div aria-hidden="true" className="flex h-3 items-end gap-[2px] px-0.5">
                  {[0, 180, 320, 110].map((delay, idx) => (
                    <span
                      key={idx}
                      style={{ animationDelay: `${delay}ms` }}
                      className="radio-eq-bar h-full w-[2px] rounded-full bg-[var(--accent)]"
                    />
                  ))}
                </div>
              )}
              {listening && autoplayBlocked && (
                <button
                  type="button"
                  onClick={() => {
                    if (onTapAudio) {
                      onTapAudio();
                      return;
                    }
                    if (audioRef.current) {
                      audioRef.current.muted = false;
                      void audioRef.current.play().then(() => updateAutoplayBlocked(false)).catch(() => {});
                    }
                    playerRef.current?.unMute?.();
                    playerRef.current?.setVolume?.(85);
                    playerRef.current?.playVideo?.();
                    updateAutoplayBlocked(false);
                  }}
                  className="rounded-lg bg-[var(--cta-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--cta-text)] shadow-sm transition-opacity hover:opacity-90"
                >
                  Tap Audio
                </button>
              )}
              {showSpeaker && (
                <button
                  type="button"
                  onClick={() => {
                    if (onToggleListening) {
                      onToggleListening();
                      return;
                    }
                    if (listening) {
                      const vData = playerRef.current?.getVideoData?.();
                      const pIdx = playerRef.current?.getPlaylistIndex?.();
                      const curTime = playerRef.current?.getCurrentTime?.();
                      resumeSnapshotRef.current = {
                        updatedAt: state.updatedAt,
                        videoId: vData?.video_id || liveVideoMeta?.videoId,
                        playlistIndex: typeof pIdx === 'number' && pIdx >= 0 ? pIdx : currentTrack.playlistIndex,
                        timeSec: typeof curTime === 'number' && Number.isFinite(curTime) ? curTime : elapsedSec,
                        mutedAtMs: Date.now(),
                      };
                      setInternalListening(false);
                    } else {
                      needsInitialSyncRef.current = true;
                      updateAutoplayBlocked(false);
                      setInternalListening(true);
                    }
                  }}
                  aria-label={listening ? 'Mute and pause local playback' : 'Listen and sync playback'}
                  title={listening ? 'Skip listening' : 'Listen in sync'}
                  className={`grid h-5 w-5 place-items-center rounded-lg transition-colors ${
                    listening
                      ? 'text-[var(--accent-text)] hover:bg-[var(--accent-soft)]'
                      : 'bg-[var(--surface-secondary)] text-[var(--text-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)]'
                  }`}
                >
                  {listening ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close radio"
                title="Stop radio"
                className="grid h-5 w-5 place-items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--danger)]/15 hover:text-[var(--danger)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
