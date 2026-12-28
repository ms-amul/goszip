'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Disc3,
  Headphones,
  ListMusic,
  Pause,
  Play,
  Radio,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ChatroomUser } from '@/app/components/AuthPanel';
import UserAvatar from '@/app/components/UserAvatar';
import type { Contact } from '@/app/components/chat/types';
import {
  getPlaylistsForContext,
  MUSIC_LANGUAGE_OPTIONS,
  MUSIC_MOOD_OPTIONS,
} from '@/lib/musicPlaylists';
import {
  BOLLYWOOD_TOP_PLAYLIST,
  buildShuffledRadioQueue,
  getTracksForPlaylistId,
  type RadioTrack,
} from '@/lib/radioPlaylist';
import { getSyncNow, recordServerTime } from '@/lib/syncClock';

interface RadioState {
  kind: 'radio:state';
  sessionId?: string;
  playlistId?: string;
  customPlaylistId?: string | null;
  version?: number;
  queue: RadioTrack[];
  index: number;
  playing: boolean;
  startedAt: number;
  pausedAtSec: number;
  hostUsername: string;
  updatedAt: number;
}

interface ListenerPeer {
  socketId: string;
  userId: string;
  username: string;
}

interface YtPlayerLike {
  loadVideoById?: (opts: { videoId: string; startSeconds?: number }) => void;
  loadPlaylist?: (opts: { list: string; listType: string; index?: number; startSeconds?: number }) => void;
  cueVideoById?: (opts: { videoId: string; startSeconds?: number }) => void;
  playVideo?: () => void;
  pauseVideo?: () => void;
  seekTo?: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume?: (volume: number) => void;
  mute?: () => void;
  unMute?: () => void;
  getCurrentTime?: () => number;
  getDuration?: () => number;
  getPlayerState?: () => number;
  destroy?: () => void;
}

interface RadioRoomWorkspaceProps {
  roomCode: string;
  user: ChatroomUser;
  contacts: Contact[];
  socket: WebSocket | null;
  token: string;
  copiedLink: boolean;
  onOpenInvite: () => void;
  onShareRoom: () => void;
}

function formatTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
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

export default function RadioRoomWorkspace({
  roomCode,
  user,
  contacts,
  socket,
  token,
  copiedLink,
  onOpenInvite,
  onShareRoom,
}: RadioRoomWorkspaceProps) {
  const router = useRouter();
  const [radioState, setRadioState] = useState<RadioState | null>(null);
  const [peers, setPeers] = useState<ListenerPeer[]>([]);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(80);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [selectedMood, setSelectedMood] = useState<string>('all');
  const [selectedLang, setSelectedLang] = useState<string>('all');
  const [playlistPanelOpen, setPlaylistPanelOpen] = useState(false);
  const clientIdRef = useRef('');

  const availablePlaylists = useMemo(
    () =>
      getPlaylistsForContext('room', {
        mood: selectedMood === 'all' ? undefined : selectedMood,
        language: selectedLang === 'all' ? undefined : selectedLang,
      }),
    [selectedLang, selectedMood]
  );
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YtPlayerLike | null>(null);
  const lastAppliedKeyRef = useRef('');
  const lastSeenSignalTsRef = useRef<string | null>(null);
  const radioStateRef = useRef<RadioState | null>(null);

  useEffect(() => {
    radioStateRef.current = radioState;
  }, [radioState]);

  const currentTrack: RadioTrack | null = useMemo(() => {
    if (!radioState || !radioState.queue.length) return null;
    return radioState.queue[radioState.index % radioState.queue.length] || null;
  }, [radioState]);

  const upNextTracks: Array<{ track: RadioTrack; queueIndex: number }> = useMemo(() => {
    if (!radioState || !radioState.queue.length) return [];
    const list: Array<{ track: RadioTrack; queueIndex: number }> = [];
    const len = radioState.queue.length;
    for (let offset = 1; offset <= Math.min(4, len - 1); offset += 1) {
      const idx = (radioState.index + offset) % len;
      list.push({ track: radioState.queue[idx], queueIndex: idx });
    }
    return list;
  }, [radioState]);

  const listenerCount = useMemo(() => {
    const ids = new Set<string>([user.id]);
    for (const peer of peers) {
      if (peer.userId) ids.add(peer.userId);
    }
    return ids.size;
  }, [peers, user.id]);

  const broadcastState = useCallback(
    (nextState: RadioState) => {
      setRadioState(nextState);
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            type: 'watch:sync',
            roomId: roomCode,
            payload: nextState,
          })
        );
      }
      if (token) {
        void fetch('/api/live/signal', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'watch:sync',
            roomId: roomCode,
            socketId: clientIdRef.current,
            payload: nextState,
          }),
        }).catch(() => {});
      }
    },
    [roomCode, socket, token]
  );

  // Join room & listen for socket + HTTP signal sync
  useEffect(() => {
    if (!token || !roomCode) return;
    if (!clientIdRef.current) {
      clientIdRef.current = `radio-${Math.random().toString(36).slice(2, 10)}`;
    }
    const clientId = clientIdRef.current;
    let active = true;

    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'live:join', roomId: roomCode, roomType: 'voice' }));
    }

    const joinHttp = async () => {
      try {
        const res = await fetch('/api/live/signal', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'join',
            roomId: roomCode,
            socketId: clientId,
            audio: true,
            video: false,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!active || !data?.peers) return;
        setPeers(
          (data.peers as ListenerPeer[]).filter(p => p.socketId !== clientId)
        );
      } catch {
        // Ignore transient network errors
      }
    };
    void joinHttp();

    const pollSignals = async () => {
      try {
        const qs = new URLSearchParams({
          roomId: roomCode,
          socketId: clientId,
        });
        if (lastSeenSignalTsRef.current) qs.set('since', lastSeenSignalTsRef.current);
        const res = await fetch(`/api/live/signal?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => null);
        if (!active || !data) return;
        if (Array.isArray(data.peers)) {
          setPeers(
            (data.peers as ListenerPeer[]).filter(p => p.socketId !== clientId)
          );
        }
        if (Array.isArray(data.events)) {
          for (const evt of data.events as Array<{
            type?: string;
            payload?: RadioState;
            createdAt?: string;
          }>) {
            if (evt.createdAt) lastSeenSignalTsRef.current = evt.createdAt;
            if (evt.type === 'watch:sync' && evt.payload?.kind === 'radio:state') {
              const incoming = evt.payload;
              setRadioState(prev =>
                !prev || incoming.updatedAt >= prev.updatedAt ? incoming : prev
              );
            }
          }
        }
      } catch {
        // Ignore polling errors
      }
    };

    const pollTimer = window.setInterval(() => {
      void pollSignals();
    }, 3500);

    const sessionKey = `room:${roomCode}`;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'radio:join', sessionKey }));
    }

    const onSocketMessage = (event: MessageEvent) => {
      try {
        const msg = JSON.parse(String(event.data || '{}'));
        if (msg.type === 'radio:state' && msg.sessionKey === sessionKey && msg.state) {
          if (typeof msg.serverNow === 'number') recordServerTime(msg.serverNow);
          const s = msg.state as RadioState;
          const normalized: RadioState = { ...s, kind: 'radio:state' };
          setRadioState(prev => {
            if (!prev) return normalized;
            if (typeof normalized.version === 'number' && typeof prev.version === 'number' && normalized.version < prev.version) {
              return prev;
            }
            return normalized.updatedAt >= prev.updatedAt ? normalized : prev;
          });
          return;
        }
        if (msg.roomId && msg.roomId !== roomCode) return;
        if (msg.type === 'live:peers' && Array.isArray(msg.peers)) {
          setPeers(
            (msg.peers as ListenerPeer[]).filter(p => p.userId !== user.id)
          );
          if (radioStateRef.current?.playing) {
            broadcastState(radioStateRef.current);
          }
        } else if (msg.type === 'live:peer-joined' && msg.peer) {
          setPeers(curr => {
            if (curr.some(p => p.socketId === msg.peer.socketId)) return curr;
            return [...curr, msg.peer];
          });
          if (radioStateRef.current?.playing) {
            broadcastState(radioStateRef.current);
          }
        } else if (msg.type === 'live:peer-left' && msg.socketId) {
          setPeers(curr => curr.filter(p => p.socketId !== msg.socketId));
        } else if (msg.type === 'watch:sync' && msg.payload?.kind === 'radio:state') {
          if (typeof msg.serverNow === 'number') recordServerTime(msg.serverNow);
          const incoming = msg.payload as RadioState;
          setRadioState(prev =>
            !prev || incoming.updatedAt >= prev.updatedAt ? incoming : prev
          );
        }
      } catch {
        // Ignore malformed frames
      }
    };

    socket?.addEventListener('message', onSocketMessage);

    return () => {
      active = false;
      window.clearInterval(pollTimer);
      socket?.removeEventListener('message', onSocketMessage);
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'radio:leave', sessionKey }));
        socket.send(JSON.stringify({ type: 'live:leave', roomId: roomCode }));
      }
      void fetch('/api/live/signal', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'leave',
          roomId: roomCode,
          socketId: clientId,
        }),
        keepalive: true,
      }).catch(() => {});
    };
  }, [broadcastState, roomCode, socket, token, user.id]);

  const sendRadioCommand = useCallback(
    (command: Record<string, unknown>) => {
      if (socket && socket.readyState === WebSocket.OPEN) {
        const commandId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        socket.send(
          JSON.stringify({
            type: 'radio:command',
            sessionKey: `room:${roomCode}`,
            command: { ...command, commandId },
          })
        );
        return true;
      }
      return false;
    },
    [roomCode, socket]
  );

  // Actions
  const handleStartRadio = useCallback(() => {
    if (sendRadioCommand({ type: 'play' }) && radioStateRef.current) return;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'radio:join', sessionKey: `room:${roomCode}` }));
      return;
    }
    const queue = buildShuffledRadioQueue(BOLLYWOOD_TOP_PLAYLIST);
    const now = getSyncNow();
    broadcastState({
      kind: 'radio:state',
      queue,
      index: 0,
      playing: true,
      startedAt: now,
      pausedAtSec: 0,
      hostUsername: user.username,
      updatedAt: now,
    });
  }, [broadcastState, roomCode, sendRadioCommand, socket, user.username]);

  const handleTogglePlay = useCallback(() => {
    if (!radioState) {
      handleStartRadio();
      return;
    }
    if (sendRadioCommand({ type: radioState.playing ? 'pause' : 'play' })) return;
    const now = getSyncNow();
    if (radioState.playing) {
      const currentPos = Math.max(0, (now - radioState.startedAt) / 1000);
      broadcastState({
        ...radioState,
        playing: false,
        pausedAtSec: currentPos,
        updatedAt: now,
      });
    } else {
      broadcastState({
        ...radioState,
        playing: true,
        startedAt: now - radioState.pausedAtSec * 1000,
        updatedAt: now,
      });
    }
  }, [broadcastState, handleStartRadio, radioState, sendRadioCommand]);

  const handleSkip = useCallback(
    (delta: number) => {
      if (!radioState || !radioState.queue.length) return;
      if (sendRadioCommand({ type: delta < 0 ? 'prev' : 'next' })) return;
      const now = getSyncNow();
      const len = radioState.queue.length;
      const nextIndex = (radioState.index + delta + len) % len;
      broadcastState({
        ...radioState,
        index: nextIndex,
        playing: true,
        startedAt: now,
        pausedAtSec: 0,
        updatedAt: now,
      });
    },
    [broadcastState, radioState, sendRadioCommand]
  );

  const handleReshuffle = useCallback(() => {
    if (sendRadioCommand({ type: 'shuffle' })) return;
    const queue = buildShuffledRadioQueue(BOLLYWOOD_TOP_PLAYLIST);
    const now = getSyncNow();
    broadcastState({
      kind: 'radio:state',
      queue,
      index: 0,
      playing: true,
      startedAt: now,
      pausedAtSec: 0,
      hostUsername: user.username,
      updatedAt: now,
    });
  }, [broadcastState, sendRadioCommand, user.username]);

  const handleSwitchPlaylist = useCallback(
    (playlistId: string) => {
      if (sendRadioCommand({ type: 'switch_playlist', playlistId })) {
        setPlaylistPanelOpen(false);
        return;
      }
      const tracks = getTracksForPlaylistId(playlistId);
      const queue = buildShuffledRadioQueue(tracks);
      const now = getSyncNow();
      broadcastState({
        kind: 'radio:state',
        playlistId,
        queue,
        index: 0,
        playing: true,
        startedAt: now,
        pausedAtSec: 0,
        hostUsername: user.username,
        updatedAt: now,
      });
      setPlaylistPanelOpen(false);
    },
    [broadcastState, sendRadioCommand, user.username]
  );

  const handleSelectIndex = useCallback(
    (idx: number) => {
      if (!radioState) return;
      const now = Date.now();
      broadcastState({
        ...radioState,
        index: idx,
        playing: true,
        startedAt: now,
        pausedAtSec: 0,
        updatedAt: now,
      });
    },
    [broadcastState, radioState]
  );

  // Hidden YouTube Audio-Only Engine
  useEffect(() => {
    if (!currentTrack || !playerContainerRef.current) return;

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
      if (cancelled || !playerContainerRef.current) return;
      const YTPlayer = getYouTubeConstructor();
      if (!YTPlayer) return;

      const seekSec = radioState?.playing
        ? Math.max(0, (getSyncNow() - radioState.startedAt) / 1000)
        : radioState?.pausedAtSec || 0;
      const ytPlaylistId = radioState?.customPlaylistId || '';
      const applyKey = `${ytPlaylistId}:${currentTrack.videoId}:${radioState?.playing ? '1' : '0'}:${radioState?.updatedAt}`;

      if (!playerRef.current) {
        const hostEl = document.createElement('div');
        playerContainerRef.current.innerHTML = '';
        playerContainerRef.current.appendChild(hostEl);
        playerRef.current = new YTPlayer(hostEl, {
          height: '1',
          width: '1',
          ...(ytPlaylistId ? {} : { videoId: currentTrack.videoId }),
          playerVars: {
            autoplay: radioState?.playing ? 1 : 0,
            controls: 0,
            playsinline: 1,
            rel: 0,
            ...(ytPlaylistId ? { listType: 'playlist', list: ytPlaylistId, loop: 1 } : { start: Math.floor(seekSec) }),
          },
          events: {
            onReady: (ev: { target: YtPlayerLike }) => {
              ev.target.setVolume?.(volume);
              if (muted) ev.target.mute?.();
              if (radioStateRef.current?.playing) {
                ev.target.seekTo?.(seekSec, true);
                ev.target.playVideo?.();
              }
            },
            onStateChange: (ev: { data: number; target: YtPlayerLike }) => {
              // 0 = ended -> advance to next track automatically
              if (ev.data === 0) {
                handleSkip(1);
              }
              if (ev.data === 1) {
                setAutoplayBlocked(false);
                window.setTimeout(() => {
                  const st = radioStateRef.current;
                  if (!st?.playing || !playerRef.current) return;
                  const yt = ev.target as unknown as {
                    getCurrentTime?: () => number;
                  };
                  const expectedSec = Math.max(0, (getSyncNow() - st.startedAt) / 1000);
                  const actualSec = yt.getCurrentTime?.();
                  if (typeof actualSec === 'number' && Math.abs(actualSec - expectedSec) > 0.75) {
                    ev.target.seekTo?.(expectedSec + 0.15, true);
                  }
                }, 300);
              }
            },
          },
        });
        lastAppliedKeyRef.current = applyKey;
        return;
      }

      if (lastAppliedKeyRef.current !== applyKey) {
        lastAppliedKeyRef.current = applyKey;
        if (radioState?.playing) {
          if (ytPlaylistId && playerRef.current.loadPlaylist) {
            playerRef.current.loadPlaylist({ list: ytPlaylistId, listType: 'playlist', startSeconds: Math.floor(seekSec) });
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
    };
  }, [currentTrack, handleSkip, muted, radioState?.customPlaylistId, radioState?.pausedAtSec, radioState?.playing, radioState?.startedAt, radioState?.updatedAt, volume]);

  // Destroy player only on unmount
  useEffect(() => {
    return () => {
      playerRef.current?.destroy?.();
      playerRef.current = null;
    };
  }, []);

  // Volume & mute sync
  useEffect(() => {
    if (!playerRef.current) return;
    playerRef.current.setVolume?.(volume);
    if (muted) playerRef.current.mute?.();
    else playerRef.current.unMute?.();
  }, [muted, volume]);

  // Smooth progress ticker + MediaSession metadata for background/lock-screen controls
  useEffect(() => {
    if (!currentTrack || !radioState) return;
    const updateTick = () => {
      const pos = radioState.playing
        ? Math.max(0, (getSyncNow() - radioState.startedAt) / 1000)
        : radioState.pausedAtSec;
      setElapsedSec(Math.min(currentTrack.durationSec, pos));
    };
    const initTimer = window.setTimeout(updateTick, 0);
    const timer = window.setInterval(updateTick, 500);

    const resyncOnReturn = () => {
      if (document.visibilityState === 'hidden') return;
      const st = radioStateRef.current;
      const track = st?.queue[st.index % Math.max(1, st.queue.length)];
      if (!st || !track) return;
      const liveSec = st.playing ? Math.max(0, (getSyncNow() - st.startedAt) / 1000) : st.pausedAtSec;
      setElapsedSec(Math.min(track.durationSec, liveSec));
      if (!st.playing) return;
      if (track.durationSec > 0 && liveSec >= track.durationSec) {
        handleSkip(1);
        return;
      }
      if (playerRef.current) {
        const actual = (playerRef.current as unknown as { getCurrentTime?: () => number }).getCurrentTime?.();
        if (typeof actual !== 'number' || Math.abs(actual - liveSec) > 1.2) {
          playerRef.current.seekTo?.(liveSec, true);
        }
        playerRef.current.playVideo?.();
      }
    };

    document.addEventListener('visibilitychange', resyncOnReturn);
    window.addEventListener('pageshow', resyncOnReturn);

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
        navigator.mediaSession.setActionHandler('play', () => handleTogglePlay());
        navigator.mediaSession.setActionHandler('pause', () => handleTogglePlay());
        navigator.mediaSession.setActionHandler('nexttrack', () => handleSkip(1));
        navigator.mediaSession.setActionHandler('previoustrack', () => handleSkip(-1));
      } catch {
        // Ignore unsupported MediaSession actions
      }
    }

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resyncOnReturn);
      window.removeEventListener('pageshow', resyncOnReturn);
    };
  }, [currentTrack, handleSkip, handleTogglePlay, radioState]);

  const displayElapsedSec = currentTrack && radioState ? elapsedSec : 0;
  const progressPct = currentTrack
    ? Math.min(100, Math.round((displayElapsedSec / Math.max(1, currentTrack.durationSec)) * 100))
    : 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto bg-[var(--background)]">
      {/* Hidden 1x1 audio-only YouTube engine */}
      <div
        ref={playerContainerRef}
        aria-hidden="true"
        className="pointer-events-none fixed -left-[9999px] -top-[9999px] h-px w-px overflow-hidden opacity-0"
      />

      {/* Top Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] bg-[var(--surface-primary)] px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => router.push('/live')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]"
            aria-label="Back to Live Spaces"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-[var(--accent-text)]" />
              <h1 className="text-sm font-semibold text-[var(--text-primary)]">Bollywood Radio</h1>
              <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-text)]">
                {roomCode}
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Audio-only · Plays only while listeners are inside
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaylistPanelOpen(v => !v)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent-soft)]"
          >
            <ListMusic className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            <span>Playlists</span>
          </button>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]">
            <Headphones className="h-3.5 w-3.5 text-[var(--success)]" />
            {listenerCount} listening
          </span>
          <button
            type="button"
            onClick={onOpenInvite}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent-soft)]"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Invite</span>
          </button>
          <button
            type="button"
            onClick={onShareRoom}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--cta-bg)] px-3 text-xs font-semibold text-[var(--cta-text)] hover:opacity-90"
          >
            {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
            <span>{copiedLink ? 'Copied' : 'Share'}</span>
          </button>
        </div>
      </header>

      {/* Main Stage */}
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-5 p-4 sm:p-6">
        {playlistPanelOpen && (
          <section className="rounded-2xl border border-[var(--glass-border-strong)] bg-[var(--surface-primary)] p-4 shadow-lg">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">
                Choose Playlist ({availablePlaylists.length})
              </h3>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedMood('all')}
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                    selectedMood === 'all'
                      ? 'bg-[var(--cta-bg)] text-[var(--cta-text)]'
                      : 'border border-[var(--glass-border)] text-[var(--text-secondary)]'
                  }`}
                >
                  All Moods
                </button>
                {MUSIC_MOOD_OPTIONS.slice(0, 6).map(m => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMood(m.id)}
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      selectedMood === m.id
                        ? 'bg-[var(--cta-bg)] text-[var(--cta-text)]'
                        : 'border border-[var(--glass-border)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {m.emoji} {m.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedLang('all')}
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                    selectedLang === 'all'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'border border-[var(--glass-border)] text-[var(--text-secondary)]'
                  }`}
                >
                  All Languages
                </button>
                {MUSIC_LANGUAGE_OPTIONS.map(lang => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setSelectedLang(lang)}
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      selectedLang === lang
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                        : 'border border-[var(--glass-border)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>

            {availablePlaylists.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--text-secondary)]">
                No playlists match those filters.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {availablePlaylists.map(pl => {
                  const activePl = radioState?.playlistId === pl.id;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => handleSwitchPlaylist(pl.id)}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                        activePl
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--glass-border)] bg-[var(--surface-secondary)] hover:border-[var(--accent-border)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{pl.name}</p>
                        <p className="truncate text-[10px] text-[var(--text-secondary)]">
                          {pl.language.join(' · ')} · {pl.youtubePlaylistId ? 'Live YouTube Playlist' : `${pl.tracks.length} tracks`}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-[var(--cta-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--cta-text)]">
                        {activePl ? 'Playing' : 'Play'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}
        {!radioState || !currentTrack ? (
          <section className="rounded-2xl border border-[var(--glass-border-strong)] bg-[var(--surface-primary)] p-6 text-center shadow-xl sm:p-10">
            <div className="mx-auto grid h-20 w-20 place-items-center rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)] shadow-inner">
              <Radio className="h-9 w-9" />
            </div>
            <h2 className="mt-4 text-xl font-bold tracking-tight text-[var(--text-primary)]">
              Ready to spin Top Bollywood
            </h2>
            <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
              Shuffles {BOLLYWOOD_TOP_PLAYLIST.length} Bollywood hits in sync for everyone who joins this audio room. Playback stops automatically when everyone leaves.
            </p>
            <button
              type="button"
              onClick={handleStartRadio}
              className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-[var(--cta-bg)] px-6 text-sm font-semibold text-[var(--cta-text)] shadow-lg transition-transform active:scale-95"
            >
              <Play className="h-4 w-4 fill-current" />
              Start Radio
            </button>
          </section>
        ) : (
          <section className="relative overflow-hidden rounded-2xl border border-[var(--glass-border-strong)] bg-[var(--surface-primary)] p-5 shadow-2xl sm:p-7">
            {/* Subtle blurred album aura */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-20 blur-3xl"
              style={{
                backgroundImage: `url(https://i.ytimg.com/vi/${currentTrack.videoId}/hqdefault.jpg)`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
            />

            <div className="relative z-[1] flex flex-col items-center gap-6 sm:flex-row sm:items-center">
              {/* Spinning Vinyl Disc */}
              <div className="relative shrink-0">
                <div
                  className={`relative h-36 w-36 overflow-hidden rounded-full border-4 border-[var(--glass-border-strong)] shadow-2xl sm:h-44 sm:w-44 ${
                    radioState.playing ? 'animate-[spin_10s_linear_infinite]' : ''
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`https://i.ytimg.com/vi/${currentTrack.videoId}/hqdefault.jpg`}
                    alt={currentTrack.title}
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 m-auto h-7 w-7 rounded-full border-2 border-white/60 bg-[var(--surface-primary)] shadow" />
                </div>
                <span className="absolute -bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--surface-elevated)] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--accent-text)] shadow">
                  <Disc3 className="h-3 w-3" />
                  {radioState.playing ? 'On Air' : 'Paused'}
                </span>
              </div>

              {/* Track Info & Equalizer */}
              <div className="min-w-0 flex-1 text-center sm:text-left">
                <div className="flex items-center justify-center gap-2 sm:justify-start">
                  <div className="flex h-4 items-end gap-0.5" aria-hidden="true">
                    {[12, 18, 9, 16, 11].map((h, i) => (
                      <span
                        key={i}
                        className={`w-1 rounded-full bg-[var(--accent)] transition-all ${
                          radioState.playing ? 'animate-pulse' : 'opacity-40'
                        }`}
                        style={{
                          height: radioState.playing ? `${h}px` : '4px',
                          animationDelay: `${i * 120}ms`,
                        }}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-text)]">
                    Top Bollywood · Shuffled
                  </span>
                </div>

                <h2 className="mt-2 truncate text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                  {currentTrack.title}
                </h2>
                <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                  {currentTrack.artist}
                </p>
                <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                  Started by {radioState.hostUsername}
                </p>

                {/* Progress Bar */}
                <div className="mt-4 space-y-1.5">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-secondary)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] tabular-nums text-[var(--text-muted)]">
                    <span>{formatTime(displayElapsedSec)}</span>
                    <span>{formatTime(currentTrack.durationSec)}</span>
                  </div>
                </div>

                {/* Controls */}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                  <button
                    type="button"
                    onClick={() => handleSkip(-1)}
                    aria-label="Previous track"
                    className="grid h-9 w-9 place-items-center rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]"
                  >
                    <SkipBack className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={radioState.playing ? 'Pause radio' : 'Resume radio'}
                    className="grid h-11 w-11 place-items-center rounded-full bg-[var(--cta-bg)] text-[var(--cta-text)] shadow-md transition-transform active:scale-95"
                  >
                    {radioState.playing ? (
                      <Pause className="h-5 w-5 fill-current" />
                    ) : (
                      <Play className="h-5 w-5 translate-x-0.5 fill-current" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSkip(1)}
                    aria-label="Next track"
                    className="grid h-9 w-9 place-items-center rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-primary)] hover:bg-[var(--accent-soft)]"
                  >
                    <SkipForward className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleReshuffle}
                    title="Reshuffle playlist"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--accent-soft)]"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>Shuffle</span>
                  </button>

                  {/* Local volume */}
                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMuted(m => !m)}
                      aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                      className="grid h-8 w-8 place-items-center rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] text-[var(--text-primary)]"
                    >
                      {muted || volume === 0 ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={muted ? 0 : volume}
                      onChange={event => {
                        const val = Number(event.target.value);
                        setVolume(val);
                        if (val > 0 && muted) setMuted(false);
                      }}
                      aria-label="Radio volume"
                      className="w-20 accent-[var(--accent)]"
                    />
                  </div>
                </div>

                {autoplayBlocked && (
                  <button
                    type="button"
                    onClick={() => {
                      playerRef.current?.unMute?.();
                      playerRef.current?.playVideo?.();
                      setAutoplayBlocked(false);
                    }}
                    className="mt-3 w-full rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)]"
                  >
                    Tap here to enable audio playback on this device
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Listeners & Up Next */}
        <div className="grid gap-4 sm:grid-cols-2">
          <section className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4">
            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Listeners in room ({listenerCount})
            </p>
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]">
                <UserAvatar
                  username={user.username}
                  src={user.profileImage}
                  gender={user.gender}
                  size="xxs"
                />
                <span>{user.username} (You)</span>
              </span>
              {peers.map(peer => {
                const match = contacts.find(c => c.id === peer.userId);
                return (
                  <span
                    key={peer.socketId}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--glass-border)] bg-[var(--surface-secondary)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
                  >
                    <UserAvatar
                      username={peer.username}
                      src={match?.profileImage}
                      gender={match?.gender}
                      size="xxs"
                    />
                    <span>{peer.username}</span>
                  </span>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-[var(--glass-border)] bg-[var(--surface-primary)] p-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              <ListMusic className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              <span>Up Next</span>
            </div>
            {upNextTracks.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Start the radio to view the shuffled Bollywood queue.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {upNextTracks.map(({ track, queueIndex }) => (
                  <li key={`${track.videoId}-${queueIndex}`}>
                    <button
                      type="button"
                      onClick={() => handleSelectIndex(queueIndex)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--accent-soft)]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium text-[var(--text-primary)]">
                          {track.title}
                        </span>
                        <span className="block truncate text-[10px] text-[var(--text-muted)]">
                          {track.artist}
                        </span>
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums text-[var(--text-muted)]">
                        {formatTime(track.durationSec)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
