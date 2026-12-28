/**
 * Lightweight client-side server-clock offset tracker for real-time radio and YouTube sync.
 * Compensates for device clock skew and internet transit hops without extra DB writes.
 */

let clockOffsetMs = 0;
let bestRttMs = Number.POSITIVE_INFINITY;

export function recordServerTime(serverNow: number, clientSentAt?: number): void {
  if (!Number.isFinite(serverNow) || serverNow <= 0) return;
  const now = Date.now();
  if (typeof clientSentAt === 'number' && Number.isFinite(clientSentAt) && clientSentAt > 0 && clientSentAt <= now) {
    const rtt = now - clientSentAt;
    // Prefer lower-RTT samples to avoid transient network jitter skewing the offset
    if (rtt <= bestRttMs * 1.35 || bestRttMs === Number.POSITIVE_INFINITY) {
      bestRttMs = Math.min(bestRttMs, rtt);
      const estimatedServerNow = serverNow + rtt / 2;
      clockOffsetMs = estimatedServerNow - now;
    }
    return;
  }
  if (bestRttMs === Number.POSITIVE_INFINITY) {
    clockOffsetMs = serverNow - now;
  }
}

export function getSyncNow(): number {
  return Date.now() + clockOffsetMs;
}
