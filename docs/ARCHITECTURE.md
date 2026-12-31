# GosZip — System Architecture & Feature Design

GosZip is a real-time chat, media, music, and multiplayer live-studio platform built with **Next.js 16**, **React 19**, **MongoDB/Mongoose**, and a **native `ws` WebSocket server** (`server.ts`).

---

## 1. Hybrid Deployment & Network Topology

GosZip supports running both as a unified single-instance Node.js server on **Fly.io** and in a **hybrid Vercel + Fly.io** split:

```text
  Browser / PWA Client
    ├── HTTP/SSR & REST APIs ──▶ Vercel (or Fly.io) ──▶ MongoDB Atlas
    └── WebSocket (/api/chat/realtime) ──▶ Fly.io (server.ts, 1 machine)
                                              ├── In-Memory Hub (localPeers, liveRooms)
                                              ├── In-Memory Presence (presenceRegistry)
                                              ├── In-Memory Radio (radioSessionEngine)
                                              └── Low-frequency backup poll (12s / 48s)
```

- **Unified Server (`server.ts`)**: Wraps Next.js (`next({ dev, hostname, port })`) with `http.createServer` and `ws` (`WebSocketServer({ noServer: true })`) on `0.0.0.0:8080`.
  - `GET /healthz` returns `200 ok` without waking MongoDB.
  - `UPGRADE /api/chat/realtime` disables socket idle timeouts (`socket.setTimeout(0)`), sends a `25s` server-side `ws.ping()` keepalive, and delegates to `attachRealtimeSocket` (`src/lib/realtimeSocketHandler.ts`).
  - **Next.js 16 upgrade isolation**: `server.ts` wraps `server.on` / `server.addListener` for `'upgrade'` so Next.js's lazy `NextCustomServer.upgradeHandler` never calls `socket.end()` on `/api/chat/realtime`.
- **Hybrid Client Routing (`ChatRoom.tsx`, `LiveStudioClient.tsx`)**:
  - Reads `NEXT_PUBLIC_REALTIME_URL` (e.g. `wss://goszip.fly.dev/api/chat/realtime` on Vercel) so persistent WebSocket connections bypass Vercel's serverless CPU limits.
  - Falls back to `window.location.origin` when unset (e.g. when served directly from Fly.io).

---

## 2. Real-Time Transport & Reconnection Recovery

- **REST-First Durability + WS Push**:
  - Messages (`ChatMessage` for 3-day DMs, `ChatRoomMessage` for 1-day rooms) are persisted to MongoDB via REST `POST` first, then broadcast immediately over WebSocket (`chat:notify` / `room:notify` -> `localPeers`).
  - If the sender's socket is temporarily reconnecting, `ChatRoom.tsx` queues notifications in `pendingSocketNotifyRef` and flushes them on `auth:ok`.
  - Deduplication uses `seenMessageIdsRef` on the client and `rememberDeliveredId` (bounded 500-ID LRU `Set`) on each `LocalPeer` on the server.
- **Reconnection Lifecycle**:
  - Exponential backoff (`1s` -> `30s` with jitter), capped at `5` consecutive handshake failures (`consecutiveHandshakeFailures`) and reset on `auth:ok` or browser `onResume` (`visibilitychange`, `focus`, `pageshow`, `online`).
  - On `auth:ok`, the client re-joins `activeRoomId`, re-sends `chat:active`, syncs rooms (`syncRoomsList`), and recovers missed messages via `afterId` cursor pagination (omitting `afterId` if an active unfinished chat game is present so game-state moves are also recovered).
- **Zero-DB Transient Events**:
  - Typing/recording (`chat:typing`, `room:typing`), live reactions (`chat:react`, `room:react`), WebRTC signaling (`rtc:signal`), and whiteboard strokes (`wb:event`) are relayed strictly in memory over `localPeers` / `liveRooms`.

---

## 3. Focus-Gated In-Memory Presence

- **Single-Source In-Memory Registry (`src/lib/presenceRegistry.ts`)**:
  - `InMemoryPresenceStore` tracks `userId -> Map<socketId, SocketPresenceRecord>` (`lastHeartbeatAt`, `activeRoomId`, `activeConversationId`, `inLiveGame`, `availability`).
  - Multi-tab safe: a user stays online until their final socket closes or expires; room `onlineCount` only counts unique members actively viewing that room (deducting DM overlays and `/live` sessions).
- **Focus Gating & Lease Expiry**:
  - Clients (`ChatRoom.tsx`, `LiveStudioClient.tsx`) only emit `{ type: 'heartbeat' }` when `document.visibilityState === 'visible'`.
  - Backgrounded tabs keep their WebSocket open (for background radio and notifications) while letting their `60s` presence heartbeat expire naturally. Returning focus immediately sends `heartbeat`, restoring presence in memory without waiting for a poll.
  - `presenceCache.ts` reads directly from `presenceRegistry` when WS/Fly is active (zero `ChatPresenceModel` queries) with a `30s` cached room-metadata map (`PRESENCE_ROOMS_CACHE_TTL_MS`), falling back to `ChatPresenceModel` only in pure-serverless environments.
- **Availability Semantics**:
  - `free` (green), `offline` (hides online presence), and `dnd` (blocks new DM initiations with `403` unless the DND user initiates first).
  - Scheduled `LiveBot` accounts compute online status from configured daily/UTC schedules without requiring active sockets.

---

## 4. Messaging, Ephemeral TTLs & Media Pipeline

- **TTL Data Retention**:
  - Direct messages: `3 days` (`5 minutes` for `ChatMessage.effect` special effects).
  - Room messages: `1 day` (`3 hours` for room `MediaAsset` files).
- **Client-Side Media Compression (`src/lib/clientMediaCompression.ts`)**:
  - Images/GIFs are compressed via Canvas WebP/JPEG downscaling before the `1 MB` upload cap.
  - Inline voice recordings use `MediaRecorder` (`14 kbps` mono speech) with a silence-trimmed `16 kHz` WAV fallback.
- **Storage & Signed Delivery (`src/lib/mediaStorage.ts`, `src/lib/uploadthingStorage.ts`)**:
  - Routes uploads across configured UploadThing tokens (`UPLOADTHING_TOKEN` / `UPLOADTHING_TOKEN_1..10`) by lowest usage, falling back to R2 or MongoDB buffers, with rolling oldest-first eviction (`pruneExpiredAndEnforceCap`).
  - Served through HMAC-signed byte-range `GET /api/chat/media/[id]`.
- **View-Once (10s) Media (`ViewOnceLightbox.tsx`)**:
  - Renders inside a `<canvas>` viewer with a 10-second countdown, blocking context menus/downloads/print/blur shortcuts, and purges remote + DB assets via `POST /api/chat/media/[id]/consume` on close/expiry.

---

## 5. Music, Radio & Background Playback

- **Config-Driven Catalog (`src/config/musicPlaylists.json`, `src/lib/musicPlaylists.ts`)**:
  - Centralizes multilingual and mood-filtered playlists using official YouTube playlist IDs.
- **Authoritative Radio Engine (`src/lib/radioSessionEngine.ts`)**:
  - Maintains per-session shuffle state (Fisher-Yates without consecutive repeats across cycles), playback timestamps, and command idempotency across `room:*` and `dm:*` sessions.
- **Room & DM Radio**:
  - Lounge & room radios support Mixify live streams (`RadioRoomWorkspace.tsx`, `RoomRadioPickerModal.tsx`) and YouTube playlist playback with `MediaSession` metadata integration for background/lock-screen controls.

---

## 6. Games, Scribble & Live Studio

- **Embedded Chat Games (`src/lib/games.ts`, `GameCard.tsx`)**:
  - DMs: Tic-Tac-Toe, Rock Paper Scissors, Roll a Die, Coin Flip.
  - Rooms: Word Scramble, Roll a Die, Quick Group Poll.
  - Capped at 1 active unfinished game per sender per conversation, with auto-cleanup once settled.
- **Scribble Rooms (`src/lib/scribble.ts`, `ScribbleWorkspace.tsx`)**:
  - Password-optional rooms where free chat is disabled during rounds, an admin starts/stops rounds, drawers stream batched normalized strokes, and guessers earn points from `SCRIBBLE_WORDS`.
- **Live Studio (`/live` & `/live/[code]`, `LiveStudioClient.tsx`)**:
  - Standalone zero-DB-trace sessions for Watch Parties, Video/Voice rooms (WebRTC + ICE/TURN), Collaborative Whiteboards, and Multiplayer Live Games (`Full UNO`, `Ludo`, `Space Shuttle Duel`, `Snakes & Ladders`) using versioned `liveGameStates` and action-ID deduplication.

---

## 7. Security, RBAC & Moderation

- **Authentication & Sessions**: JWT bearer tokens verified server-side on every REST route (`getRequestUser`) and WebSocket `auth` frame (`verifyToken`), including guest inactivity expiry and managed `LiveBot` owner validation.
- **RBAC (`src/lib/admin.ts`, `src/lib/badges.ts`)**:
  - `admin` (Owner) and `queen` badge holders share administrative access (`hasAdminAccess`) for `/admin`, room creation/deletion (soft delete), Staff Room access, broadcast pushes, storage telemetry/purge, and anonymous confession author reveal (`Anonymous · <username>`).
- **Private Rooms & Profanity Filtering**:
  - Private rooms verify bcrypt password hashes and issue 24-hour passes (`passwordPasses` + `passwordUpdatedAt`).
  - Client-side O(1) EN/HI/TE profanity filter (`src/lib/profanityFilter.ts`, `localStorage`-cached) runs when `profanityFilterEnabled` is active.

---

## 8. Theme & UI Architecture

- **Tokens & Surfaces (`docs/DESIGN_SYSTEM.md`, `docs/UX.md`)**:
  - **Warm Frost** (`html[data-theme="light"]`): `#F4F2EE` background, `#FFFFFF` / `#F8F7F4` surfaces, `#E87545` coral accent.
  - **Midnight Glass** (`:root`): `#0B0D12` background, `#171B24` / `#202532` surfaces, `#6890D8` steel-blue accent.
  - Reusable `GlassDrawer` modal/drawer architecture, `next/dynamic` lazy-loaded pickers/modals, and `.msg-row-opt` (`content-visibility: auto`) for smooth scrolling on mobile and desktop.
- **Load-Time Site Theme (`src/app/api/theme/route.ts`)**:
  - Fetched once on load with `ETag` / `304` revalidation (`public, max-age=0, must-revalidate`) with zero runtime WebSocket broadcasts or DB polling.
