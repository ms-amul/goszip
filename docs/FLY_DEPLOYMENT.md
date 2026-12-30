# GosZip — Fly.io Native WebSocket Deployment (`chatroom-fly` branch)

This branch runs **GosZip** as a single unified Node.js server (`server.ts`) on Fly.io, serving both Next.js SSR/API routes and native `ws` WebSockets (`/api/chat/realtime`) on `0.0.0.0:8080`.

## Architecture
- **Entrypoint (`server.ts`)**: Wraps Next.js (`next({ dev, hostname, port })`) with `http.createServer` and `ws` (`WebSocketServer({ noServer: true })`).
  - `GET /healthz` returns `200 ok` immediately for Fly.io health checks without waking MongoDB.
  - `UPGRADE /api/chat/realtime` delegates directly to `attachRealtimeSocket` (`src/lib/realtimeSocketHandler.ts`) with a low-frequency `12000ms` backup poll (`pollIntervalMs: 12_000`) since a single Fly machine shares `localPeers`, `presenceRegistry`, `activeDmRadios`, `liveRooms`, and `liveGameStates` in memory.
  - `src/app/api/chat/realtime/route.ts` remains compatible with Vercel (`@vercel/functions` `upgradeWebSocket`) using the same shared `attachRealtimeSocket` handler.
- **Docker Build (`Dockerfile`)**: Multi-stage Node 22 Alpine build that runs `npm run build` **during image build** (never at container startup) and boots via `npm run start:fly`.
- **Fly Config (`fly.toml`)**: Configured for `app = 'gossip-wa2mow'`, `primary_region = 'sin'`, `0.0.0.0:8080`, `shared` 2-CPU `1gb` RAM (`shared-cpu-2x@1024MB`), `min_machines_running = 1`, and `/healthz` checks.

## Deploy Commands
1. Set required secrets once on your Fly app:
   ```bash
   fly secrets set -a gossip-wa2mow MONGODB_URI="..." JWT_SECRET="..." UPLOADTHING_TOKEN="..."
   ```
   *(Add optional `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `NEXT_PUBLIC_TURN_CONFIGURED`, etc. as needed.)*
2. *(Recommended for single-instance in-memory WS state)* Scale to 1 machine so all WebSocket clients hit the same `localPeers` / `activeDmRadios` memory:
   ```bash
   fly scale count 1 -a gossip-wa2mow
   ```
3. Deploy from the `chatroom-fly` branch:
   ```bash
   fly deploy -a gossip-wa2mow
   ```
