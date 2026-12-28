import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryPresenceStore } from '@/lib/presenceRegistry';

test('supports multiple sockets per user without duplicate online/offline transitions', () => {
  const store = new InMemoryPresenceStore();
  const first = store.registerSocket({ userId: 'u1', username: 'Alice', socketId: 's1', now: 1000 });
  const second = store.registerSocket({ userId: 'u1', username: 'Alice', socketId: 's2', now: 1100 });

  assert.equal(first.becameOnline, true);
  assert.equal(second.becameOnline, false);
  assert.equal(store.getActiveSocketCount('u1'), 2);
  assert.equal(store.isUserOnline('u1'), true);

  const dropFirst = store.unregisterSocket('s1');
  assert.equal(dropFirst.wentOffline, false);
  assert.equal(store.isUserOnline('u1'), true);

  const dropSecond = store.unregisterSocket('s2');
  assert.equal(dropSecond.wentOffline, true);
  assert.equal(store.isUserOnline('u1'), false);
});

test('keeps offline availability hidden and expires stale heartbeats after grace period', () => {
  const store = new InMemoryPresenceStore();
  store.registerSocket({ userId: 'u-off', username: 'Ghost', socketId: 's-off', availability: 'offline', now: 30_000 });
  assert.equal(store.isUserOnline('u-off'), false);
  assert.deepEqual(store.getOnlineUserIds(), []);

  store.registerSocket({ userId: 'u-free', username: 'Bob', socketId: 's-free', availability: 'free', now: 1000 });
  assert.deepEqual(store.getOnlineUserIds(), ['u-free']);

  store.touchHeartbeat('s-free', 30_000);
  const notExpired = store.cleanupStaleSockets(60_000, 80_000);
  assert.equal(notExpired.expiredSocketIds.length, 0);

  const expired = store.cleanupStaleSockets(60_000, 95_000);
  assert.deepEqual(expired.expiredSocketIds, ['s-off', 's-free']);
  assert.deepEqual(expired.offlineUserIds, ['u-free']);
  assert.equal(store.isUserOnline('u-free'), false);
});

test('counts unique room members accurately across multiple tabs', () => {
  const store = new InMemoryPresenceStore();
  store.registerSocket({ userId: 'u1', username: 'Alice', socketId: 's1' });
  store.registerSocket({ userId: 'u1', username: 'Alice', socketId: 's2' });
  store.setActiveRoom('s1', 'r1');
  store.setActiveRoom('s2', 'r1');

  const counts = store.getRoomOnlineCounts([{ id: 'r1', memberIds: ['u1', 'u2'] }]);
  assert.equal(counts.get('r1'), 1);

  store.setInLiveGame('s1', true);
  store.unregisterSocket('s2');
  const countsInGame = store.getRoomOnlineCounts([{ id: 'r1', memberIds: ['u1', 'u2'] }]);
  assert.equal(countsInGame.get('r1'), 0);
});
