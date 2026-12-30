# GosZip — Fly.io Native WebSocket Deployment

GosZip runs as a unified Node.js server (`server.ts`) on Fly.io (`main` branch), serving both Next.js SSR/API routes and native `ws` WebSockets (`/api/chat/realtime`) on `0.0.0.0:8080`.

## Architecture
- **Entrypoint (`server.ts`)**: Wraps Next.js (`next({ dev, hostname, port })`) with `http.createServer` and `ws` (`WebSocketServer({ noServer: true })`).
  - `GET /healthz` returns `200 ok` immediately for Fly.io health checks without waking MongoDB.
  - `UPGRADE /api/chat/realtime` sets `socket.setTimeout(0)`, sends a `25s` server-side `ws.ping()` keepalive (to prevent Fly's ~60s idle proxy timeout from dropping backgrounded tabs), and delegates to `attachRealtimeSocket` (`src/lib/realtimeSocketHandler.ts`) with `pollIntervalMs: 2500`.
  - **Next.js 16 upgrade isolation**: Next.js `getRequestHandler()` lazily calls `setupWebSocketHandler()` on the first HTTP request, attaching `NextCustomServer.upgradeHandler`, which calls `socket.end()` on matched App Router paths like `/api/chat/realtime`. `server.ts` wraps `server.on` / `server.addListener` for `'upgrade'` to skip Next.js's listener for `/api/chat/realtime` while keeping dev HMR upgrades intact.
  - `src/app/api/chat/realtime/route.ts` remains compatible with Vercel (`@vercel/functions` `upgradeWebSocket`) using the same shared `attachRealtimeSocket` handler.
- **Hybrid Vercel -> Fly.io WebSocket routing (`src/app/components/ChatRoom.tsx`)**:
  - Set `NEXT_PUBLIC_REALTIME_URL=wss://goszip.fly.dev/api/chat/realtime` on Vercel so Vercel-hosted clients connect directly to Fly.io's WebSocket server.
  - When `NEXT_PUBLIC_REALTIME_URL` is unset (e.g. on Fly.io), `ChatRoom.tsx` automatically falls back to `window.location.origin`.
- **Docker Build (`Dockerfile`)**: Multi-stage Node 22 Alpine build that runs `npm run build` **during image build** (never at container startup) and boots via `npm run start:fly` (`node --experimental-strip-types --import ./tests/register-alias.mjs server.ts`).
- **Fly Config (`fly.toml`)**: Configured for `app = 'goszip'`, `primary_region = 'sin'`, `0.0.0.0:8080`, `shared` 2-CPU `1gb` RAM (`shared-cpu-2x@1024MB`), `min_machines_running = 1`, and `/healthz` checks.

## Deploy Commands
1. Set required secrets once on your Fly app:
   ```bash
   fly secrets set -a goszip MONGODB_URI="..." JWT_SECRET="..." UPLOADTHING_TOKEN="..."
   ```
   *(Add optional `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `NEXT_PUBLIC_TURN_CONFIGURED`, etc. as needed.)*
2. *(Recommended for single-instance in-memory WS state)* Scale to 1 machine so all WebSocket clients share the same `localPeers` / `activeDmRadios` memory:
   ```bash
   fly scale count 1 -a goszip
   ```
3. Deploy:
   ```bash
   fly deploy -a goszip
   ```
