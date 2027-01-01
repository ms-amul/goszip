import mongoose from 'mongoose';
import { sortUsersByRank } from '@/lib/badges';
import { isLiveBotOnline } from '@/lib/liveBots';
import type { UserStatus } from '@/lib/profile';
import { presenceRegistry } from '@/lib/presenceRegistry';
import { localPeers } from '@/lib/realtimeHub';
import ChatRoom from '@/models/ChatRoom';
import LiveBot from '@/models/LiveBot';
import ChatPresenceModel from '@/models/ChatPresence';
import User from '@/models/User';

export const PRESENCE_GRACE_MS = 60_000;
export const PRESENCE_LEASE_MS = 65_000;
export const PRESENCE_WRITE_THROTTLE_MS = 40_000;

const PRESENCE_CACHE_TTL_MS = 10_000;
const ROSTER_CACHE_TTL_MS = 30_000;
const PRESENCE_ROOMS_CACHE_TTL_MS = 30_000;

export { default as ChatPresenceModel } from '@/models/ChatPresence';

export interface CachedPresenceSnapshot {
  userIds: string[];
  onlineSet: Set<string>;
  rooms: Array<{
    id: string;
    isStaff: boolean;
    memberIds: string[];
    onlineCount: number;
  }>;
  cachedAt: number;
}

export interface RosterEntry {
  id: string;
  username: string;
  profileImage: string;
  gender: string;
  badges: string[];
  role: 'user' | 'admin';
  status: UserStatus;
  online?: boolean;
  lastActive: string | null;
  birthday: string | null;
}

interface CachedRosterSnapshot {
  users: RosterEntry[];
  cachedAt: number;
}

const globalCache = globalThis as typeof globalThis & {
  __goszipPresenceCache?: CachedPresenceSnapshot | null;
  __goszipPresenceInflight?: Promise<CachedPresenceSnapshot> | null;
  __goszipPresenceRoomsCache?: {
    rooms: Array<{ id: string; isStaff: boolean; memberIds: string[]; memberSet: Set<string> }>;
    cachedAt: number;
  } | null;
  __goszipRosterCache?: CachedRosterSnapshot | null;
  __goszipRosterInflight?: Promise<CachedRosterSnapshot> | null;
};

export function invalidatePresenceCache() {
  globalCache.__goszipPresenceCache = null;
}

export function invalidateRosterCache() {
  globalCache.__goszipRosterCache = null;
}

export async function getCachedPresenceSnapshot(forceRefresh = false): Promise<CachedPresenceSnapshot> {
  const now = Date.now();
  const cached = globalCache.__goszipPresenceCache;
  if (!forceRefresh && cached && now - cached.cachedAt < PRESENCE_CACHE_TTL_MS) {
    return cached;
  }
  if (!forceRefresh && globalCache.__goszipPresenceInflight) {
    return globalCache.__goszipPresenceInflight;
  }

  const pending = (async () => {
    const cachedRooms = globalCache.__goszipPresenceRoomsCache;
    const roomsFresh = cachedRooms && now - cachedRooms.cachedAt < PRESENCE_ROOMS_CACHE_TTL_MS;
    const useInMemoryPresence = Boolean(process.env.FLY_APP_NAME) || localPeers.size > 0 || presenceRegistry.hasActiveSockets();

    const [presenceRows, freshRooms] = await Promise.all([
      useInMemoryPresence
        ? Promise.resolve(null)
        : ChatPresenceModel.find({ expiresAt: { $gt: new Date() } })
            .select('userId activeRoomId inLiveGame updatedAt')
            .sort({ updatedAt: 1 })
            .lean(),
      roomsFresh
        ? Promise.resolve(null)
        : ChatRoom.find({ deletedAt: null, isAdult: { $ne: true } }).select('_id isStaff members').lean(),
    ]);
    const roomsMeta = freshRooms
      ? freshRooms.map(room => {
          const memberIds: string[] = (room.members || []).map((id: mongoose.Types.ObjectId) => id.toString());
          return {
            id: String(room._id),
            isStaff: Boolean(room.isStaff),
            memberIds,
            memberSet: new Set<string>(memberIds),
          };
        })
      : cachedRooms!.rooms;
    if (freshRooms) {
      globalCache.__goszipPresenceRoomsCache = { rooms: roomsMeta, cachedAt: Date.now() };
    }

    let onlineSet: Set<string>;
    let userIds: string[];
    let serializedRooms: CachedPresenceSnapshot['rooms'];

    if (useInMemoryPresence) {
      userIds = presenceRegistry.getOnlineUserIds();
      onlineSet = new Set(userIds);
      const counts = presenceRegistry.getRoomOnlineCounts(roomsMeta);
      serializedRooms = roomsMeta.map(room => ({
        id: room.id,
        isStaff: room.isStaff,
        memberIds: room.memberIds,
        onlineCount: counts.get(room.id) ?? 0,
      }));
    } else {
      onlineSet = new Set<string>();
      const liveUsers = new Set<string>();
      const userActiveRoom = new Map<string, string>();
      for (const row of presenceRows || []) {
        const uid = String(row.userId);
        onlineSet.add(uid);
        if (row.inLiveGame) {
          liveUsers.add(uid);
        }
        if (typeof row.activeRoomId === 'string' && row.activeRoomId) {
          userActiveRoom.set(uid, row.activeRoomId);
        }
      }
      const usersByRoom = new Map<string, string[]>();
      for (const uid of onlineSet) {
        if (liveUsers.has(uid)) continue;
        const rid = userActiveRoom.get(uid);
        if (!rid) continue;
        const list = usersByRoom.get(rid);
        if (list) list.push(uid);
        else usersByRoom.set(rid, [uid]);
      }
      userIds = [...onlineSet];
      serializedRooms = roomsMeta.map(room => {
        const activeInRoom = usersByRoom.get(room.id);
        let onlineCount = 0;
        if (activeInRoom) {
          for (const uid of activeInRoom) {
            if (room.memberSet.has(uid)) onlineCount += 1;
          }
        }
        return {
          id: room.id,
          isStaff: room.isStaff,
          memberIds: room.memberIds,
          onlineCount,
        };
      });
    }
    const nextSnapshot: CachedPresenceSnapshot = {
      userIds,
      onlineSet,
      rooms: serializedRooms,
      cachedAt: Date.now(),
    };
    globalCache.__goszipPresenceCache = nextSnapshot;
    return nextSnapshot;
  })().finally(() => {
    globalCache.__goszipPresenceInflight = null;
  });

  globalCache.__goszipPresenceInflight = pending;
  return pending;
}

export function roomCountsForUser(snapshot: CachedPresenceSnapshot, userId: string) {
  return snapshot.rooms
    .filter(room => !room.isStaff || room.memberIds.includes(userId))
    .map(room => ({ roomId: room.id, onlineCount: room.onlineCount }));
}

interface RawRosterUser {
  _id: mongoose.Types.ObjectId;
  username: string;
  profileImage?: string;
  gender?: string;
  badges?: string[];
  role?: 'user' | 'admin';
  status?: UserStatus;
  lastActive?: Date | null;
  dateOfBirth?: Date | null;
}

export async function getCachedUserRoster(excludeUserId: string) {
  const now = Date.now();
  let roster = globalCache.__goszipRosterCache;
  if (!roster || now - roster.cachedAt >= ROSTER_CACHE_TTL_MS) {
    if (!globalCache.__goszipRosterInflight) {
      globalCache.__goszipRosterInflight = (async () => {
        const rows = (await User.find({})
          .select('_id username profileImage gender badges dateOfBirth role status lastActive')
          .sort({ username: 1 })
          .limit(200)
          .lean()) as unknown as RawRosterUser[];
        const bots = await LiveBot.find({ userId: { $in: rows.map(row => row._id) } })
          .select('userId availability onlineUntil dailyStart dailyEnd timezone')
          .lean();
        const botsByUserId = new Map(bots.map(bot => [bot.userId.toString(), bot]));
        const users = sortUsersByRank(
          rows.map(row => ({
            id: row._id.toString(),
            username: row.username,
            profileImage: row.profileImage || '',
            gender: row.gender || '',
            badges: row.badges || [],
            role: row.role || 'user',
            status: botsByUserId.has(row._id.toString())
              ? (isLiveBotOnline(botsByUserId.get(row._id.toString())!) ? 'free' : 'offline')
              : row.status || 'free',
            ...(botsByUserId.has(row._id.toString())
              ? { online: isLiveBotOnline(botsByUserId.get(row._id.toString())!) }
              : {}),
            lastActive: row.lastActive ? new Date(row.lastActive).toISOString() : null,
            birthday: row.dateOfBirth ? new Date(row.dateOfBirth).toISOString().slice(5, 10) : null,
          }))
        );
        const snapshot: CachedRosterSnapshot = { users, cachedAt: Date.now() };
        globalCache.__goszipRosterCache = snapshot;
        return snapshot;
      })().finally(() => {
        globalCache.__goszipRosterInflight = null;
      });
    }
    roster = await globalCache.__goszipRosterInflight;
  }

  const users = roster.users.filter(item => item.id !== excludeUserId);
  const signature = users
    .map(item => `${item.id}:${item.username}:${item.profileImage}:${item.gender}:${item.badges.join(',')}:${item.role}:${item.status}:${item.online ? 1 : 0}:${item.birthday || ''}`)
    .join('|');
  return { users, signature };
}
