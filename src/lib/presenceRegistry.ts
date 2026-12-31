import type { UserStatus } from '@/lib/profile';

export interface SocketPresenceRecord {
  socketId: string;
  userId: string;
  username: string;
  connectedAt: number;
  lastHeartbeatAt: number;
  activeRoomId: string;
  activeConversationId: string;
  inLiveGame: boolean;
}

export interface UserPresenceRecord {
  userId: string;
  availability: UserStatus;
  sockets: Map<string, SocketPresenceRecord>;
}

export interface PresenceStore {
  registerSocket(input: {
    userId: string;
    username: string;
    socketId: string;
    availability?: UserStatus;
    now?: number;
  }): { becameOnline: boolean };
  unregisterSocket(socketId: string): {
    userId: string | null;
    wentOffline: boolean;
    departedRoomId: string;
    shouldDeductRoomCount: boolean;
  };
  touchHeartbeat(socketId: string, now?: number): boolean;
  setAvailability(userId: string, availability: UserStatus): void;
  setActiveRoom(socketId: string, roomId: string): {
    userId: string | null;
    prevRoomId: string;
    nextRoomId: string;
  };
  setActiveConversation(socketId: string, conversationId: string): boolean;
  setInLiveGame(socketId: string, inLiveGame: boolean): boolean;
  isUserOnline(userId: string): boolean;
  getOnlineUserIds(): string[];
  getActiveSocketCount(userId: string): number;
  getRoomOnlineCounts(rooms: Array<{ id: string; memberIds: string[] }>): Map<string, number>;
  cleanupStaleSockets(graceMs?: number, now?: number): {
    expiredSocketIds: string[];
    offlineUserIds: string[];
  };
  clear(): void;
}

export const DEFAULT_PRESENCE_GRACE_MS = 60_000;

export class InMemoryPresenceStore implements PresenceStore {
  private users = new Map<string, UserPresenceRecord>();
  private socketToUser = new Map<string, string>();

  registerSocket({
    userId,
    username,
    socketId,
    availability = 'free',
    now = Date.now(),
  }: {
    userId: string;
    username: string;
    socketId: string;
    availability?: UserStatus;
    now?: number;
  }): { becameOnline: boolean } {
    const wasOnline = this.isUserOnline(userId);
    let record = this.users.get(userId);
    if (!record) {
      record = { userId, availability, sockets: new Map() };
      this.users.set(userId, record);
    } else if (availability) {
      record.availability = availability;
    }

    record.sockets.set(socketId, {
      socketId,
      userId,
      username,
      connectedAt: now,
      lastHeartbeatAt: now,
      activeRoomId: '',
      activeConversationId: '',
      inLiveGame: false,
    });
    this.socketToUser.set(socketId, userId);

    return { becameOnline: !wasOnline && this.isUserOnline(userId) };
  }

  unregisterSocket(socketId: string): {
    userId: string | null;
    wentOffline: boolean;
    departedRoomId: string;
    shouldDeductRoomCount: boolean;
  } {
    const userId = this.socketToUser.get(socketId) || null;
    if (!userId) {
      return { userId: null, wentOffline: false, departedRoomId: '', shouldDeductRoomCount: false };
    }
    this.socketToUser.delete(socketId);

    const record = this.users.get(userId);
    if (!record) {
      return { userId, wentOffline: false, departedRoomId: '', shouldDeductRoomCount: false };
    }

    const wasOnline = this.isUserOnline(userId);
    const departed = record.sockets.get(socketId);
    const departedRoomId = departed?.activeRoomId || '';
    record.sockets.delete(socketId);

    let stillInSameRoom = false;
    if (departedRoomId) {
      for (const sock of record.sockets.values()) {
        if (sock.activeRoomId === departedRoomId && !sock.inLiveGame) {
          stillInSameRoom = true;
          break;
        }
      }
    }

    if (record.sockets.size === 0) {
      this.users.delete(userId);
    }

    const nowOnline = this.isUserOnline(userId);
    return {
      userId,
      wentOffline: wasOnline && !nowOnline,
      departedRoomId,
      shouldDeductRoomCount: Boolean(departedRoomId && !stillInSameRoom),
    };
  }

  touchHeartbeat(socketId: string, now = Date.now()): boolean {
    const userId = this.socketToUser.get(socketId);
    if (!userId) return false;
    const sock = this.users.get(userId)?.sockets.get(socketId);
    if (!sock) return false;
    sock.lastHeartbeatAt = now;
    return true;
  }

  setAvailability(userId: string, availability: UserStatus): void {
    const record = this.users.get(userId);
    if (record) record.availability = availability;
  }

  setActiveRoom(socketId: string, roomId: string): {
    userId: string | null;
    prevRoomId: string;
    nextRoomId: string;
  } {
    const userId = this.socketToUser.get(socketId) || null;
    if (!userId) return { userId: null, prevRoomId: '', nextRoomId: roomId };
    const sock = this.users.get(userId)?.sockets.get(socketId);
    if (!sock) return { userId, prevRoomId: '', nextRoomId: roomId };
    const prevRoomId = sock.activeRoomId;
    sock.activeRoomId = roomId;
    return { userId, prevRoomId, nextRoomId: roomId };
  }

  setActiveConversation(socketId: string, conversationId: string): boolean {
    const userId = this.socketToUser.get(socketId);
    if (!userId) return false;
    const sock = this.users.get(userId)?.sockets.get(socketId);
    if (!sock) return false;
    sock.activeConversationId = conversationId;
    return true;
  }

  setInLiveGame(socketId: string, inLiveGame: boolean): boolean {
    const userId = this.socketToUser.get(socketId);
    if (!userId) return false;
    const sock = this.users.get(userId)?.sockets.get(socketId);
    if (!sock) return false;
    sock.inLiveGame = inLiveGame;
    if (inLiveGame) sock.activeRoomId = '';
    return true;
  }

  isUserOnline(userId: string): boolean {
    const record = this.users.get(userId);
    if (!record || record.sockets.size === 0) return false;
    return record.availability !== 'offline';
  }

  getOnlineUserIds(): string[] {
    const ids: string[] = [];
    for (const [uid, record] of this.users.entries()) {
      if (record.sockets.size > 0 && record.availability !== 'offline') {
        ids.push(uid);
      }
    }
    return ids;
  }

  getActiveSocketCount(userId: string): number {
    return this.users.get(userId)?.sockets.size ?? 0;
  }

  hasActiveSockets(): boolean {
    return this.socketToUser.size > 0;
  }

  getRoomOnlineCounts(rooms: Array<{ id: string; memberIds: string[] }>): Map<string, number> {
    const counts = new Map<string, number>();
    const activeRoomUsers = new Map<string, Set<string>>();

    for (const [uid, record] of this.users.entries()) {
      if (record.availability === 'offline' || record.sockets.size === 0) continue;
      for (const sock of record.sockets.values()) {
        if (!sock.inLiveGame && sock.activeRoomId) {
          let set = activeRoomUsers.get(sock.activeRoomId);
          if (!set) {
            set = new Set();
            activeRoomUsers.set(sock.activeRoomId, set);
          }
          set.add(uid);
        }
      }
    }

    for (const room of rooms) {
      const present = activeRoomUsers.get(room.id);
      if (!present || present.size === 0) {
        counts.set(room.id, 0);
        continue;
      }
      const memberSet = new Set(room.memberIds);
      let count = 0;
      for (const uid of present) {
        if (memberSet.has(uid)) count += 1;
      }
      counts.set(room.id, count);
    }

    return counts;
  }

  cleanupStaleSockets(graceMs = DEFAULT_PRESENCE_GRACE_MS, now = Date.now()): {
    expiredSocketIds: string[];
    offlineUserIds: string[];
  } {
    const cutoff = now - graceMs;
    const expiredSocketIds: string[] = [];
    const offlineUserIds: string[] = [];

    for (const [socketId, userId] of [...this.socketToUser.entries()]) {
      const sock = this.users.get(userId)?.sockets.get(socketId);
      if (!sock || sock.lastHeartbeatAt < cutoff) {
        expiredSocketIds.push(socketId);
        const res = this.unregisterSocket(socketId);
        if (res.wentOffline && res.userId) {
          offlineUserIds.push(res.userId);
        }
      }
    }

    return { expiredSocketIds, offlineUserIds };
  }

  clear(): void {
    this.users.clear();
    this.socketToUser.clear();
  }
}

const globalRegistry = globalThis as typeof globalThis & {
  __goszipPresenceRegistry?: InMemoryPresenceStore;
  __goszipPresenceCleanupTimer?: ReturnType<typeof setInterval>;
};

export const presenceRegistry: InMemoryPresenceStore =
  globalRegistry.__goszipPresenceRegistry ??
  (globalRegistry.__goszipPresenceRegistry = new InMemoryPresenceStore());

export function ensurePresenceCleanupScheduler(graceMs = DEFAULT_PRESENCE_GRACE_MS) {
  if (globalRegistry.__goszipPresenceCleanupTimer) return;
  const timer = setInterval(() => {
    presenceRegistry.cleanupStaleSockets(graceMs);
  }, 15_000);
  if (typeof (timer as { unref?: () => void }).unref === 'function') {
    (timer as { unref: () => void }).unref();
  }
  globalRegistry.__goszipPresenceCleanupTimer = timer;
}
