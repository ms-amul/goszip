import { createServer } from 'node:http';
import next from 'next';
import { WebSocketServer, type WebSocket as WsWebSocket } from 'ws';
import { getRequestNetworkInfo } from '@/lib/networkInfo';
import {
  attachRealtimeSocket,
  REALTIME_MAX_PAYLOAD_BYTES,
  type RealtimeSocketConnection,
} from '@/lib/realtimeSocketHandler';

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOSTNAME || '0.0.0.0';
const port = Number(process.env.PORT || 8080);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: REALTIME_MAX_PAYLOAD_BYTES,
});

function toFetchHeaders(rawHeaders: Record<string, string | string[] | undefined>): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (typeof value === 'string') {
      headers.set(key, value);
    } else if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    }
  }
  return headers;
}

async function start() {
  await app.prepare();
  const upgradeHandler = dev ? app.getUpgradeHandler() : null;

  const server = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end('ok');
      return;
    }
    void handle(req, res);
  });

  server.on('upgrade', (req, socket, head) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname === '/ws-ping') {
      (socket as { setTimeout?: (ms: number) => void }).setTimeout?.(0);
      wss.handleUpgrade(req, socket, head, (ws: WsWebSocket) => {
        ws.on('message', (data) => {
          if (ws.readyState === 1) ws.send(typeof data === 'string' ? data : Buffer.from(data as Buffer).toString('utf8'));
        });
      });
      return;
    }

    if (pathname === '/api/chat/realtime') {
      (socket as { setTimeout?: (ms: number) => void }).setTimeout?.(0);
      socket.on('end', () => {
        console.log('[ws] raw socket FIN/end');
      });
      socket.on('error', (err) => {
        console.error('[ws] raw socket error:', err.message);
      });
      const network = getRequestNetworkInfo({ headers: toFetchHeaders(req.headers) });
      wss.handleUpgrade(req, socket, head, (ws: WsWebSocket) => {
        console.log('[ws] upgraded /api/chat/realtime');
        let loggedFirstMsg = false;
        ws.on('message', (data) => {
          if (!loggedFirstMsg) {
            loggedFirstMsg = true;
            const size = typeof data === 'string' ? data.length : Buffer.isBuffer(data) ? data.length : 0;
            console.log(`[ws] first frame received (${size} bytes)`);
          }
        });
        ws.on('error', (err) => {
          console.error('[ws] socket error:', err.message);
        });
        const pingTimer = setInterval(() => {
          if (ws.readyState === 1) {
            try {
              (ws as unknown as { ping?: () => void }).ping?.();
            } catch {
              // Ignore ping write errors on closing sockets.
            }
          }
        }, 25_000);
        pingTimer.unref();
        ws.on('close', (code?: number) => {
          clearInterval(pingTimer);
          console.log(`[ws] closed (code=${code ?? 'unknown'})`);
        });
        attachRealtimeSocket(ws as unknown as RealtimeSocketConnection, network, {
          pollIntervalMs: 2500,
        });
      });
      return;
    }

    if (upgradeHandler) {
      void upgradeHandler(req, socket, head);
      return;
    }

    socket.destroy();
  });

  const shutdown = () => {
    wss.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(port, hostname, () => {
    console.log(`> GosZip server listening on http://${hostname}:${port} (native WebSocket /api/chat/realtime)`);
  });
}

void start().catch((err) => {
  console.error('Failed to start GosZip server:', err);
  process.exit(1);
});
