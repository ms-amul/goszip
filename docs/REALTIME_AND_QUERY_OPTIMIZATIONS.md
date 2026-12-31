# GosZip — Realtime, Presence, Theme & Query Optimizations

Tracking checklist for the 25 targeted optimizations across Theme, Realtime/Polling, Presence, API Routes, and Live/DM YouTube sync.

## A) Theme: Refresh/load only (no realtime theme push)
- [x] **1.** Remove theme broadcast call (`broadcastThemeUpdated`) and unused import in `src/app/api/admin/theme/route.ts`.
- [x] **2.** Remove client WS `theme:updated` handler in `src/app/components/ChatRoom.tsx`.
- [x] **3.** Remove server-side per-socket `SiteTheme` DB polling in `src/lib/realtimeSocketHandler.ts`.
- [x] **4.** Keep initial theme fetch with ETag/revalidation (`cache: 'no-cache'` in `src/app/components/ChatRoom.tsx` and `Cache-Control: public, max-age=0, must-revalidate` in `src/app/api/theme/route.ts`).

## B) Realtime/polling cost cuts
- [x] **5.** Raise poll interval (`DEFAULT_POLL_INTERVAL_MS = 12_000` in `src/lib/realtimeSocketHandler.ts` and `pollIntervalMs: 12_000` in `server.ts`).
- [x] **6.** Gate backup `ChatMessage` and `ChatRoomMessage` DB polls in `src/lib/realtimeSocketHandler.ts` behind `runSlowChecks` (every 4th tick / initial tick), relying on instant `localPeers` socket relay.
- [x] **7.** Cache room membership (`ROOM_MEMBERSHIP_CACHE_MS = 20_000`) per socket in `src/lib/realtimeSocketHandler.ts`.
- [x] **8.** Batch DM unread counts via a single `ChatMessage.aggregate` instead of per-message `countDocuments` in `src/lib/realtimeSocketHandler.ts`.
- [x] **9.** Conditionalize game rescan in `src/lib/realtimeSocketHandler.ts` to `runSlowChecks || knownGameTargets.size > 0`.
- [x] **10.** Add WS handshake-failure cutoff (`consecutiveHandshakeFailures >= 5`) in `src/app/components/ChatRoom.tsx` (also respected by `keepaliveWorker` and reset on `auth:ok` / `onResume`).
- [x] **11.** Increase outage `fallbackSyncTimer` interval from `8_000ms` to `20_000ms` in `src/app/components/ChatRoom.tsx`.
- [x] **12.** Coalesce concurrent requests and throttle `syncUsersList` (`15_000ms` cooldown) in `src/app/components/ChatRoom.tsx`.

## C) Presence optimization
- [x] **13.** Debounce duplicate `POST /api/chat/presence` bursts (`300ms`) on room/DM switches in `src/app/components/ChatRoom.tsx`.
- [x] **14.** Remove forced presence cache refresh (`getCachedPresenceSnapshot(true)` -> `getCachedPresenceSnapshot()`) in `src/app/api/chat/presence/route.ts`.
- [x] **15.** Increase cache TTLs in `src/lib/presenceCache.ts` (`PRESENCE_CACHE_TTL_MS = 10_000`, `ROSTER_CACHE_TTL_MS = 30_000`).
- [x] **16.** Cache room membership metadata (`PRESENCE_ROOMS_CACHE_TTL_MS = 30_000`) and index online users by `activeRoomId` to avoid full `ChatRoom` scans and per-room `Set` rebuilds in `src/lib/presenceCache.ts`.

## D) API route query reductions
- [x] **17.** Skip `ensureStaffRoomMembership` for non-admin users in `src/app/api/chat/rooms/route.ts`.
- [x] **18.** Use `getCachedUserRoster` on the default `GET /api/chat/users` path in `src/app/api/chat/users/route.ts`.
- [x] **19.** Cache `LiveBot` lookup (`30_000ms` TTL) and skip when `pageUsers` is empty in `src/app/api/chat/users/route.ts`.
- [x] **20.** Skip `User.findById` peer lookup on `GET /api/chat/conversations/[userId]` in `src/app/api/chat/conversations/[userId]/route.ts`.
- [x] **21.** Add `Cache-Control: private, max-age=15, stale-while-revalidate=30` and `.lean()` on `GET /api/auth/session` in `src/app/api/auth/session/route.ts`.

## E) Game/live-event specific
- [x] **22.** Reduce whiteboard/live fallback poll aggressiveness (`12_000ms` when WS open, `2_500ms` when disconnected, skipped when tab hidden) in `src/app/components/live/LiveStudioClient.tsx`.
- [x] **23.** Lower periodic roster/room sync frequency from `45_000ms` to `120_000ms` (and skip when tab hidden) in `src/app/components/live/LiveStudioClient.tsx`.
- [x] **24.** Throttle `LiveRoomPeer.updateOne` heartbeat writes (`PEER_HEARTBEAT_THROTTLE_MS = 15_000`) in `src/app/api/live/signal/route.ts`.
- [x] **25.** Skip redundant DM YouTube fallback polling when WS is connected and use `6_000ms` when disconnected in `src/app/components/ChatRoom.tsx`.
