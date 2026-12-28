import { randomUUID } from 'node:crypto';
import { getMusicCatalog, getPlaylistById } from '@/lib/musicPlaylists';
import {
  buildShuffledRadioQueue,
  getTracksForPlaylistId,
  type RadioTrack,
} from '@/lib/radioPlaylist';

export type RadioContextType = 'room' | 'personal';

export interface AuthoritativeRadioState {
  sessionKey: string;
  sessionId: string;
  context: RadioContextType;
  playlistId: string;
  queue: RadioTrack[];
  index: number;
  history: RadioTrack[];
  playing: boolean;
  startedAt: number;
  pausedAtSec: number;
  version: number;
  hostUsername: string;
  updatedAt: number;
  listenerCount: number;
  customPlaylistId?: string | null;
}

export type RadioCommand =
  | { type: 'play'; commandId?: string; actorUsername?: string }
  | { type: 'pause'; commandId?: string; actorUsername?: string }
  | { type: 'seek'; positionSec: number; commandId?: string; actorUsername?: string }
  | { type: 'next'; commandId?: string; actorUsername?: string }
  | { type: 'ended'; expectedTrackId?: string; expectedVersion?: number; commandId?: string; actorUsername?: string }
  | { type: 'prev'; commandId?: string; actorUsername?: string }
  | { type: 'shuffle'; commandId?: string; actorUsername?: string }
  | { type: 'switch_playlist'; playlistId: string; commandId?: string; actorUsername?: string }
  | { type: 'set_custom'; videoId: string | null; playlistId: string | null; commandId?: string; actorUsername?: string };

interface InternalRadioSession extends AuthoritativeRadioState {
  listeners: Set<string>;
  processedCommandIds: Set<string>;
}

const MAX_COMMAND_IDS = 200;
const MAX_HISTORY = 30;

export class RadioSessionEngine {
  private sessions = new Map<string, InternalRadioSession>();
  private recentLastTrackBySession = new Map<string, string>();

  private rememberCommand(session: InternalRadioSession, commandId?: string): boolean {
    if (!commandId) return true;
    if (session.processedCommandIds.has(commandId)) return false;
    session.processedCommandIds.add(commandId);
    if (session.processedCommandIds.size > MAX_COMMAND_IDS) {
      const oldest = session.processedCommandIds.values().next().value;
      if (oldest) session.processedCommandIds.delete(oldest);
    }
    return true;
  }

  private toPublicState(session: InternalRadioSession): AuthoritativeRadioState {
    return {
      sessionKey: session.sessionKey,
      sessionId: session.sessionId,
      context: session.context,
      playlistId: session.playlistId,
      queue: session.queue,
      index: session.index,
      history: session.history,
      playing: session.playing,
      startedAt: session.startedAt,
      pausedAtSec: session.pausedAtSec,
      version: session.version,
      hostUsername: session.hostUsername,
      updatedAt: session.updatedAt,
      listenerCount: session.listeners.size,
      ...(session.customPlaylistId ? { customPlaylistId: session.customPlaylistId } : {}),
    };
  }

  joinSession({
    sessionKey,
    socketId,
    context,
    hostUsername,
    playlistId,
    now = Date.now(),
  }: {
    sessionKey: string;
    socketId: string;
    context: RadioContextType;
    hostUsername: string;
    playlistId?: string;
    now?: number;
  }): { state: AuthoritativeRadioState; created: boolean } {
    const existing = this.sessions.get(sessionKey);
    if (existing) {
      existing.listeners.add(socketId);
      existing.listenerCount = existing.listeners.size;
      return { state: this.toPublicState(existing), created: false };
    }

    const catalog = getMusicCatalog();
    const resolvedPlaylistId = playlistId || catalog.defaultPlaylistId;
    const plConfig = getPlaylistById(resolvedPlaylistId);
    const rawTracks = getTracksForPlaylistId(resolvedPlaylistId);
    const avoidTrackId = this.recentLastTrackBySession.get(sessionKey) || null;
    const queue = buildShuffledRadioQueue(rawTracks, avoidTrackId);

    const created: InternalRadioSession = {
      sessionKey,
      sessionId: randomUUID(),
      context,
      playlistId: resolvedPlaylistId,
      ...(plConfig?.youtubePlaylistId ? { customPlaylistId: plConfig.youtubePlaylistId } : {}),
      queue,
      index: 0,
      history: queue[0] ? [queue[0]] : [],
      playing: true,
      startedAt: now,
      pausedAtSec: 0,
      version: 1,
      hostUsername,
      updatedAt: now,
      listenerCount: 1,
      listeners: new Set([socketId]),
      processedCommandIds: new Set(),
    };

    this.sessions.set(sessionKey, created);
    return { state: this.toPublicState(created), created: true };
  }

  leaveSession(sessionKey: string, socketId: string): { stopped: boolean; listenerCount: number } {
    const session = this.sessions.get(sessionKey);
    if (!session) return { stopped: false, listenerCount: 0 };

    session.listeners.delete(socketId);
    session.listenerCount = session.listeners.size;

    if (session.listeners.size === 0) {
      const currentTrack = session.queue[session.index % Math.max(1, session.queue.length)];
      if (currentTrack?.videoId) {
        this.recentLastTrackBySession.set(sessionKey, currentTrack.videoId);
      }
      this.sessions.delete(sessionKey);
      return { stopped: true, listenerCount: 0 };
    }

    return { stopped: false, listenerCount: session.listeners.size };
  }

  removeSocketFromAll(socketId: string): string[] {
    const clearedKeys: string[] = [];
    for (const key of [...this.sessions.keys()]) {
      const res = this.leaveSession(key, socketId);
      if (res.stopped) clearedKeys.push(key);
    }
    return clearedKeys;
  }

  getSnapshot(sessionKey: string): AuthoritativeRadioState | null {
    const session = this.sessions.get(sessionKey);
    return session ? this.toPublicState(session) : null;
  }

  applyCommand(
    sessionKey: string,
    command: RadioCommand,
    now = Date.now()
  ): { state: AuthoritativeRadioState | null; changed: boolean; deduped: boolean } {
    const session = this.sessions.get(sessionKey);
    if (!session) return { state: null, changed: false, deduped: false };

    if (!this.rememberCommand(session, command.commandId)) {
      return { state: this.toPublicState(session), changed: false, deduped: true };
    }

    const currentTrack = session.queue[session.index % Math.max(1, session.queue.length)] || null;

    if (command.type === 'play') {
      // Clicking Play while already playing must NOT restart the current track
      if (session.playing) {
        return { state: this.toPublicState(session), changed: false, deduped: false };
      }
      session.playing = true;
      session.startedAt = now - session.pausedAtSec * 1000;
      session.updatedAt = now;
      session.version += 1;
      return { state: this.toPublicState(session), changed: true, deduped: false };
    }

    if (command.type === 'pause') {
      if (!session.playing) {
        return { state: this.toPublicState(session), changed: false, deduped: false };
      }
      session.pausedAtSec = Math.max(0, (now - session.startedAt) / 1000);
      session.playing = false;
      session.updatedAt = now;
      session.version += 1;
      return { state: this.toPublicState(session), changed: true, deduped: false };
    }

    if (command.type === 'seek') {
      const targetSec = Math.max(0, Number(command.positionSec) || 0);
      session.pausedAtSec = targetSec;
      session.startedAt = now - targetSec * 1000;
      session.updatedAt = now;
      session.version += 1;
      return { state: this.toPublicState(session), changed: true, deduped: false };
    }

    if (command.type === 'ended' || command.type === 'next') {
      if (command.type === 'ended') {
        if (
          (command.expectedTrackId && currentTrack && command.expectedTrackId !== currentTrack.videoId) ||
          (typeof command.expectedVersion === 'number' && command.expectedVersion !== session.version)
        ) {
          return { state: this.toPublicState(session), changed: false, deduped: true };
        }
      }

      if (session.queue.length === 0) {
        return { state: this.toPublicState(session), changed: false, deduped: false };
      }

      const nextIdx = session.index + 1;
      if (nextIdx >= session.queue.length) {
        const rawTracks = getTracksForPlaylistId(session.playlistId);
        session.queue = buildShuffledRadioQueue(rawTracks, currentTrack?.videoId || null);
        session.index = 0;
      } else {
        session.index = nextIdx;
      }

      const nextTrack = session.queue[session.index];
      if (nextTrack) {
        session.history = [...session.history.slice(-(MAX_HISTORY - 1)), nextTrack];
      }
      session.playing = true;
      session.startedAt = now;
      session.pausedAtSec = 0;
      session.updatedAt = now;
      session.version += 1;
      return { state: this.toPublicState(session), changed: true, deduped: false };
    }

    if (command.type === 'prev') {
      if (session.history.length > 1) {
        const updatedHistory = session.history.slice(0, -1);
        const prevTrack = updatedHistory[updatedHistory.length - 1];
        session.history = updatedHistory;
        const idxInQueue = session.queue.findIndex(t => t.videoId === prevTrack.videoId);
        if (idxInQueue >= 0) {
          session.index = idxInQueue;
        } else {
          session.queue = [prevTrack, ...session.queue];
          session.index = 0;
        }
      } else if (session.index > 0) {
        session.index -= 1;
      } else {
        // Restart current track at 0 if at very beginning of history
        session.pausedAtSec = 0;
      }
      session.playing = true;
      session.startedAt = now;
      session.pausedAtSec = 0;
      session.updatedAt = now;
      session.version += 1;
      return { state: this.toPublicState(session), changed: true, deduped: false };
    }

    if (command.type === 'shuffle') {
      const rawTracks = getTracksForPlaylistId(session.playlistId);
      session.queue = buildShuffledRadioQueue(rawTracks, currentTrack?.videoId || null);
      session.index = 0;
      if (session.queue[0]) {
        session.history = [...session.history.slice(-(MAX_HISTORY - 1)), session.queue[0]];
      }
      session.playing = true;
      session.startedAt = now;
      session.pausedAtSec = 0;
      session.updatedAt = now;
      session.version += 1;
      return { state: this.toPublicState(session), changed: true, deduped: false };
    }

    if (command.type === 'switch_playlist') {
      const nextPl = getPlaylistById(command.playlistId);
      // Do not restart the currently playing track if the same playlist is selected again
      if (command.playlistId === session.playlistId && (session.customPlaylistId || null) === (nextPl?.youtubePlaylistId || null)) {
        return { state: this.toPublicState(session), changed: false, deduped: false };
      }
      const rawTracks = getTracksForPlaylistId(command.playlistId);
      session.playlistId = command.playlistId;
      session.customPlaylistId = nextPl?.youtubePlaylistId || null;
      session.queue = buildShuffledRadioQueue(rawTracks, currentTrack?.videoId || null);
      session.index = 0;
      session.history = session.queue[0] ? [session.queue[0]] : [];
      session.playing = true;
      session.startedAt = now;
      session.pausedAtSec = 0;
      session.updatedAt = now;
      session.version += 1;
      return { state: this.toPublicState(session), changed: true, deduped: false };
    }

    if (command.type === 'set_custom') {
      session.playlistId = 'custom';
      session.customPlaylistId = command.playlistId || null;
      session.queue = [
        {
          videoId: command.videoId || 'jfKfPfyJRdk',
          title: command.playlistId ? 'Custom YouTube Playlist' : 'Custom YouTube Track',
          artist: `Started by ${command.actorUsername || session.hostUsername}`,
          durationSec: 0,
          mood: 'chill',
          language: 'english',
        },
      ];
      session.index = 0;
      session.history = [...session.queue];
      session.playing = true;
      session.startedAt = now;
      session.pausedAtSec = 0;
      session.updatedAt = now;
      session.version += 1;
      return { state: this.toPublicState(session), changed: true, deduped: false };
    }

    return { state: this.toPublicState(session), changed: false, deduped: false };
  }

  clear(): void {
    this.sessions.clear();
    this.recentLastTrackBySession.clear();
  }
}

const globalRadio = globalThis as typeof globalThis & {
  __goszipRadioEngine?: RadioSessionEngine;
};

export const radioSessionEngine: RadioSessionEngine =
  globalRadio.__goszipRadioEngine ??
  (globalRadio.__goszipRadioEngine = new RadioSessionEngine());
