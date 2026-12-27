import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const HTML_BODY = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>GosZip · Empty Cache &amp; Hard Reload</title>
  <style>
    :root { color-scheme: dark light; }
    body {
      margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: #0B0D12; color: #F4F5F8;
    }
    @media (prefers-color-scheme: light) {
      body { background: #F4F2EE; color: #191919; }
      .card { background: #FFFFFF !important; border-color: rgba(30,30,30,0.12) !important; }
      .muted { color: #686868 !important; }
    }
    .card {
      width: 100%; max-width: 420px; border-radius: 16px; padding: 24px;
      background: #171B24; border: 1px solid rgba(255,255,255,0.12);
      box-shadow: 0 14px 36px rgba(0,0,0,0.28);
    }
    h1 { margin: 0 0 8px; font-size: 18px; font-weight: 650; }
    .muted { margin: 0 0 16px; font-size: 13px; line-height: 1.5; color: #A8AFBD; }
    .status {
      font-size: 12px; line-height: 1.5; padding: 10px 12px; border-radius: 10px;
      background: rgba(73,189,145,0.12); color: #49BD91; margin-bottom: 16px;
    }
    a {
      display: inline-flex; align-items: center; justify-content: center; height: 38px; padding: 0 16px;
      border-radius: 9px; background: #547CC7; color: #fff; text-decoration: none; font-size: 13px; font-weight: 600;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Emptying caches &amp; reloading…</h1>
    <p class="muted">Clearing PFPs, role badges, wallpapers, Service Workers, and asset caches while keeping your login session intact.</p>
    <div id="status" class="status">Running deep cache purge…</div>
    <a id="reload-link" href="/chat">Hard Reload Now</a>
  </main>
  <script>
    (async function () {
      var PRESERVE_KEYS = {
        'chatroom-token': true,
        'chatroom-user': true,
        'goszip-theme-preference': true,
        'goszip-notif-prefs-v1': true
      };
      var removedKeys = 0;
      try {
        var keys = [];
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && !PRESERVE_KEYS[k]) keys.push(k);
        }
        keys.forEach(function (k) { localStorage.removeItem(k); removedKeys++; });
      } catch (e) {}

      try { sessionStorage.clear(); } catch (e) {}

      var removedCaches = 0;
      try {
        if ('caches' in window) {
          var names = await caches.keys();
          await Promise.all(names.map(function (name) {
            removedCaches++;
            return caches.delete(name);
          }));
        }
      } catch (e) {}

      var unregisteredSw = 0;
      try {
        if ('serviceWorker' in navigator) {
          var regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(function (r) {
            unregisteredSw++;
            return r.unregister().catch(function () {});
          }));
        }
      } catch (e) {}

      var targetUrl = '/chat?fresh=' + Date.now();
      var link = document.getElementById('reload-link');
      if (link) link.setAttribute('href', targetUrl);

      var h1 = document.querySelector('h1');
      var status = document.getElementById('status');
      if (h1) h1.textContent = 'Cache cleared · Reloading…';
      if (status) {
        status.textContent =
          'Purged ' + removedCaches + ' cache store(s), ' +
          unregisteredSw + ' service worker(s), and ' +
          removedKeys + ' local item(s). Auth preserved.';
      }
      setTimeout(function () {
        window.location.replace(targetUrl);
      }, 900);
    })();
  </script>
</body>
</html>`;

export async function GET(request: NextRequest) {
  const accept = request.headers.get('accept') || '';
  const headers: Record<string, string> = {
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    Pragma: 'no-cache',
    'Clear-Site-Data': '"cache"',
  };

  if (accept.includes('application/json') && !accept.includes('text/html')) {
    return NextResponse.json(
      {
        success: true,
        preservedAuth: true,
        message: 'HTTP cache cleared; open /api/cache/clear in browser to purge CacheStorage, SW, and local PFP/role caches.',
      },
      { headers }
    );
  }

  return new NextResponse(HTML_BODY, {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}
