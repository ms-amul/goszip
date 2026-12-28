import test from 'node:test';
import assert from 'node:assert/strict';
import { RadioSessionEngine } from '@/lib/radioSessionEngine';

test('initializes non-repeating shuffle cycle and avoids consecutive duplicates across cycles', () => {
  const engine = new RadioSessionEngine();
  const { state } = engine.joinSession({
    sessionKey: 'room:r-test1',
    socketId: 's1',
    context: 'room',
    hostUsername: 'Alice',
    playlistId: 'bollywood-party',
    now: 10_000,
  });

  const seenInCycle = new Set(state.queue.map(t => t.videoId));
  assert.equal(seenInCycle.size, state.queue.length);

  let current = state;
  for (let i = 0; i < state.queue.length; i += 1) {
    const lastId = current.queue[current.index].videoId;
    const nextRes = engine.applyCommand('room:r-test1', { type: 'next', commandId: `cmd-${i}` }, 11_000 + i);
    assert.ok(nextRes.state);
    current = nextRes.state;
    if (i === state.queue.length - 1 && current.queue.length > 1) {
      assert.notEqual(current.queue[current.index].videoId, lastId);
    }
  }
});

test('play while playing does not restart track; simultaneous next/ended commands are idempotent', () => {
  const engine = new RadioSessionEngine();
  const { state: initial } = engine.joinSession({
    sessionKey: 'room:r-test2',
    socketId: 's1',
    context: 'room',
    hostUsername: 'Alice',
    playlistId: 'bollywood-trending',
    now: 20_000,
  });

  const playAgain = engine.applyCommand('room:r-test2', { type: 'play', commandId: 'play-1' }, 25_000);
  assert.equal(playAgain.changed, false);
  assert.equal(playAgain.state?.startedAt, 20_000);

  const ended1 = engine.applyCommand(
    'room:r-test2',
    { type: 'ended', expectedTrackId: initial.queue[0].videoId, expectedVersion: initial.version, commandId: 'end-1' },
    30_000
  );
  const ended2 = engine.applyCommand(
    'room:r-test2',
    { type: 'ended', expectedTrackId: initial.queue[0].videoId, expectedVersion: initial.version, commandId: 'end-2' },
    30_050
  );
  assert.equal(ended1.changed, true);
  assert.equal(ended2.changed, false);
  assert.equal(ended2.deduped, true);
  assert.equal(ended2.state?.version, ended1.state?.version);

  // Previous returns to the actual history track
  const prev = engine.applyCommand('room:r-test2', { type: 'prev', commandId: 'prev-1' }, 31_000);
  assert.equal(prev.changed, true);
  assert.equal(prev.state?.queue[prev.state.index].videoId, initial.queue[0].videoId);
});

test('isolates sessions across rooms and personal chats, and stops on last listener leave', () => {
  const engine = new RadioSessionEngine();
  const roomA = engine.joinSession({
    sessionKey: 'room:r-a',
    socketId: 'sA',
    context: 'room',
    hostUsername: 'Alice',
    playlistId: 'bollywood-trending',
    now: 1000,
  });
  const dmAB = engine.joinSession({
    sessionKey: 'dm:u1:u2',
    socketId: 'sB',
    context: 'personal',
    hostUsername: 'Bob',
    playlistId: 'telugu-latest-hits',
    now: 1000,
  });

  assert.notEqual(roomA.state.sessionId, dmAB.state.sessionId);
  assert.equal(roomA.state.playlistId, 'bollywood-trending');
  assert.equal(dmAB.state.playlistId, 'telugu-latest-hits');

  // Joining existing room mid-track does not restart or reshuffle
  const midJoin = engine.joinSession({
    sessionKey: 'room:r-a',
    socketId: 'sA2',
    context: 'room',
    hostUsername: 'Charlie',
    now: 50_000,
  });
  assert.equal(midJoin.created, false);
  assert.equal(midJoin.state.sessionId, roomA.state.sessionId);
  assert.equal(midJoin.state.startedAt, 1000);
  assert.equal(midJoin.state.listenerCount, 2);

  // Selecting same playlist does not restart
  const sameSwitch = engine.applyCommand('room:r-a', { type: 'switch_playlist', playlistId: 'bollywood-trending', commandId: 'sw-same' });
  assert.equal(sameSwitch.changed, false);

  // Switching to different playlist updates queue & official youtubePlaylistId
  const diffSwitch = engine.applyCommand('room:r-a', { type: 'switch_playlist', playlistId: 'bollywood-sad-breakup', commandId: 'sw-diff' });
  assert.equal(diffSwitch.changed, true);
  assert.equal(diffSwitch.state?.playlistId, 'bollywood-sad-breakup');
  assert.equal(diffSwitch.state?.customPlaylistId, 'PLinVjP-aRmlutVqWt3iaQpkbFaMRp0uWv');

  const leave1 = engine.leaveSession('room:r-a', 'sA');
  assert.equal(leave1.stopped, false);
  const leave2 = engine.leaveSession('room:r-a', 'sA2');
  assert.equal(leave2.stopped, true);
  assert.equal(engine.getSnapshot('room:r-a'), null);
});
