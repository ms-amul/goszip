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

  const isRealtimePath = (url?: string, host?: string) => {
    try {
      return new URL(url || '/', `http://${host || 'localhost'}`).pathname === '/api/chat/realtime';
    } catch {
      return false;
    }
  };

  // Next.js's getRequestHandler() lazily attaches its own 'upgrade' listener
  // via setupWebSocketHandler() on the first HTTP request, which calls
  // socket.end() on matched App Router paths like /api/chat/realtime.
  // Filter out /api/chat/realtime from any third-party/Next 'upgrade' listener.
  const origOn = server.on.bind(server);
  const origAddListener = server.addListener.bind(server);
  const wrapUpgradeRegistration = (
    register: (event: string | symbol, listener: (...args: unknown[]) => void) => unknown,
    event: string | symbol,
    listener: (...args: unknown[]) => void
  ) => {
    if (event === 'upgrade') {
      return register('upgrade', (req, socket, head) => {
        if (isRealtimePath((req as { url?: string }).url, (req as { headers?: { host?: string } }).headers?.host)) {
          return;
        }
        listener(req, socket, head);
      });
    }
    return register(event, listener);
  };
  server.on = ((event: string | symbol, listener: (...args: unknown[]) => void) =>
    wrapUpgradeRegistration(origOn as (event: string | symbol, listener: (...args: unknown[]) => void) => unknown, event, listener)) as typeof server.on;
  server.addListener = ((event: string | symbol, listener: (...args: unknown[]) => void) =>
    wrapUpgradeRegistration(origAddListener as (event: string | symbol, listener: (...args: unknown[]) => void) => unknown, event, listener)) as typeof server.addListener;

  origOn('upgrade', (req, socket, head) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname === '/api/chat/realtime') {
      (socket as { setTimeout?: (ms: number) => void }).setTimeout?.(0);
      socket.on('error', (err) => {
        console.error('[ws] raw socket error:', err.message);
      });
      const network = getRequestNetworkInfo({ headers: toFetchHeaders(req.headers) });
      wss.handleUpgrade(req, socket, head, (ws: WsWebSocket) => {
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
        ws.on('close', () => {
          clearInterval(pingTimer);
        });
        attachRealtimeSocket(ws as unknown as RealtimeSocketConnection, network, {
          pollIntervalMs: 12_000,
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
