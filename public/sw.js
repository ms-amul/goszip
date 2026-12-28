// Bump CACHE_VERSION (v1.0 -> v1.1 -> v1.2...) on deploys to purge previous caches cleanly.
const CACHE_VERSION = 'v1.1';
const CACHE_PREFIX = 'goszip-';
const STATIC_MEDIA_CACHE = `${CACHE_PREFIX}public-media-${CACHE_VERSION}`;
const PFP_CACHE = `${CACHE_PREFIX}pfp-${CACHE_VERSION}`;
const NEXT_CHUNKS_CACHE = `${CACHE_PREFIX}next-chunks-${CACHE_VERSION}`;
const IMAGE_OPTIMIZER_CACHE = `${CACHE_PREFIX}images-${CACHE_VERSION}`;
const PFP_TTL_MS = 24 * 60 * 60 * 1000; // 1 day

const PRECACHE_PUBLIC_ASSETS = [
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/badge-96x96.png',
  '/icon.svg',
  '/bg/whatsapp-light.svg',
  '/bg/whatsapp-dark.svg',
  '/bg/weather-clouds.svg',
  '/bg/weather-storm.svg',
  '/bg/weather-snow.svg',
  '/bg/weather-snow-light.svg',
  '/bg/weather-snow-bokeh.svg',
  '/bg/weather-snow-bokeh-light.svg',
  '/bg/weather-rain.svg',
  '/bg/weather-rain-light.svg',
  '/bg/weather-rain-mist.svg',
  '/bg/weather-rain-mist-light.svg',
  '/bg/weather-sun.svg',
  '/bg/weather-sun-light.svg',
  '/bg/weather-sun-rays.svg',
  '/bg/weather-sun-rays-light.svg',
  '/notification.mp3',
  '/audio/game-win.wav',
  '/audio/game-lose.wav',
  '/audio/game-draw.wav',
  '/radio.gif',
];

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    for (let i = 0; i < excess; i += 1) {
      await cache.delete(keys[i]);
    }
  } catch {
    // Ignore quota trimming errors.
  }
}

async function cacheFirst(request, cacheName, maxEntries) {
  try {
    const cached = await caches.match(request);
    if (cached) return cached;
  } catch {
    // Continue to network.
  }
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    caches
      .open(cacheName)
      .then(cache => cache.put(request, response.clone()).then(() => trimCache(cacheName, maxEntries)))
      .catch(() => {});
  }
  return response;
}

async function staleWhileRevalidate(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName).catch(() => null);
  const cached = cache ? await cache.match(request).catch(() => null) : null;
  const networkPromise = fetch(request).then(response => {
    if (cache && response && response.ok && response.type === 'basic') {
      cache
        .put(request, response.clone())
        .then(() => trimCache(cacheName, maxEntries))
        .catch(() => {});
    }
    return response;
  });
  return cached || networkPromise;
}

async function pfpCacheFirst(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName).catch(() => null);
  if (cache) {
    const cached = await cache.match(request).catch(() => null);
    if (cached) {
      const tsHeader = cached.headers.get('x-goszip-cached-at');
      const dateHeader = cached.headers.get('date');
      const cachedAt = tsHeader ? Number(tsHeader) : dateHeader ? Date.parse(dateHeader) : 0;
      if (cachedAt && Date.now() - cachedAt < PFP_TTL_MS) {
        return cached;
      }
    }
  }

  const response = await fetch(request);
  const contentLen = Number(response?.headers?.get('content-length') || 0);
  if (cache && response && response.ok && (!contentLen || contentLen <= 1_500_000)) {
    try {
      const headers = new Headers(response.headers);
      headers.set('x-goszip-cached-at', String(Date.now()));
      const stamped = new Response(response.clone().body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
      cache
        .put(request, stamped)
        .then(() => trimCache(cacheName, maxEntries))
        .catch(() => {});
    } catch {
      // Fallback to storing raw response.
      cache
        .put(request, response.clone())
        .then(() => trimCache(cacheName, maxEntries))
        .catch(() => {});
    }
  }
  return response;
}

async function externalImageCacheFirst(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName).catch(() => null);
  if (cache) {
    const cached = await cache.match(request).catch(() => null);
    if (cached) {
      const tsHeader = cached.headers.get('x-goszip-cached-at');
      const dateHeader = cached.headers.get('date');
      const cachedAt = tsHeader ? Number(tsHeader) : dateHeader ? Date.parse(dateHeader) : 0;
      if (cachedAt && Date.now() - cachedAt < PFP_TTL_MS) {
        return cached;
      }
    }
  }

  const response = await fetch(request);
  const contentLen = Number(response?.headers?.get('content-length') || 0);
  // Only cache CORS-readable (response.ok) images under 1.5 MB; skip opaque responses
  // so Android Chrome never applies ~7 MB quota padding per cross-origin image.
  if (cache && response && response.ok && (!contentLen || contentLen <= 1_500_000)) {
    try {
      const headers = new Headers(response.headers);
      headers.set('x-goszip-cached-at', String(Date.now()));
      const stamped = new Response(response.clone().body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
      cache
        .put(request, stamped)
        .then(() => trimCache(cacheName, maxEntries))
        .catch(() => {});
    } catch {
      cache
        .put(request, response.clone())
        .then(() => trimCache(cacheName, maxEntries))
        .catch(() => {});
    }
  }
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(STATIC_MEDIA_CACHE)
      .then(cache => Promise.allSettled(PRECACHE_PUBLIC_ASSETS.map(url => cache.add(url))))
      .finally(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  const keep = new Set([STATIC_MEDIA_CACHE, PFP_CACHE, NEXT_CHUNKS_CACHE, IMAGE_OPTIMIZER_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys.filter(key => key.startsWith(CACHE_PREFIX) && !keep.has(key)).map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Never interfere with local dev HMR / unhashed chunks.
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return;

  // Cross-origin user-provided PFP URLs (skip GIPHY GIFs so chat/picker GIFs never evict PFP cache)
  if (url.origin !== self.location.origin) {
    if (
      url.protocol === 'https:' &&
      request.destination === 'image' &&
      !url.hostname.endsWith('.giphy.com') &&
      url.hostname !== 'giphy.com'
    ) {
      event.respondWith(externalImageCacheFirst(request, PFP_CACHE, 60));
    }
    return;
  }

  // Never intercept navigations, RSC Flight payloads, APIs, WebSocket upgrades, or admin/management routes.
  if (request.mode === 'navigate' || url.searchParams.has('_rsc')) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin') || url.pathname.startsWith('/management')) return;
  if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') return;

  // 1. Production immutable hashed Next.js JS/CSS/font chunks
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(cacheFirst(request, NEXT_CHUNKS_CACHE, 60));
    return;
  }

  // 2. User PFPs (1-day cache-first with instant invalidation on profile update)
  if (url.pathname.startsWith('/pfp/')) {
    event.respondWith(pfpCacheFirst(request, PFP_CACHE, 60));
    return;
  }

  // 3. Static public media (backgrounds, weather SVGs, role badges, icons) -> instant cache-first (purged on CACHE_VERSION bump)
  if (
    url.pathname.startsWith('/bg/') ||
    url.pathname.startsWith('/roles/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/icon.svg'
  ) {
    event.respondWith(cacheFirst(request, STATIC_MEDIA_CACHE, 50));
    return;
  }

  // 4. Static audio
  if (
    url.pathname.startsWith('/audio/') ||
    url.pathname === '/notification.mp3'
  ) {
    event.respondWith(cacheFirst(request, STATIC_MEDIA_CACHE, 50));
    return;
  }

  // 5. All /_next/image requests (local PFPs + external HTTPS user URLs) -> 1-day cache-first
  if (url.pathname === '/_next/image') {
    event.respondWith(pfpCacheFirst(request, PFP_CACHE, 60));
  }
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }
  if (event.data && event.data.type === 'INVALIDATE_PFP' && Array.isArray(event.data.urls)) {
    const targets = event.data.urls.filter(u => typeof u === 'string' && u.length > 0);
    if (!targets.length) return;
    event.waitUntil(
      Promise.all(
        [PFP_CACHE, STATIC_MEDIA_CACHE, IMAGE_OPTIMIZER_CACHE].map(async cacheName => {
          const cache = await caches.open(cacheName).catch(() => null);
          if (!cache) return;
          const keys = await cache.keys();
          await Promise.all(
            keys.map(async req => {
              const reqUrl = req.url;
              let decodedImgUrl = '';
              try {
                const parsed = new URL(reqUrl);
                if (parsed.pathname === '/_next/image') {
                  decodedImgUrl = parsed.searchParams.get('url') || '';
                }
              } catch {
                // Ignore malformed URLs.
              }
              const hit = targets.some(
                target =>
                  reqUrl === target ||
                  reqUrl.endsWith(target) ||
                  (decodedImgUrl && (decodedImgUrl === target || decodedImgUrl.endsWith(target)))
              );
              if (hit) await cache.delete(req);
            })
          );
        })
      )
    );
  }
});

self.addEventListener('push', event => {
  if (!event.data) return;
  let payload = null;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'GosZip', body: event.data.text() };
  }
  const title = (payload && payload.title) || 'GosZip';
  const options = {
    body: (payload && payload.body) || 'New activity in GosZip',
    icon: '/icons/icon-192x192.png',
    badge: '/icons/badge-96x96.png',
    tag: (payload && payload.tag) || `goszip-push-${Date.now()}`,
    renotify: true,
    data: {
      url: (payload && payload.url) || '/chat',
      chatId: payload && payload.chatId,
      roomId: payload && payload.roomId,
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const targetUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/chat';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async clients => {
      for (const client of clients) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'goszip:notification-click',
            tag: event.notification.tag,
            data,
            url: targetUrl,
          });
          return client;
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return undefined;
    })
  );
});
