'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { createGameServer } = require('../server');

function emit(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function waitFor(socket, event) {
  return new Promise((resolve) => socket.once(event, resolve));
}

function connect(url) {
  return io(url, { transports: ['websocket'], forceNew: true });
}

test('private room syncs authoritative state, rejects stale revision, and reconnects without duplicate', async () => {
  const app = createGameServer({ dbPath: ':memory:' });
  const address = await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${address.port}`;
  const host = connect(url);
  const guest = connect(url);
  try {
    await Promise.all([waitFor(host, 'connect'), waitFor(guest, 'connect')]);
    const created = await emit(host, 'room:create', {
      name: 'Host',
      config: { mode: 'simple', playerCount: 2, pawnCount: 1 },
    });
    assert.equal(created.ok, true);
    assert.match(created.code, /^[A-Z0-9]{6}$/);

    const joined = await emit(guest, 'room:join', { code: created.code, name: 'Guest' });
    assert.equal(joined.ok, true);
    const ready = await emit(guest, 'player:ready', { ready: true });
    assert.equal(ready.ok, true);

    const started = await emit(host, 'game:start', {});
    assert.equal(started.ok, true);
    assert.equal(started.game.players.length, 2);
    assert.equal(started.game.phase, 'WAIT_ROLL');

    const currentId = started.game.currentPlayerId;
    const currentSocket = currentId === created.playerId ? host : guest;
    const otherSocket = currentId === created.playerId ? guest : host;

    const wrongTurn = await emit(otherSocket, 'game:roll', { revision: started.game.revision });
    assert.equal(wrongTurn.ok, false);

    const stale = await emit(currentSocket, 'game:roll', { revision: started.game.revision + 99 });
    assert.equal(stale.ok, false);

    const rolled = await emit(currentSocket, 'game:roll', { revision: started.game.revision });
    assert.equal(rolled.ok, true);
    assert.equal(rolled.game.phase, 'WAIT_MOVE');
    assert.equal(rolled.legalMoves.length, 1);

    const moved = await emit(currentSocket, 'game:move', {
      pawnId: rolled.legalMoves[0].pawnId,
      revision: rolled.game.revision,
    });
    assert.equal(moved.ok, true);
    let finalGame = moved.game;
    if (finalGame.phase === 'WAIT_BENEFIT') {
      const benefit = await emit(currentSocket, 'game:benefit', { revision: finalGame.revision });
      assert.equal(benefit.ok, true);
      finalGame = benefit.game;
    }
    assert.equal(finalGame.phase, 'WAIT_ROLL');
    if ((rolled.game.lastDice || rolled.game.dice) === 6) assert.equal(finalGame.currentPlayerId, currentId);
    else assert.notEqual(finalGame.currentPlayerId, currentId);

    guest.disconnect();
    const guest2 = connect(url);
    try {
      await waitFor(guest2, 'connect');
      const reconnected = await emit(guest2, 'room:reconnect', { code: created.code, sessionToken: joined.sessionToken });
      assert.equal(reconnected.ok, true);
      assert.equal(reconnected.playerId, joined.playerId);
      assert.equal(reconnected.room.players.length, 2);
      assert.equal(reconnected.game.revision, finalGame.revision);

      const left = await emit(guest2, 'room:leave', {});
      assert.equal(left.ok, true);
      const guest3 = connect(url);
      try {
        await waitFor(guest3, 'connect');
        const resumed = await emit(guest3, 'room:reconnect', { code: created.code, sessionToken: joined.sessionToken });
        assert.equal(resumed.ok, true);
        assert.equal(resumed.playerId, joined.playerId);
        assert.equal(resumed.room.players.length, 2);
        assert.equal(resumed.game.revision, finalGame.revision);
      } finally {
        guest3.disconnect();
      }
    } finally {
      guest2.disconnect();
    }
  } finally {
    host.disconnect();
    guest.disconnect();
    await app.close();
  }
});
