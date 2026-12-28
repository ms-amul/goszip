import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptLiveGameAction,
  getLiveGameState,
  recordLiveGameState,
} from '@/lib/realtimeHub';

test('versions live game states, rejects stale snapshots, and dedupes actions', () => {
  const roomId = 'g-recovery-test';
  const v1 = recordLiveGameState(roomId, { gameMode: 'uno', turn: 0 });
  assert.equal(v1.accepted, true);
  assert.equal(v1.snapshot.version, 1);

  const v2 = recordLiveGameState(roomId, { gameMode: 'uno', turn: 1 });
  assert.equal(v2.accepted, true);
  assert.equal(v2.snapshot.version, 2);

  const stale = recordLiveGameState(roomId, { gameMode: 'uno', version: 1, turn: 0 });
  assert.equal(stale.accepted, false);
  assert.equal(getLiveGameState(roomId)?.version, 2);

  assert.equal(acceptLiveGameAction(roomId, 'act-1'), true);
  assert.equal(acceptLiveGameAction(roomId, 'act-1'), false);
  assert.equal(acceptLiveGameAction(roomId, 'act-2'), true);
});
