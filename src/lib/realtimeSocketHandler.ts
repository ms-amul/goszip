import mongoose from 'mongoose';
import { type RequestNetworkInfo } from '@/lib/networkInfo';
import { hasAdminAccess } from '@/lib/badges';
import { verifyToken } from '@/lib/auth';
import { hasValidRoomPass } from '@/lib/chatRooms';
import { createLiveBotAutoReply } from '@/lib/liveBots';
import { GUEST_INACTIVITY_LIMIT_MS } from '@/lib/guestAccountPolicy';
import { connectDB } from '@/lib/mongodb';
import ChatMessage from '@/models/ChatMessage';
import ChatRoom from '@/models/ChatRoom';
import ChatRoomMessage from '@/models/ChatRoomMessage';
import AdminBroadcast from '@/models/AdminBroadcast';
import LiveBot from '@/models/LiveBot';
import User from '@/models/User';
import { sanitizeReplyTo } from '@/lib/reply';
import { sanitizeGameForClient, type ChatGameState } from '@/lib/games';
import { isGameFinished } from '@/lib/gameStatus';
import { serializeScribbleState } from '@/lib/scribble';
import { hydrateMessageMedia, type StoredMediaMeta } from '@/lib/mediaStorage';
import {
  getCachedPresenceSnapshot,
  getCachedUserRoster,
  invalidatePresenceCache,
  PRESENCE_LEASE_MS,
  roomCountsForUser,
} from '@/lib/presenceCache';
import {
  acceptLiveGameAction,
  clearActiveDmRadio,
  getActiveDmRadio,
  getLiveGameState,
  listActiveDmRadiosForUser,
  liveRooms,
  localPeers,
  recordLiveGameState,
  rememberDeliveredId,
  removePeerFromAllLiveRooms,
  removePeerFromLiveRoom,
  sendSocketEvent as send,
  setActiveDmRadio,
  type RealtimeSocket as HubRealtimeSocket,
} from '@/lib/realtimeHub';
import { ensurePresenceCleanupScheduler, presenceRegistry } from '@/lib/presenceRegistry';
import { radioSessionEngine, type RadioCommand } from '@/lib/radioSessionEngine';

export const REALTIME_MAX_PAYLOAD_BYTES = 1_500_000;
const DEFAULT_POLL_INTERVAL_MS = 12_000;
const ROOM_MEMBERSHIP_CACHE_MS = 20_000;
const SHARED_POLL_CACHE_MS = 10_000;
const SHARED_BROADCAST_CACHE_MS = 30_000;
const liveMediaMaxBytes = 1_048_576;

interface SharedCacheEntry<T> {
  value: T;
  cachedAt: number;
}

const globalSocketPollCache = globalThis as typeof globalThis & {
  __goszipUserRoomsCache?: Map<string, SharedCacheEntry<unknown[]>>;
  __goszipUserRoomsInflight?: Map<string, Promise<unknown[]>>;
  __goszipRoomMsgsCache?: Map<string, SharedCacheEntry<unknown[]>>;
  __goszipRoomMsgsInflight?: Map<string, Promise<unknown[]>>;
  __goszipBroadcastsCache?: SharedCacheEntry<unknown[]> | null;
  __goszipBroadcastsInflight?: Promise<unknown[]> | null;
};

async function getCoalescedMap<T>(
  cache: Map<string, SharedCacheEntry<T>>,
  inflight: Map<string, Promise<T>>,
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.cachedAt < ttlMs) return hit.value;
  const existing = inflight.get(key);
  if (existing) return existing;
  const promise = loader()
    .then(value => {
      if (cache.size > 1000) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(key, { value, cachedAt: Date.now() });
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, promise);
  return promise;
}

async function getSharedUserRooms(userId: string) {
  const cache = (globalSocketPollCache.__goszipUserRoomsCache ??= new Map()) as Map<string, SharedCacheEntry<Array<Record<string, unknown>>>>;
  const inflight = (globalSocketPollCache.__goszipUserRoomsInflight ??= new Map()) as Map<string, Promise<Array<Record<string, unknown>>>>;
  return getCoalescedMap(cache, inflight, userId, ROOM_MEMBERSHIP_CACHE_MS, async () => {
    const rooms = await ChatRoom.find({ members: userId, deletedAt: null })
      .select('_id members isStaff roomType passwordHash passwordUpdatedAt passwordPasses scribble')
      .lean();
    return rooms as unknown as Array<Record<string, unknown>>;
  });
}

function invalidateSharedUserRooms(userId: string) {
  globalSocketPollCache.__goszipUserRoomsCache?.delete(userId);
}

async function getSharedRoomMessages(roomId: string, now: Date) {
  const cache = (globalSocketPollCache.__goszipRoomMsgsCache ??= new Map()) as Map<string, SharedCacheEntry<Array<Record<string, unknown>>>>;
  const inflight = (globalSocketPollCache.__goszipRoomMsgsInflight ??= new Map()) as Map<string, Promise<Array<Record<string, unknown>>>>;
  return getCoalescedMap(cache, inflight, roomId, SHARED_POLL_CACHE_MS, async () => {
    const rows = await ChatRoomMessage.find({
      roomId,
      sentAt: { $gte: new Date(now.getTime() - 120_000) },
      expiresAt: { $gt: now },
    })
      .select('_id roomId senderId senderUsername anonymous text media game replyTo sentAt expiresAt')
      .sort({ sentAt: 1, _id: 1 })
      .limit(100)
      .lean();
    return rows as unknown as Array<Record<string, unknown>>;
  });
}

async function getSharedAdminBroadcasts(now: Date) {
  const cache = globalSocketPollCache.__goszipBroadcastsCache;
  if (cache && now.getTime() - cache.cachedAt < SHARED_BROADCAST_CACHE_MS) {
    return cache.value as Array<Record<string, unknown>>;
  }
  if (globalSocketPollCache.__goszipBroadcastsInflight) {
    return globalSocketPollCache.__goszipBroadcastsInflight as Promise<Array<Record<string, unknown>>>;
  }
  const promise = AdminBroadcast.find({ expiresAt: { $gt: now } })
    .sort({ _id: 1 })
    .limit(10)
    .lean()
    .then(rows => {
      const list = rows as unknown as Array<Record<string, unknown>>;
      globalSocketPollCache.__goszipBroadcastsCache = { value: list, cachedAt: Date.now() };
      return list;
    })
    .finally(() => {
      globalSocketPollCache.__goszipBroadcastsInflight = null;
    });
  globalSocketPollCache.__goszipBroadcastsInflight = promise;
  return promise;
}

const allowedMediaTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav'
]);

function realtimeCursorAt(timeMs = Date.now()) {
  const timestamp = Math.max(0, Math.floor(timeMs / 1000)).toString(16).padStart(8, '0');
  return new mongoose.Types.ObjectId(timestamp + '0000000000000000');
}

export type SocketMessageData = string | Buffer | ArrayBuffer | Buffer[];

export interface RealtimeSocketConnection extends HubRealtimeSocket {
  on(event: 'message', handler: (data: SocketMessageData) => void): void;
  on(event: 'close', handler: () => void): void;
}

function decodeMessage(data: SocketMessageData) {
  if (typeof data === 'string') return data;
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return '';
}

function broadcastLocalPresence(senderSocketId: string, userId: string, online: boolean) {
  for (const [peerSocketId, peer] of localPeers.entries()) {
    if (peerSocketId !== senderSocketId && peer.userId !== userId) {
      send(peer.socket, { type: 'presence:update', userId, online });
    }
  }
}

export function attachRealtimeSocket(
  webSocket: RealtimeSocketConnection,
  network: RequestNetworkInfo,
  options?: { pollIntervalMs?: number }
): void {
  ensurePresenceCleanupScheduler();
  const pollIntervalMs = options?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const socket = webSocket;
  const socketId = crypto.randomUUID();
  let user: { id: string; username: string; isAdmin: boolean } | null = null;
  let authTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => socket.close(4401, 'Authentication required'), 10_000);
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let polling = false;
  // ObjectIds from separate workers are not a safe global ordering cursor.
  // Re-read a short timestamp overlap and dedupe by message id instead.
  let lastMessageAt = new Date(Date.now() - 10_000);
  let lastRoomMessageAt = new Date(Date.now() - 10_000);
  let lastBroadcastId = realtimeCursorAt(Date.now() - 10_000);
  let previousOnlineIds = new Set<string>();
  let lastRoomCountsSig = '';
  let lastRosterSignature = '';
  let lastClientHeartbeatAt = Date.now();
  const lastGameSignatures = new Map<string, string>();
  const lastScribbleSignatures = new Map<string, string>();
  const knownGameTargets = new Map<string, { peerIds?: [string, string]; roomId?: string }>();
  const unfinishedGameIds = new Set<string>();
  let cachedValidRooms: Array<{
    _id: mongoose.Types.ObjectId;
    roomType?: string;
    scribble?: Record<string, unknown> | null;
  }> = [];
  let lastRoomsFetchAt = 0;

  webSocket.on('message', async (data: SocketMessageData) => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(decodeMessage(data)) as Record<string, unknown>;
      } catch {
        send(socket, { type: 'chat:error', error: 'Invalid message format.' });
        return;
      }

      if (!user) {
        if (message.type !== 'auth' || typeof message.token !== 'string') {
          socket.close(4401, 'Authentication required');
          return;
        }
        const payload = verifyToken(message.token);
        if (!payload) {
          socket.close(4401, 'Invalid session');
          return;
        }

        try {
          await connectDB();
          if (payload.managedByAdminId) {
            const [admin, managedBot] = await Promise.all([
              User.findById(payload.managedByAdminId).select('role badges').lean(),
              LiveBot.exists({ userId: payload.userId, ownerAdminId: payload.managedByAdminId }),
            ]);
            if (!hasAdminAccess(admin) || !managedBot) {
              socket.close(4401, 'Managed bot session is no longer authorized');
              return;
            }
          }
          const now = new Date();
          const guestCutoff = new Date(now.getTime() - GUEST_INACTIVITY_LIMIT_MS);
          const account = await User.findOneAndUpdate(
            {
              _id: payload.userId,
              $or: [
                { isGuest: { $ne: true } },
                { isGuest: true, lastActive: { $gt: guestCutoff } },
                { isGuest: true, lastActive: null, createdAt: { $gt: guestCutoff } },
              ],
            },
            {
              $set: {
                lastActive: now,
              },
            },
            { new: true }
          ).select('_id username role badges status adminTweaked');
          if (account && !account.adminTweaked) {
            void User.updateOne(
              { _id: account._id, adminTweaked: { $ne: true } },
              {
                $set: {
                  lastIp: network.ip,
                  lastIpLocation: { city: network.city || '', region: network.region || '', country: network.country || '', latitude: network.latitude || '', longitude: network.longitude || '' },
                },
              }
            ).catch(() => {});
          }
          if (!account) {
            const expiredGuest = await User.exists({
              _id: payload.userId,
              isGuest: true,
              $or: [
                { lastActive: { $lte: guestCutoff } },
                { lastActive: null, createdAt: { $lte: guestCutoff } },
              ],
            });
            if (expiredGuest) {
              const { deleteUsersAndChats } = await import('@/lib/deleteUserData');
              await deleteUsersAndChats([payload.userId]);
            }
            socket.close(4401, expiredGuest ? 'Guest session expired' : 'Account no longer exists');
            return;
          }
          user = { id: account._id.toString(), username: account.username, isAdmin: hasAdminAccess(account) };
          const activeUserId = user.id;
          const memberRooms = await ChatRoom.find({ members: activeUserId, deletedAt: null })
            .select('_id members isStaff passwordHash passwordUpdatedAt passwordPasses')
            .lean();
          const joinedRoomIds = memberRooms.filter(room => hasValidRoomPass(room, activeUserId)).map(room => room._id);
          localPeers.set(socketId, { userId: user.id, isAdmin: user.isAdmin, socket, joinedRooms: new Set(joinedRoomIds.map(id => id.toString())), deliveredIds: new Set() });
          const { becameOnline } = presenceRegistry.registerSocket({
            userId: user.id,
            username: user.username,
            socketId,
            availability: (account as { status?: 'free' | 'offline' | 'dnd' }).status || 'free',
          });
          invalidatePresenceCache();
          const initialPresence = await getCachedPresenceSnapshot(true);
          previousOnlineIds = new Set(initialPresence.onlineSet);
          const initialRoomCounts = roomCountsForUser(initialPresence, user.id);
          lastRoomCountsSig = initialRoomCounts.map(c => `${c.roomId}:${c.onlineCount}`).join(',');
          const initialRoster = await getCachedUserRoster(user.id);
          lastRosterSignature = initialRoster.signature;
          lastMessageAt = new Date(Date.now() - 10_000);
          lastRoomMessageAt = new Date(Date.now() - 10_000);
          if (authTimer) clearTimeout(authTimer);
          authTimer = null;
          send(socket, { type: 'auth:ok', user });
          send(socket, { type: 'presence:list', userIds: initialPresence.userIds, roomOnlineCounts: initialRoomCounts });
          send(socket, { type: 'users:sync', users: initialRoster.users });
          const authServerNow = Date.now();
          for (const { peerId, session } of listActiveDmRadiosForUser(user.id)) {
            send(socket, {
              type: 'chat:radio',
              fromUserId: peerId,
              serverNow: authServerNow,
              state: session.state,
            });
          }
          if (becameOnline) {
            broadcastLocalPresence(socketId, user.id, true);
          }

          let pollTick = 0;
          pollTimer = setInterval(async () => {
            if (polling || !user || socket.readyState !== 1) return;
            polling = true;
            pollTick += 1;
            const runSlowChecks = pollTick === 1 || pollTick % 4 === 0;
            try {
              const now = new Date();
              const snapshot = await getCachedPresenceSnapshot();
              const onlineIds = snapshot.onlineSet;
              let presenceChanged = false;
              for (const id of onlineIds) {
                if (!previousOnlineIds.has(id)) {
                  presenceChanged = true;
                  send(socket, { type: 'presence:update', userId: id, online: true });
                }
              }
              for (const id of previousOnlineIds) {
                if (!onlineIds.has(id)) {
                  presenceChanged = true;
                  send(socket, { type: 'presence:update', userId: id, online: false });
                }
              }
              previousOnlineIds = new Set(onlineIds);
              const nextRoomCounts = roomCountsForUser(snapshot, user.id);
              const nextRoomCountsSig = nextRoomCounts.map(c => `${c.roomId}:${c.onlineCount}`).join(',');
              if (presenceChanged || nextRoomCountsSig !== lastRoomCountsSig) {
                lastRoomCountsSig = nextRoomCountsSig;
                send(socket, { type: 'presence:list', userIds: snapshot.userIds, roomOnlineCounts: nextRoomCounts });
              }

              if (runSlowChecks) {
                const roster = await getCachedUserRoster(user.id);
                if (roster.signature !== lastRosterSignature) {
                  lastRosterSignature = roster.signature;
                  send(socket, { type: 'users:sync', users: roster.users });
                }
              }

              const peer = localPeers.get(socketId);
              if (runSlowChecks) {
                const newMessages = await ChatMessage.find({
                  sentAt: { $gte: new Date(lastMessageAt.getTime() - 5_000) },
                  $or: [{ senderId: user.id }, { recipientId: user.id }],
                  expiresAt: { $gt: now }
                }).select('_id senderId recipientId senderUsername text effect media game replyTo sentAt expiresAt readAt')
                  .sort({ sentAt: 1, _id: 1 }).limit(100).lean();
                const unreadSenderIds = new Map<string, mongoose.Types.ObjectId>();
                for (const stored of newMessages) {
                  const messageId = stored._id.toString();
                  if (stored.sentAt > lastMessageAt) lastMessageAt = stored.sentAt;
                  if (!peer || rememberDeliveredId(peer, messageId)) {
                    const hydratedMedia = hydrateMessageMedia(stored.media as StoredMediaMeta | null);
                    const sanitizedGame = stored.game ? sanitizeGameForClient(stored.game as ChatGameState) : undefined;
                    if (sanitizedGame) {
                      lastGameSignatures.set(messageId, JSON.stringify(sanitizedGame));
                      if (!isGameFinished(sanitizedGame)) unfinishedGameIds.add(messageId);
                    }
                    send(socket, { type: 'chat:message', message: {
                      id: messageId, senderId: stored.senderId.toString(), senderUsername: stored.senderUsername,
                      recipientId: stored.recipientId.toString(), text: stored.text || '',
                      ...(stored.effect ? { effect: stored.effect } : {}),
                      ...(hydratedMedia ? { media: hydratedMedia } : {}),
                      ...(sanitizedGame ? { game: sanitizedGame } : {}),
                      replyTo: sanitizeReplyTo(stored.replyTo), sentAt: stored.sentAt.toISOString(),
                      ...(stored.expiresAt ? { expiresAt: stored.expiresAt.toISOString() } : {})
                    } });
                  }
                  if (stored.recipientId.toString() === user.id && stored.readAt == null) {
                    unreadSenderIds.set(stored.senderId.toString(), stored.senderId as mongoose.Types.ObjectId);
                  }
                }
                if (unreadSenderIds.size > 0) {
                  const counts = await ChatMessage.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
                    {
                      $match: {
                        recipientId: new mongoose.Types.ObjectId(user.id),
                        senderId: { $in: Array.from(unreadSenderIds.values()) },
                        readAt: null,
                        expiresAt: { $gt: now },
                      },
                    },
                    { $group: { _id: '$senderId', count: { $sum: 1 } } },
                  ]);
                  for (const row of counts) {
                    send(socket, { type: 'chat:unread', userId: row._id.toString(), unreadCount: row.count });
                  }
                }
              }

              const activeUserId = user.id;
              const nowMs = now.getTime();
              if (nowMs - lastRoomsFetchAt >= ROOM_MEMBERSHIP_CACHE_MS || lastRoomsFetchAt === 0) {
                const memberRooms = await getSharedUserRooms(user.id);
                cachedValidRooms = (memberRooms as Array<{
                  _id: mongoose.Types.ObjectId;
                  members: mongoose.Types.ObjectId[];
                  isStaff?: boolean;
                  roomType?: string;
                  passwordHash?: string;
                  passwordUpdatedAt?: Date | null;
                  passwordPasses?: Array<{ userId: mongoose.Types.ObjectId; grantedAt: Date }>;
                  scribble?: Record<string, unknown> | null;
                }>).filter(room => hasValidRoomPass(room, activeUserId));
                lastRoomsFetchAt = nowMs;
              }
              const validRooms = cachedValidRooms;
              const joinedRooms = validRooms.map(room => room._id);
              if (peer) {
                peer.joinedRooms = new Set(joinedRooms.map(id => id.toString()));
              }
              for (const room of validRooms) {
                const roomMeta = room as { roomType?: string; scribble?: Record<string, unknown> | null };
                if (roomMeta.roomType !== 'scribble' || !roomMeta.scribble) continue;
                const rid = room._id.toString();
                const scribblePublic = serializeScribbleState(roomMeta.scribble, activeUserId);
                const sig = JSON.stringify(scribblePublic);
                const prevSig = lastScribbleSignatures.get(rid);
                lastScribbleSignatures.set(rid, sig);
                if ((prevSig === undefined && scribblePublic.status === 'playing') || (prevSig !== undefined && prevSig !== sig)) {
                  send(socket, { type: 'scribble:event', roomId: rid, event: 'state', scribble: scribblePublic });
                  send(socket, { type: 'room:scribble:status', roomId: rid, status: scribblePublic.status });
                }
              }
              const newRoomMessages = runSlowChecks && joinedRooms.length
                ? (await Promise.all(joinedRooms.map(rid => getSharedRoomMessages(rid.toString(), now))))
                    .flat()
                    .filter(m => {
                      const sentAt = m.sentAt as Date | undefined;
                      return !sentAt || sentAt.getTime() >= lastRoomMessageAt.getTime() - 5_000;
                    })
                : [];
              for (const rawStored of newRoomMessages) {
                const stored = rawStored as {
                  _id: mongoose.Types.ObjectId;
                  roomId: mongoose.Types.ObjectId;
                  senderId: mongoose.Types.ObjectId;
                  senderUsername: string;
                  anonymous?: boolean;
                  text?: string;
                  media?: StoredMediaMeta | null;
                  game?: ChatGameState | null;
                  replyTo?: unknown;
                  sentAt: Date;
                };
                const messageId = stored._id.toString();
                if (stored.sentAt > lastRoomMessageAt) lastRoomMessageAt = stored.sentAt;
                if (!peer || rememberDeliveredId(peer, messageId)) {
                  const hydratedMedia = hydrateMessageMedia(stored.media as StoredMediaMeta | null);
                  const sanitizedGame = stored.game ? sanitizeGameForClient(stored.game as ChatGameState) : undefined;
                  if (sanitizedGame) {
                    lastGameSignatures.set(messageId, JSON.stringify(sanitizedGame));
                    if (!isGameFinished(sanitizedGame)) unfinishedGameIds.add(messageId);
                  }
                  const isAnonymous = Boolean((stored as { anonymous?: boolean }).anonymous);
                  send(socket, { type: 'room:message', roomId: stored.roomId.toString(), message: {
                    id: messageId,
                    senderId: isAnonymous && !user.isAdmin ? 'anonymous' : stored.senderId.toString(),
                    senderUsername: isAnonymous && !user.isAdmin ? 'Anonymous' : stored.senderUsername,
                    ...(isAnonymous ? { anonymous: true } : {}),
                    ...(isAnonymous && user.isAdmin ? { anonymousAuthorUsername: stored.senderUsername } : {}),
                    text: stored.text || '',
                    ...(hydratedMedia ? { media: hydratedMedia } : {}),
                    ...(sanitizedGame ? { game: sanitizedGame } : {}),
                    replyTo: sanitizeReplyTo(stored.replyTo), sentAt: stored.sentAt.toISOString()
                  } });
                }
              }

              // Sync active/recent game move updates across workers or serverless instances
              if (runSlowChecks || unfinishedGameIds.size > 0) {
                const [dmGames, roomGames] = await Promise.all([
                  ChatMessage.find({
                    $or: [{ senderId: user.id }, { recipientId: user.id }],
                    game: { $ne: null },
                    expiresAt: { $gt: now },
                  })
                    .sort({ sentAt: -1 })
                    .limit(20)
                    .lean(),
                  joinedRooms.length
                    ? ChatRoomMessage.find({
                        roomId: { $in: joinedRooms },
                        game: { $ne: null },
                        expiresAt: { $gt: now },
                      })
                        .sort({ sentAt: -1 })
                        .limit(20)
                        .lean()
                    : Promise.resolve([]),
                ]);

                const activeDmGameIds = new Set<string>();
                for (const g of dmGames) {
                  const gid = g._id.toString();
                  activeDmGameIds.add(gid);
                  knownGameTargets.set(gid, { peerIds: [g.senderId.toString(), g.recipientId.toString()] });
                  const sanitizedGame = g.game ? sanitizeGameForClient(g.game as ChatGameState) : undefined;
                  if (!sanitizedGame) continue;
                  if (isGameFinished(sanitizedGame)) unfinishedGameIds.delete(gid);
                  else unfinishedGameIds.add(gid);
                  const sig = JSON.stringify(sanitizedGame);
                  const prevSig = lastGameSignatures.get(gid);
                  lastGameSignatures.set(gid, sig);
                  if (prevSig !== undefined && prevSig !== sig) {
                    const hydratedMedia = hydrateMessageMedia(g.media as StoredMediaMeta | null);
                    send(socket, {
                      type: 'chat:message:updated',
                      message: {
                        id: gid,
                        senderId: g.senderId.toString(),
                        recipientId: g.recipientId.toString(),
                        senderUsername: g.senderUsername,
                        text: g.text || '',
                        ...(hydratedMedia ? { media: hydratedMedia } : {}),
                        game: sanitizedGame,
                        replyTo: sanitizeReplyTo(g.replyTo),
                        sentAt: g.sentAt.toISOString(),
                      },
                    });
                  }
                }

                const activeRoomGameIds = new Set<string>();
                for (const g of roomGames) {
                  const gid = g._id.toString();
                  activeRoomGameIds.add(gid);
                  knownGameTargets.set(gid, { roomId: g.roomId.toString() });
                  const sanitizedGame = g.game ? sanitizeGameForClient(g.game as ChatGameState) : undefined;
                  if (!sanitizedGame) continue;
                  if (isGameFinished(sanitizedGame)) unfinishedGameIds.delete(gid);
                  else unfinishedGameIds.add(gid);
                  const sig = JSON.stringify(sanitizedGame);
                  const prevSig = lastGameSignatures.get(gid);
                  lastGameSignatures.set(gid, sig);
                  if (prevSig !== undefined && prevSig !== sig) {
                    const hydratedMedia = hydrateMessageMedia(g.media as StoredMediaMeta | null);
                    send(socket, {
                      type: 'room:message:updated',
                      roomId: g.roomId.toString(),
                      message: {
                        id: gid,
                        senderId: g.senderId.toString(),
                        senderUsername: g.senderUsername,
                        text: g.text || '',
                        ...(hydratedMedia ? { media: hydratedMedia } : {}),
                        game: sanitizedGame,
                        replyTo: sanitizeReplyTo(g.replyTo),
                        sentAt: g.sentAt.toISOString(),
                        roomId: g.roomId.toString(),
                      },
                    });
                  }
                }

                // Emit live deletions if a previously seen game was deleted or auto-expired
                for (const [gid, target] of knownGameTargets.entries()) {
                  if (target.peerIds && !activeDmGameIds.has(gid)) {
                    knownGameTargets.delete(gid);
                    unfinishedGameIds.delete(gid);
                    lastGameSignatures.delete(gid);
                    send(socket, { type: 'chat:message:deleted', messageId: gid, peerIds: target.peerIds });
                  } else if (target.roomId && !activeRoomGameIds.has(gid)) {
                    knownGameTargets.delete(gid);
                    unfinishedGameIds.delete(gid);
                    lastGameSignatures.delete(gid);
                    send(socket, { type: 'room:message:deleted', roomId: target.roomId, messageId: gid });
                  }
                }
              }
              if (runSlowChecks) {
                const allBroadcasts = await getSharedAdminBroadcasts(now);
                const lastBroadcastTime = lastBroadcastId.getTimestamp().getTime();
                for (const rawBroadcast of allBroadcasts) {
                  const b = rawBroadcast as {
                    _id: mongoose.Types.ObjectId;
                    title?: string;
                    body: string;
                    sentByUsername: string;
                    sentAt: Date;
                  };
                  const bId = b._id.toString();
                  if (b._id.getTimestamp().getTime() <= lastBroadcastTime && bId <= lastBroadcastId.toString()) continue;
                  lastBroadcastId = new mongoose.Types.ObjectId(bId);
                  if (!peer || rememberDeliveredId(peer, `broadcast:${bId}`)) {
                    send(socket, {
                      type: 'admin:broadcast',
                      broadcast: {
                        id: bId,
                        title: b.title || 'Goszip Announcement',
                        body: b.body,
                        sentByUsername: b.sentByUsername,
                        sentAt: b.sentAt.toISOString(),
                      },
                    });
                  }
                }
              }
            } catch (error) {
              console.error('Chatroom realtime database poll failed:', error);
            } finally {
              polling = false;
            }
          }, pollIntervalMs);
        } catch (error) {
          console.error('Chatroom realtime auth failed:', error);
          send(socket, { type: 'chat:error', error: 'Realtime authentication failed.' });
          socket.close(1011, 'Realtime service unavailable');
        }
        return;
      }

      if (message.type === 'heartbeat') {
        const nowMs = Date.now();
        const wasStale = nowMs - lastClientHeartbeatAt >= PRESENCE_LEASE_MS;
        lastClientHeartbeatAt = nowMs;
        const restored = presenceRegistry.touchHeartbeat(socketId, nowMs);
        if (!restored) {
          presenceRegistry.registerSocket({
            userId: user.id,
            username: user.username,
            socketId,
            now: nowMs,
          });
        }
        if (wasStale || !restored) {
          invalidatePresenceCache();
          if (!restored) {
            broadcastLocalPresence(socketId, user.id, true);
          }
        }
        return;
      }

      if (message.type === 'room:join' && typeof message.roomId === 'string' && mongoose.isValidObjectId(message.roomId)) {
        try {
          await connectDB();
          const roomDoc = await ChatRoom.findOne({
            _id: message.roomId,
            deletedAt: null,
            $or: [{ members: user.id }, { visibility: 'public', isStaff: { $ne: true } }],
          })
            .select('_id members visibility isStaff roomType scribble passwordHash passwordUpdatedAt passwordPasses')
            .lean();
          if (roomDoc && hasValidRoomPass(roomDoc, user.id)) {
            localPeers.get(socketId)?.joinedRooms.add(message.roomId);
            presenceRegistry.setActiveRoom(socketId, message.roomId);
            lastRoomsFetchAt = 0;
            invalidateSharedUserRooms(user.id);
            invalidatePresenceCache();
            const roomMeta = roomDoc as { roomType?: string; scribble?: Record<string, unknown> | null };
            if (roomMeta.roomType === 'scribble' && roomMeta.scribble) {
              const scribblePublic = serializeScribbleState(roomMeta.scribble, user.id);
              lastScribbleSignatures.set(message.roomId, JSON.stringify(scribblePublic));
              send(socket, { type: 'scribble:event', roomId: message.roomId, event: 'state', scribble: scribblePublic });
              send(socket, { type: 'room:scribble:status', roomId: message.roomId, status: scribblePublic.status });
            }
          }
        } catch (error) {
          console.error('Unable to join live room:', error);
        }
        return;
      }

      if (message.type === 'media:live') {
        const peer = localPeers.get(socketId);
        const mediaId = typeof message.mediaId === 'string' ? message.mediaId.slice(0, 64) : '';
        const mimeType = typeof message.mimeType === 'string' ? message.mimeType.toLowerCase() : '';
        const payload = typeof message.payload === 'string' ? message.payload : '';
        const roomId = typeof message.roomId === 'string' && mongoose.isValidObjectId(message.roomId) ? message.roomId : '';
        const recipientId = typeof message.recipientId === 'string' && mongoose.isValidObjectId(message.recipientId) ? message.recipientId : '';
        const kind = mimeType.startsWith('image/') ? 'image' : mimeType.startsWith('audio/') ? 'audio' : '';
        const approxBytes = Math.floor(payload.length * 3 / 4);
        if (!peer || !mediaId || !kind || !allowedMediaTypes.has(mimeType) || !payload || approxBytes > liveMediaMaxBytes || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) {
          send(socket, { type: 'media:status', mediaId, success: false, error: 'Choose a supported image or audio file under 1 MB.' });
          return;
        }
        if ((!roomId && (!recipientId || recipientId === user.id)) || (Boolean(roomId) === Boolean(recipientId))) {
          send(socket, { type: 'media:status', mediaId, success: false, error: 'Choose a valid chat for this live media.' });
          return;
        }
        if (roomId) {
          const activeMembership = peer.joinedRooms.has(roomId) && await ChatRoom.exists({ _id: roomId, members: user.id, deletedAt: null });
          if (!activeMembership) {
            send(socket, { type: 'media:status', mediaId, success: false, error: 'Join an active room before sharing media.' });
            return;
          }
        }
        const targets = [...localPeers.entries()].filter(([id, candidate]) => id !== socketId && candidate.socket.readyState === 1 && (roomId
          ? candidate.joinedRooms.has(roomId)
          : candidate.userId === recipientId));
        if (!targets.length) {
          send(socket, { type: 'media:status', mediaId, success: false, error: 'They are not reachable on this live connection. The file was not saved anywhere.' });
          return;
        }
        const media = { id: mediaId, kind, mimeType, name: typeof message.name === 'string' ? message.name.replace(/[<>\r\n]/g, '').slice(0, 80) : 'Shared media', payload };
        for (const [, target] of targets) send(target.socket, { type: 'media:live', media, roomId: roomId || null, recipientId: recipientId || null, senderId: user.id, senderUsername: user.username, sentAt: new Date().toISOString() });
        send(socket, { type: 'media:status', mediaId, success: true });
        return;
      }

      if (message.type === 'chat:send') {
        const recipientId = typeof message.recipientId === 'string' ? message.recipientId : '';
        const text = typeof message.text === 'string' ? message.text.trim() : '';
        const clientId = typeof message.clientId === 'string' ? message.clientId : '';
        if (!mongoose.isValidObjectId(recipientId) || recipientId === user.id) {
          send(socket, { type: 'chat:sent', clientId, success: false, error: 'Invalid recipient.' });
          return;
        }
        if (!text || text.length > 2000) {
          send(socket, { type: 'chat:sent', clientId, success: false, error: 'Messages must be between 1 and 2000 characters.' });
          return;
        }

        try {
          await connectDB();
          const recipient = await User.findById(recipientId).select('_id status username').lean() as { _id: mongoose.Types.ObjectId; status?: string; username: string } | null;
          if (!recipient) {
            send(socket, { type: 'chat:sent', clientId, success: false, error: 'User not found.' });
            return;
          }
          if (recipient.status === 'dnd') {
            const peerSentFirst = await ChatMessage.exists({
              senderId: recipient._id,
              recipientId: user.id,
              expiresAt: { $gt: new Date() },
            });
            if (!peerSentFirst) {
              send(socket, {
                type: 'chat:sent',
                clientId,
                success: false,
                error: 'This user is on DND. Ask them in the Lounge first — that is the only way to contact them until they message you here.',
              });
              return;
            }
          }
          await ChatMessage.create({ senderId: user.id, senderUsername: user.username, recipientId, text });
          void createLiveBotAutoReply({
              botUserId: recipient._id.toString(),
              botUsername: recipient.username,
              recipientId: user.id,
              message: text,
            }).catch(error => {
              console.error('Live bot realtime greeting reply failed:', error);
            });
          send(socket, { type: 'chat:sent', clientId, success: true });
        } catch (error) {
          console.error('Unable to save Chatroom message:', error);
          send(socket, { type: 'chat:sent', clientId, success: false, error: 'Message could not be saved.' });
        }
        return;
      }

      if (message.type === 'chat:active') {
        const peerId = typeof message.userId === 'string' && mongoose.isValidObjectId(message.userId) && message.userId !== user.id
          ? message.userId
          : '';
        presenceRegistry.setActiveConversation(socketId, peerId);
        return;
      }

      if (message.type === 'chat:read' && typeof message.userId === 'string' && mongoose.isValidObjectId(message.userId)) {
        try {
          await connectDB();
          await ChatMessage.updateMany({ senderId: message.userId, recipientId: user.id, readAt: null, expiresAt: { $gt: new Date() } }, { $set: { readAt: new Date() } });
        } catch (error) {
          console.error('Unable to mark Chatroom messages as read:', error);
        }
        return;
      }

      if (message.type === 'chat:notify' && typeof message.messageId === 'string' && mongoose.isValidObjectId(message.messageId)) {
        try {
          await connectDB();
          const stored = await ChatMessage.findById(message.messageId).lean();
          if (!stored) return;
          const senderId = stored.senderId.toString();
          const recipientId = stored.recipientId.toString();
          if (senderId !== user.id && recipientId !== user.id) return;
          const hydratedMedia = hydrateMessageMedia(stored.media as StoredMediaMeta | null);
          const sanitizedGame = stored.game ? sanitizeGameForClient(stored.game as ChatGameState) : undefined;
          const payload = {
            id: stored._id.toString(),
            senderId,
            recipientId,
            senderUsername: stored.senderUsername,
            text: stored.text || '',
            ...(stored.effect ? { effect: stored.effect } : {}),
            ...(hydratedMedia ? { media: hydratedMedia } : {}),
            ...(sanitizedGame ? { game: sanitizedGame } : {}),
            replyTo: sanitizeReplyTo(stored.replyTo),
            sentAt: stored.sentAt.toISOString(),
            ...(stored.expiresAt ? { expiresAt: stored.expiresAt.toISOString() } : {}),
          };
          const eventType = message.updated ? 'chat:message:updated' : 'chat:message';
          for (const targetPeer of localPeers.values()) {
            if (targetPeer.userId === senderId || targetPeer.userId === recipientId) {
              if (message.updated || rememberDeliveredId(targetPeer, payload.id)) {
                send(targetPeer.socket, { type: eventType, message: payload });
              }
            }
          }
        } catch (error) {
          console.error('Unable to relay chat:notify over socket:', error);
        }
        return;
      }

      if (
        message.type === 'room:notify' &&
        typeof message.roomId === 'string' &&
        mongoose.isValidObjectId(message.roomId) &&
        typeof message.messageId === 'string' &&
        mongoose.isValidObjectId(message.messageId)
      ) {
        try {
          await connectDB();
          const stored = await ChatRoomMessage.findOne({ _id: message.messageId, roomId: message.roomId }).lean();
          if (!stored) return;
          const hydratedMedia = hydrateMessageMedia(stored.media as StoredMediaMeta | null);
          const sanitizedGame = stored.game ? sanitizeGameForClient(stored.game as ChatGameState) : undefined;
          const isAnonymous = Boolean((stored as { anonymous?: boolean }).anonymous);
          const rid = stored.roomId.toString();
          const eventType = message.updated ? 'room:message:updated' : 'room:message';
          for (const targetPeer of localPeers.values()) {
            if (targetPeer.joinedRooms.has(rid)) {
              if (message.updated || rememberDeliveredId(targetPeer, stored._id.toString())) {
                send(targetPeer.socket, {
                  type: eventType,
                  roomId: rid,
                  message: {
                    id: stored._id.toString(),
                    senderId: isAnonymous && !targetPeer.isAdmin ? 'anonymous' : stored.senderId.toString(),
                    senderUsername: isAnonymous && !targetPeer.isAdmin ? 'Anonymous' : stored.senderUsername,
                    ...(isAnonymous ? { anonymous: true } : {}),
                    ...(isAnonymous && targetPeer.isAdmin ? { anonymousAuthorUsername: stored.senderUsername } : {}),
                    text: stored.text || '',
                    ...(hydratedMedia ? { media: hydratedMedia } : {}),
                    ...(sanitizedGame ? { game: sanitizedGame } : {}),
                    replyTo: sanitizeReplyTo(stored.replyTo),
                    sentAt: stored.sentAt.toISOString(),
                    roomId: rid,
                  },
                });
              }
            }
          }
        } catch (error) {
          console.error('Unable to relay room:notify over socket:', error);
        }
        return;
      }

      if (message.type === 'time:ping') {
        send(socket, {
          type: 'time:pong',
          clientSentAt: typeof message.clientSentAt === 'number' ? message.clientSentAt : 0,
          serverNow: Date.now(),
        });
        return;
      }

      if (
        message.type === 'dm:youtube:sync' &&
        typeof message.recipientId === 'string' &&
        mongoose.isValidObjectId(message.recipientId) &&
        message.sync &&
        typeof message.sync === 'object'
      ) {
        const serverNow = Date.now();
        for (const peer of localPeers.values()) {
          if (peer.userId === message.recipientId) {
            send(peer.socket, {
              type: 'dm:youtube:sync',
              fromUserId: user.id,
              fromUsername: user.username,
              serverNow,
              sync: message.sync,
            });
          }
        }
        return;
      }

      if (
        message.type === 'chat:radio' &&
        typeof message.recipientId === 'string' &&
        mongoose.isValidObjectId(message.recipientId) &&
        message.state &&
        typeof message.state === 'object'
      ) {
        const serverNow = Date.now();
        setActiveDmRadio(user.id, message.recipientId, user.id, message.state as Record<string, unknown>);
        for (const [peerSocketId, peer] of localPeers.entries()) {
          if (peer.userId === message.recipientId) {
            send(peer.socket, {
              type: 'chat:radio',
              fromUserId: user.id,
              serverNow,
              state: message.state,
            });
          } else if (peer.userId === user.id && peerSocketId !== socketId) {
            send(peer.socket, {
              type: 'chat:radio',
              fromUserId: message.recipientId,
              serverNow,
              state: message.state,
            });
          }
        }
        return;
      }

      if (
        message.type === 'chat:radio:stop' &&
        typeof message.recipientId === 'string' &&
        mongoose.isValidObjectId(message.recipientId)
      ) {
        const serverNow = Date.now();
        clearActiveDmRadio(user.id, message.recipientId);
        for (const [peerSocketId, peer] of localPeers.entries()) {
          if (peer.userId === message.recipientId) {
            send(peer.socket, {
              type: 'chat:radio:stop',
              fromUserId: user.id,
              serverNow,
            });
          } else if (peer.userId === user.id && peerSocketId !== socketId) {
            send(peer.socket, {
              type: 'chat:radio:stop',
              fromUserId: message.recipientId,
              serverNow,
            });
          }
        }
        return;
      }

      if (
        message.type === 'chat:radio:sync' &&
        typeof message.peerId === 'string' &&
        mongoose.isValidObjectId(message.peerId)
      ) {
        const serverNow = Date.now();
        const session = getActiveDmRadio(user.id, message.peerId);
        if (session) {
          send(socket, {
            type: 'chat:radio',
            fromUserId: message.peerId,
            serverNow,
            state: session.state,
          });
        } else {
          send(socket, {
            type: 'chat:radio:stop',
            fromUserId: message.peerId,
            serverNow,
          });
        }
        return;
      }

      if (
        message.type === 'room:radio' &&
        typeof message.roomId === 'string' &&
        mongoose.isValidObjectId(message.roomId) &&
        message.state &&
        typeof message.state === 'object'
      ) {
        const peerSelf = localPeers.get(socketId);
        if (!peerSelf || !peerSelf.joinedRooms.has(message.roomId)) return;
        const serverNow = Date.now();
        for (const [peerId, peer] of localPeers.entries()) {
          if (peerId !== socketId && peer.joinedRooms.has(message.roomId)) {
            send(peer.socket, {
              type: 'room:radio',
              roomId: message.roomId,
              fromUserId: user.id,
              serverNow,
              state: message.state,
            });
          }
        }
        return;
      }

      if (message.type === 'chat:typing' && typeof message.recipientId === 'string' && mongoose.isValidObjectId(message.recipientId)) {
        const isTyping = Boolean(message.isTyping);
        const mode = message.mode === 'recording' ? 'recording' : 'typing';
        for (const peer of localPeers.values()) {
          if (peer.userId === message.recipientId) {
            send(peer.socket, { type: 'chat:typing', userId: user.id, username: user.username, isTyping, mode });
          }
        }
        return;
      }

      if (
        message.type === 'chat:react' &&
        typeof message.recipientId === 'string' &&
        mongoose.isValidObjectId(message.recipientId) &&
        typeof message.messageId === 'string' &&
        typeof message.emoji === 'string' &&
        ['❤️', '😂', '🔥', '👀', '👏'].includes(message.emoji)
      ) {
        for (const peer of localPeers.values()) {
          if (peer.userId === message.recipientId || peer.userId === user.id) {
            send(peer.socket, {
              type: 'chat:react',
              messageId: message.messageId,
              emoji: message.emoji,
              userId: user.id,
              username: user.username,
            });
          }
        }
        return;
      }

      if (
        message.type === 'room:react' &&
        typeof message.roomId === 'string' &&
        mongoose.isValidObjectId(message.roomId) &&
        typeof message.messageId === 'string' &&
        typeof message.emoji === 'string' &&
        ['❤️', '😂', '🔥', '👀', '👏'].includes(message.emoji)
      ) {
        const peerSelf = localPeers.get(socketId);
        if (!peerSelf || !peerSelf.joinedRooms.has(message.roomId)) return;
        for (const peer of localPeers.values()) {
          if (peer.joinedRooms.has(message.roomId)) {
            send(peer.socket, {
              type: 'room:react',
              roomId: message.roomId,
              messageId: message.messageId,
              emoji: message.emoji,
              userId: user.id,
              username: user.username,
            });
          }
        }
        return;
      }

      if (message.type === 'room:typing' && typeof message.roomId === 'string' && mongoose.isValidObjectId(message.roomId)) {
        const peerSelf = localPeers.get(socketId);
        if (!peerSelf) return;
        if (!peerSelf.joinedRooms.has(message.roomId)) {
          try {
            await connectDB();
            const roomDoc = await ChatRoom.findOne({
              _id: message.roomId,
              deletedAt: null,
              $or: [{ members: user.id }, { visibility: 'public', isStaff: { $ne: true } }],
            })
              .select('_id members visibility isStaff passwordHash passwordUpdatedAt passwordPasses')
              .lean();
            if (!roomDoc || !hasValidRoomPass(roomDoc, user.id)) return;
            peerSelf.joinedRooms.add(message.roomId);
          } catch {
            return;
          }
        }
        const isTyping = Boolean(message.isTyping);
        const mode = message.mode === 'recording' ? 'recording' : 'typing';
        for (const [peerId, peer] of localPeers.entries()) {
          if (peerId !== socketId && peer.joinedRooms.has(message.roomId)) {
            send(peer.socket, { type: 'room:typing', roomId: message.roomId, userId: user.id, username: user.username, isTyping, mode });
          }
        }
        return;
      }

      if (
        message.type === 'live:join' &&
        typeof message.roomId === 'string' &&
        /^[a-zA-Z0-9_-]{4,64}$/.test(message.roomId)
      ) {
        const peerSelf = localPeers.get(socketId);
        if (!peerSelf) return;
        const roomId = message.roomId;
        let roomPeers = liveRooms.get(roomId);
        if (!roomPeers) {
          roomPeers = new Map();
          liveRooms.set(roomId, roomPeers);
        }
        const peerState = {
          socketId,
          userId: user.id,
          username: user.username,
          audio: Boolean(message.audio),
          video: Boolean(message.video),
          screen: Boolean(message.screen),
        };
        const existingPeers = [...roomPeers.values()].filter(p => p.socketId !== socketId);
        roomPeers.set(socketId, peerState);
        presenceRegistry.setInLiveGame(socketId, true);
        invalidatePresenceCache();
        send(socket, { type: 'live:peers', roomId, selfSocketId: socketId, peers: existingPeers });
        for (const other of existingPeers) {
          const target = localPeers.get(other.socketId);
          if (target) {
            send(target.socket, { type: 'live:peer-joined', roomId, peer: peerState });
          }
        }
        return;
      }

      if (message.type === 'live:leave' && typeof message.roomId === 'string') {
        removePeerFromLiveRoom(message.roomId, socketId);
        presenceRegistry.setInLiveGame(socketId, false);
        invalidatePresenceCache();
        return;
      }

      if (message.type === 'live:state' && typeof message.roomId === 'string') {
        const roomPeers = liveRooms.get(message.roomId);
        const current = roomPeers?.get(socketId);
        if (!roomPeers || !current) return;
        const updated = {
          ...current,
          audio: typeof message.audio === 'boolean' ? message.audio : current.audio,
          video: typeof message.video === 'boolean' ? message.video : current.video,
          screen: typeof message.screen === 'boolean' ? message.screen : current.screen,
        };
        roomPeers.set(socketId, updated);
        for (const [peerSocketId] of roomPeers) {
          if (peerSocketId === socketId) continue;
          const target = localPeers.get(peerSocketId);
          if (target) {
            send(target.socket, { type: 'live:state', roomId: message.roomId, peer: updated });
          }
        }
        return;
      }

      if (
        message.type === 'rtc:signal' &&
        typeof message.roomId === 'string' &&
        typeof message.targetSocketId === 'string' &&
        message.signal
      ) {
        const directTarget = localPeers.get(message.targetSocketId);
        if (directTarget) {
          send(directTarget.socket, {
            type: 'rtc:signal',
            roomId: message.roomId,
            fromSocketId: socketId,
            fromUserId: user.id,
            fromUsername: user.username,
            signal: message.signal,
          });
        } else {
          const roomPeers = liveRooms.get(message.roomId);
          if (roomPeers) {
            for (const [peerSocketId, peerState] of roomPeers) {
              if (peerState.userId === message.targetSocketId) {
                const target = localPeers.get(peerSocketId);
                if (target) {
                  send(target.socket, {
                    type: 'rtc:signal',
                    roomId: message.roomId,
                    fromSocketId: socketId,
                    fromUserId: user.id,
                    fromUsername: user.username,
                    signal: message.signal,
                  });
                }
              }
            }
          }
        }
        return;
      }

      if (message.type === 'watch:sync' && typeof message.roomId === 'string' && message.sync) {
        const roomPeers = liveRooms.get(message.roomId);
        if (!roomPeers) return;
        const serverNow = Date.now();
        for (const [peerSocketId] of roomPeers) {
          if (peerSocketId === socketId) continue;
          const target = localPeers.get(peerSocketId);
          if (target) {
            send(target.socket, {
              type: 'watch:sync',
              roomId: message.roomId,
              fromUserId: user.id,
              fromUsername: user.username,
              serverNow,
              sync: message.sync,
            });
          }
        }
        return;
      }

      if (message.type === 'live:bubble' && typeof message.roomId === 'string' && message.bubble) {
        const roomPeers = liveRooms.get(message.roomId);
        if (!roomPeers) return;
        for (const [peerSocketId] of roomPeers) {
          if (peerSocketId === socketId) continue;
          const target = localPeers.get(peerSocketId);
          if (target) {
            send(target.socket, {
              type: 'live:bubble',
              roomId: message.roomId,
              bubble: message.bubble,
            });
          }
        }
        return;
      }

      if (
        message.type === 'game:sync:request' &&
        typeof message.roomId === 'string' &&
        /^[a-zA-Z0-9_-]{4,64}$/.test(message.roomId)
      ) {
        const snapshot = getLiveGameState(message.roomId);
        if (snapshot && snapshot.state) {
          send(socket, {
            type: 'game:state',
            roomId: message.roomId,
            fromUserId: user.id,
            fromUsername: user.username,
            version: snapshot.version,
            serverNow: Date.now(),
            payload: snapshot.state,
          });
        }
        return;
      }

      if (
        (message.type === 'game:state' || message.type === 'game:action') &&
        typeof message.roomId === 'string' &&
        /^[a-zA-Z0-9_-]{4,64}$/.test(message.roomId) &&
        message.payload &&
        typeof message.payload === 'object'
      ) {
        const serializedLen = JSON.stringify(message.payload).length;
        if (serializedLen > (message.type === 'game:state' ? 32_768 : 8_192)) return;

        let roomPeers = liveRooms.get(message.roomId);
        if (!roomPeers) {
          roomPeers = new Map();
          liveRooms.set(message.roomId, roomPeers);
        }
        if (!roomPeers.has(socketId)) {
          roomPeers.set(socketId, {
            socketId,
            userId: user.id,
            username: user.username,
            audio: false,
            video: false,
            screen: false,
          });
        }

        const payloadObj = message.payload as Record<string, unknown>;
        if (message.type === 'game:action') {
          const actionId = typeof payloadObj.actionId === 'string' ? payloadObj.actionId : undefined;
          if (!acceptLiveGameAction(message.roomId, actionId)) {
            return;
          }
        }

        let broadcastVersion: number | undefined;
        if (message.type === 'game:state') {
          const recorded = recordLiveGameState(message.roomId, payloadObj);
          if (!recorded.accepted) {
            return;
          }
          broadcastVersion = recorded.snapshot.version;
        }

        const safePayload =
          message.type === 'game:action'
            ? { ...payloadObj, actorUserId: user.id }
            : payloadObj;

        for (const [peerSocketId] of roomPeers) {
          if (peerSocketId === socketId) continue;
          const target = localPeers.get(peerSocketId);
          if (target) {
            send(target.socket, {
              type: message.type,
              roomId: message.roomId,
              fromUserId: user.id,
              fromUsername: user.username,
              ...(typeof broadcastVersion === 'number' ? { version: broadcastVersion } : {}),
              serverNow: Date.now(),
              payload: safePayload,
            });
          }
        }
        return;
      }

      if (
        (message.type === 'radio:join' || message.type === 'radio:leave' || message.type === 'radio:command') &&
        typeof message.sessionKey === 'string'
      ) {
        const sessionKey = message.sessionKey;
        const isRoomSession = sessionKey.startsWith('room:');
        const isDmSession = sessionKey.startsWith('dm:');
        if (!isRoomSession && !isDmSession) return;

        let targetRoomId = '';
        let dmParticipantIds: [string, string] | null = null;

        if (isRoomSession) {
          targetRoomId = sessionKey.slice(5);
          if (!/^[a-zA-Z0-9_-]{4,64}$/.test(targetRoomId)) return;
        } else {
          const parts = sessionKey.slice(3).split(':');
          if (parts.length !== 2 || !parts.every(id => mongoose.isValidObjectId(id))) return;
          if (!parts.includes(user.id)) return;
          dmParticipantIds = [parts[0], parts[1]];
        }

        const broadcastRadioToSession = (statePayload: unknown) => {
          const serverNow = Date.now();
          if (isRoomSession) {
            const delivered = new Set<string>();
            const roomPeers = liveRooms.get(targetRoomId);
            if (roomPeers) {
              for (const [peerSocketId] of roomPeers) {
                const target = localPeers.get(peerSocketId);
                if (target) {
                  delivered.add(peerSocketId);
                  send(target.socket, { type: 'radio:state', sessionKey, serverNow, state: statePayload });
                }
              }
            }
            for (const [peerSocketId, peer] of localPeers.entries()) {
              if (!delivered.has(peerSocketId) && peer.joinedRooms.has(targetRoomId)) {
                delivered.add(peerSocketId);
                send(peer.socket, { type: 'radio:state', sessionKey, serverNow, state: statePayload });
              }
            }
            if (delivered.size === 0) {
              send(socket, { type: 'radio:state', sessionKey, serverNow, state: statePayload });
            }
          } else if (dmParticipantIds) {
            for (const peer of localPeers.values()) {
              if (dmParticipantIds.includes(peer.userId)) {
                send(peer.socket, { type: 'radio:state', sessionKey, serverNow, state: statePayload });
              }
            }
          }
        };

        if (message.type === 'radio:join') {
          const preferredPlaylistId = typeof message.playlistId === 'string' ? message.playlistId : undefined;
          const { state } = radioSessionEngine.joinSession({
            sessionKey,
            socketId,
            context: isRoomSession ? 'room' : 'personal',
            hostUsername: user.username,
            playlistId: preferredPlaylistId,
          });
          send(socket, { type: 'radio:state', sessionKey, serverNow: Date.now(), state });
          return;
        }

        if (message.type === 'radio:leave') {
          radioSessionEngine.leaveSession(sessionKey, socketId);
          return;
        }

        if (message.type === 'radio:command' && message.command && typeof message.command === 'object') {
          const cmd = message.command as RadioCommand;
          const result = radioSessionEngine.applyCommand(sessionKey, {
            ...cmd,
            actorUsername: user.username,
          });
          if (result.state && result.changed) {
            broadcastRadioToSession(result.state);
          }
          return;
        }
        return;
      }

      if (message.type === 'wb:event' && typeof message.roomId === 'string' && message.event) {
        const roomPeers = liveRooms.get(message.roomId);
        if (!roomPeers) return;
        for (const [peerSocketId] of roomPeers) {
          if (peerSocketId === socketId) continue;
          const target = localPeers.get(peerSocketId);
          if (target) {
            send(target.socket, {
              type: 'wb:event',
              roomId: message.roomId,
              fromUserId: user.id,
              event: message.event,
            });
          }
        }
        return;
      }

      if (message.type === 'wb:toggle' && typeof message.roomId === 'string') {
        const roomPeers = liveRooms.get(message.roomId);
        if (!roomPeers) return;
        const open = Boolean(message.open);
        for (const [peerSocketId] of roomPeers) {
          if (peerSocketId === socketId) continue;
          const target = localPeers.get(peerSocketId);
          if (target) {
            send(target.socket, {
              type: 'wb:toggle',
              roomId: message.roomId,
              fromUserId: user.id,
              open,
            });
          }
        }
        return;
      }

      if (
        message.type === 'live:invite' &&
        typeof message.targetUserId === 'string' &&
        typeof message.roomCode === 'string' &&
        typeof message.mode === 'string'
      ) {
        const roomCode = message.roomCode.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        const mode = ['watch', 'video', 'voice', 'whiteboard', 'uno', 'ludo', 'space', 'snakes'].includes(message.mode)
          ? message.mode
          : 'video';
        if (!roomCode || !mongoose.isValidObjectId(message.targetUserId) || message.targetUserId === user.id) return;
        try {
          await connectDB();
          const targetAccount = (await User.findById(message.targetUserId).select('_id status').lean()) as {
            _id: mongoose.Types.ObjectId;
            status?: string;
          } | null;
          if (!targetAccount) return;
          if (targetAccount.status === 'dnd') {
            const peerSentFirst = await ChatMessage.exists({
              senderId: targetAccount._id,
              recipientId: user.id,
              expiresAt: { $gt: new Date() },
            });
            if (!peerSentFirst) {
              send(socket, {
                type: 'live:invite:status',
                success: false,
                targetUserId: message.targetUserId,
                error: 'User is on DND. Ask them in the Lounge first.',
              });
              return;
            }
          }
          for (const peer of localPeers.values()) {
            if (peer.userId === message.targetUserId) {
              send(peer.socket, {
                type: 'live:invite',
                fromUserId: user.id,
                fromUsername: user.username,
                roomCode,
                mode,
                sentAt: new Date().toISOString(),
              });
            }
          }
          send(socket, { type: 'live:invite:status', success: true, targetUserId: message.targetUserId });
        } catch {
          send(socket, {
            type: 'live:invite:status',
            success: false,
            targetUserId: message.targetUserId,
            error: 'Unable to send invite right now.',
          });
        }
        return;
      }
    });

    webSocket.on('close', async () => {
      if (authTimer) clearTimeout(authTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (!user) return;
      radioSessionEngine.removeSocketFromAll(socketId);
      const { wentOffline } = presenceRegistry.unregisterSocket(socketId);
      removePeerFromAllLiveRooms(socketId);
      localPeers.delete(socketId);
      if (wentOffline) {
        invalidatePresenceCache();
        broadcastLocalPresence(socketId, user.id, false);
        try {
          await connectDB();
          await User.updateOne({ _id: user.id }, { $set: { lastActive: new Date() } });
        } catch (error) {
          console.error('Chatroom lastActive cleanup failed:', error);
        }
      }
    });
}
