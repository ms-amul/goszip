# Learnings: Fly.io + Next.js 16 Custom WebSocket Server (2026-12-30)

## 1. Next.js 16 `setupWebSocketHandler()` silently ends custom `ws` sockets
- **Symptom**:
  - `wss://<app>.fly.dev/api/chat/realtime` returned `101 Switching Protocols`, received the client's `auth` frame, and completed auth (`auth:ok readyState=1`), then immediately failed on the server with `raw socket error: write after end` and `closed (code=1006)`.
  - Crucially, the **very first** connection right after server boot (before any HTTP page request hit Next.js) stayed open cleanly until `1001`, while **every** connection after the first HTTP request failed.
- **Root cause**:
  - Next.js 16's `app.getRequestHandler()` lazily calls `setupWebSocketHandler(this.options.httpServer, req)` on the **first HTTP request** (`node_modules/next/dist/server/next.js`), attaching `NextCustomServer.upgradeHandler` onto the underlying `http.Server`'s `'upgrade'` event.
  - Because `src/app/api/chat/realtime/route.ts` exists (for Vercel), `NextCustomServer.upgradeHandler` (`router-server.js`) resolves `/api/chat/realtime`, sees `matchedOutput`, and calls `socket.end()` on the microtask queue right after `wss.handleUpgrade(...)` has already hijacked the socket.
- **Fix**:
  - In `server.ts`, register the custom `wss.handleUpgrade` listener via `origOn('upgrade', ...)` and wrap `server.on` / `server.addListener` for `'upgrade'` to filter out `/api/chat/realtime` so Next.js's `upgradeHandler` never touches it (while still forwarding other dev HMR upgrades).
- **Verification pattern**:
  - Always test custom Next.js WebSocket servers **after** sending at least one HTTP `GET /` request to the same server process; otherwise `setupWebSocketHandler()` hasn't attached yet and the bug won't reproduce.

## 2. Node 22 `--experimental-strip-types` ESM relative imports on Windows
- **Symptom**: `ERR_MODULE_NOT_FOUND` for relative `.ts` imports without extensions (e.g. `./r2Storage` in `src/lib/mediaStorage.ts`) when running `tests/register-alias.mjs`.
- **Root cause**: `new URL(context.parentURL).pathname.replace(...)` mishandled Windows paths/URL decoding.
- **Fix**: Use `fileURLToPath(context.parentURL)` from `node:url` in `tests/register-alias.mjs`.

## 3. Fly.io WebSocket operations & hybrid Vercel routing
- **Single-machine in-memory state**: Fly deploys 2 machines by default for HA. Since `localPeers`, `presenceRegistry`, and `activeDmRadios` are in-memory per process, run `fly scale count 1 -a goszip` for instant `<50ms` relay across all users (with `pollIntervalMs: 2500` as a MongoDB backup).
- **Backgrounded tab keepalive**: Browser timers throttle in background tabs, so `server.ts` sends a `25s` server-side `ws.ping()` (and sets `socket.setTimeout(0)`) to stay under Fly's ~60s idle proxy timeout.
- **Hybrid Vercel -> Fly.io**: `ChatRoom.tsx` reads `NEXT_PUBLIC_REALTIME_URL` (e.g. `wss://goszip.fly.dev/api/chat/realtime` in Vercel env vars) and falls back to `window.location.origin` when unset.
