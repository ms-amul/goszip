const PFP_REGISTRY_KEY = 'goszip-pfp-cache-v1';
export const PFP_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 1 day

interface PfpRegistryEntry {
  src: string;
  v: number;
  expiresAt: number;
}

type PfpRegistryMap = Record<string, PfpRegistryEntry>;

function readRegistry(): PfpRegistryMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PFP_REGISTRY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PfpRegistryMap | null;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const cleaned: PfpRegistryMap = {};
    for (const [id, entry] of Object.entries(parsed)) {
      if (entry && typeof entry.src === 'string' && typeof entry.expiresAt === 'number' && entry.expiresAt > now) {
        cleaned[id] = entry;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeRegistry(registry: PfpRegistryMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PFP_REGISTRY_KEY, JSON.stringify(registry));
  } catch {
    // Ignore storage quota errors.
  }
}

async function purgeClientPfpCacheStorage(urls: string[]): Promise<void> {
  if (typeof window === 'undefined') return;
  const targets = Array.from(new Set(urls.map(u => u.trim()).filter(Boolean)));
  if (!targets.length) return;

  try {
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: 'INVALIDATE_PFP',
        urls: targets,
      });
    }
  } catch {
    // Ignore SW postMessage errors.
  }

  if (!('caches' in window)) return;
  try {
    const cacheNames = await window.caches.keys();
    await Promise.all(
      cacheNames
        .filter(name => name.startsWith('goszip-'))
        .map(async name => {
          const cache = await window.caches.open(name);
          const keys = await cache.keys();
          await Promise.all(
            keys.map(async req => {
              const reqUrl = req.url;
              let decodedNextImgUrl = '';
              try {
                const parsed = new URL(reqUrl);
                if (parsed.pathname === '/_next/image') {
                  decodedNextImgUrl = parsed.searchParams.get('url') || '';
                }
              } catch {
                // Ignore malformed URLs.
              }
              const hit = targets.some(
                target =>
                  reqUrl === target ||
                  reqUrl.endsWith(target) ||
                  (decodedNextImgUrl && (decodedNextImgUrl === target || decodedNextImgUrl.endsWith(target)))
              );
              if (hit) await cache.delete(req);
            })
          );
        })
    );
  } catch {
    // Ignore CacheStorage errors.
  }
}

/**
 * Syncs a batch of user PFPs against the 1-day localStorage registry.
 * Automatically purges stale CacheStorage / SW entries if any user's PFP changed.
 */
export function syncPfpRegistry(users: Array<{ id: string; profileImage?: string | null }>): void {
  if (typeof window === 'undefined' || !users.length) return;
  const registry = readRegistry();
  const now = Date.now();
  const staleUrls: string[] = [];
  let changed = false;

  for (const user of users) {
    if (!user.id) continue;
    const nextSrc = (user.profileImage || '').trim();
    const existing = registry[user.id];
    if (existing) {
      if (existing.src !== nextSrc) {
        if (existing.src) staleUrls.push(existing.src);
        if (nextSrc) staleUrls.push(nextSrc);
        registry[user.id] = { src: nextSrc, v: now, expiresAt: now + PFP_CACHE_TTL_MS };
        changed = true;
      }
    } else if (nextSrc) {
      registry[user.id] = { src: nextSrc, v: 1, expiresAt: now + PFP_CACHE_TTL_MS };
      changed = true;
    }
  }

  if (changed) {
    writeRegistry(registry);
  }
  if (staleUrls.length) {
    void purgeClientPfpCacheStorage(staleUrls);
  }
}

/**
 * Immediately invalidates a single user's cached PFP across localStorage, CacheStorage, and Service Worker.
 */
export function invalidateUserPfpCache(
  userId: string,
  oldSrc?: string | null,
  newSrc?: string | null
): void {
  if (typeof window === 'undefined' || !userId) return;
  const registry = readRegistry();
  const now = Date.now();
  const next = (newSrc || '').trim();
  const prev = (oldSrc || registry[userId]?.src || '').trim();

  if (next) {
    registry[userId] = { src: next, v: now, expiresAt: now + PFP_CACHE_TTL_MS };
  } else {
    delete registry[userId];
  }
  writeRegistry(registry);

  const toPurge = [prev, next].filter(Boolean);
  if (toPurge.length) {
    void purgeClientPfpCacheStorage(toPurge);
  }
}
