'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const engine = require('./engine');

const ROOT = __dirname;
const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/engine.js', ['engine.js', 'text/javascript; charset=utf-8']],
  ['/qrcode.js', ['qrcode.js', 'text/javascript; charset=utf-8']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json; charset=utf-8']],
  ['/sw.js', ['sw.js', 'text/javascript; charset=utf-8']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
]);

function randomToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function roomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) code += alphabet[crypto.randomInt(alphabet.length)];
  return code;
}

function cleanName(name, fallback) {
  const text = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  return text || fallback;
}

function normalizeConfig(config = {}) {
  return {
    mode: config.mode === 'challenge' ? 'challenge' : 'simple',
    playerCount: Math.min(4, Math.max(2, Number(config.playerCount || 4))),
    pawnCount: Math.min(4, Math.max(1, Number(config.pawnCount || 2))),
  };
}

function createStore(dbPath) {
  const store = {
    db: null,
    saveRoom() {},
    loadRooms() { return []; },
    recordMatch() {},
    close() {},
  };
  if (!dbPath) return store;
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE IF NOT EXISTS rooms (
        code TEXT PRIMARY KEY,
        snapshot TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        mode TEXT NOT NULL,
        winner_id TEXT,
        winner_name TEXT,
        turn_count INTEGER NOT NULL,
        state_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
    store.db = db;
    store.saveRoom = (room) => {
      const snapshot = JSON.stringify(serializeRoom(room));
      db.prepare('INSERT INTO rooms(code, snapshot, updated_at) VALUES(?, ?, ?) ON CONFLICT(code) DO UPDATE SET snapshot=excluded.snapshot, updated_at=excluded.updated_at')
        .run(room.code, snapshot, new Date().toISOString());
    };
    store.loadRooms = () => db.prepare('SELECT snapshot FROM rooms').all().map((row) => JSON.parse(row.snapshot));
    store.recordMatch = (room) => {
      if (!room.game || room.game.phase !== 'GAME_OVER') return;
      const winner = room.game.players.find((p) => p.id === room.game.winnerId);
      db.prepare('INSERT OR IGNORE INTO matches(id, room_code, mode, winner_id, winner_name, turn_count, state_json, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
        .run(`${room.code}:${room.game.id}:${room.game.revision}`, room.code, room.game.mode, room.game.winnerId, winner ? winner.name : null, room.game.turnCount, JSON.stringify(room.game), new Date().toISOString());
    };
    store.close = () => { try { db.close(); } catch (_) {} };
  } catch (error) {
    console.warn(`SQLite tidak tersedia, server memakai memori saja: ${error.message}`);
  }
  return store;
}

function serializeRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    config: room.config,
    status: room.status,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      colorName: p.colorName,
      ready: p.ready,
      connected: false,
      sessionToken: p.sessionToken,
      left: Boolean(p.left),
    })),
    game: room.game,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    matchRecordedRevision: room.matchRecordedRevision || null,
  };
}

function hydrateRoom(snapshot) {
  return {
    ...snapshot,
    players: (snapshot.players || []).map((p) => ({ ...p, connected: false, socketId: null })),
    game: snapshot.game || null,
  };
}

function publicPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    color: player.color,
    colorName: player.colorName,
    ready: Boolean(player.ready),
    connected: Boolean(player.connected),
    left: Boolean(player.left),
  };
}

function publicRoom(room, viewerId) {
  const full = room.players.filter((p) => !p.left).length === room.config.playerCount;
  const allReady = full && room.players.filter((p) => !p.left).every((p) => p.ready);
  return {
    code: room.code,
    hostId: room.hostId,
    config: room.config,
    status: room.status,
    players: room.players.map(publicPlayer),
    meId: viewerId || null,
    isHost: viewerId === room.hostId,
    canStart: room.status === 'lobby' && viewerId === room.hostId && allReady,
    full,
    allReady,
  };
}

function gamePayload(room) {
  if (!room.game) return null;
  return {
    game: room.game,
    legalMoves: engine.getLegalMoves(room.game, room.game.currentPlayerId, room.game.dice),
  };
}

function createGameServer(options = {}) {
  const basePath = String(options.basePath || process.env.BASE_PATH || '').replace(/\/$/, '');
  const dbPath = options.dbPath === undefined ? (process.env.DB_PATH || path.join(ROOT, 'data', 'snake-ladder.sqlite')) : options.dbPath;
  if (dbPath && dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const store = createStore(dbPath);
  const rooms = new Map();
  for (const snapshot of store.loadRooms()) {
    const room = hydrateRoom(snapshot);
    if (room && room.code) rooms.set(room.code, room);
  }

  const server = http.createServer((req, res) => {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (basePath && pathname.startsWith(basePath)) pathname = pathname.slice(basePath.length) || '/';

    if (pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size, sqlite: Boolean(store.db), version: '1.0.0' }));
      return;
    }

    const entry = STATIC_FILES.get(pathname);
    if (!entry) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Tidak ditemukan');
      return;
    }
    const [file, type] = entry;
    fs.readFile(path.join(ROOT, file), (error, data) => {
      if (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Gagal membaca file');
        return;
      }
      res.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': file === 'sw.js' ? 'no-cache' : 'public, max-age=300',
      });
      res.end(data);
    });
  });

  const io = new Server(server, {
    path: `${basePath}/socket.io`,
    cors: { origin: true, methods: ['GET', 'POST'] },
    maxHttpBufferSize: 1e6,
  });

  function persist(room) {
    room.updatedAt = new Date().toISOString();
    try { store.saveRoom(room); } catch (error) { console.warn(`Gagal menyimpan room ${room.code}: ${error.message}`); }
  }

  function emitRoom(room) {
    for (const player of room.players) {
      if (player.socketId) io.to(player.socketId).emit('room:state', publicRoom(room, player.id));
    }
  }

  function emitGame(room) {
    const payload = gamePayload(room);
    if (!payload) return;
    for (const player of room.players) {
      if (player.socketId) io.to(player.socketId).emit('game:state', payload);
    }
    if (room.game.phase === 'GAME_OVER' && room.matchRecordedRevision !== room.game.revision) {
      room.matchRecordedRevision = room.game.revision;
      try { store.recordMatch(room); } catch (error) { console.warn(`Gagal mencatat hasil: ${error.message}`); }
      persist(room);
    }
  }

  function findSocketPlayer(socket) {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return { room: null, player: null };
    const player = room.players.find((p) => p.id === socket.data.playerId) || null;
    return { room, player };
  }

  function rateLimited(socket, key, ms = 220) {
    const now = Date.now();
    socket.data.rate = socket.data.rate || {};
    if (socket.data.rate[key] && now - socket.data.rate[key] < ms) return true;
    socket.data.rate[key] = now;
    return false;
  }

  function isRateLimited(socket, key, ms = 220) {
    const now = Date.now();
    socket.data.rate = socket.data.rate || {};
    return Boolean(socket.data.rate[key] && now - socket.data.rate[key] < ms);
  }

  function markRate(socket, key) {
    socket.data.rate = socket.data.rate || {};
    socket.data.rate[key] = Date.now();
  }

  function bindSocket(socket, room, player) {
    socket.data.roomCode = room.code;
    socket.data.playerId = player.id;
    player.socketId = socket.id;
    player.connected = true;
    player.left = false;
    socket.join(room.code);
  }

  function ackError(callback, error) {
    if (typeof callback === 'function') callback({ ok: false, error });
  }

  io.on('connection', (socket) => {
    socket.on('room:create', (payload = {}, callback) => {
      if (rateLimited(socket, 'create', 500)) return ackError(callback, 'Terlalu cepat. Coba lagi sebentar.');
      if (rooms.size >= 300) return ackError(callback, 'Server room sedang penuh.');
      let code = roomCode();
      while (rooms.has(code)) code = roomCode();
      const config = normalizeConfig(payload.config);
      const host = {
        id: 'u1',
        name: cleanName(payload.name, 'Host'),
        color: engine.COLORS[0].value,
        colorName: engine.COLORS[0].name,
        ready: true,
        connected: true,
        sessionToken: randomToken(),
        socketId: socket.id,
        left: false,
      };
      const room = {
        code,
        hostId: host.id,
        config,
        status: 'lobby',
        players: [host],
        game: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        matchRecordedRevision: null,
      };
      rooms.set(code, room);
      bindSocket(socket, room, host);
      persist(room);
      emitRoom(room);
      if (typeof callback === 'function') callback({ ok: true, code, playerId: host.id, sessionToken: host.sessionToken, room: publicRoom(room, host.id) });
      return undefined;
    });

    socket.on('room:join', (payload = {}, callback) => {
      if (rateLimited(socket, 'join', 500)) return ackError(callback, 'Terlalu cepat. Coba lagi sebentar.');
      const code = String(payload.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return ackError(callback, 'Room tidak ditemukan.');
      if (room.status !== 'lobby') return ackError(callback, 'Pertandingan sudah dimulai. Gunakan reconnect dari perangkat yang sama.');
      const activePlayers = room.players.filter((p) => !p.left);
      if (activePlayers.length >= room.config.playerCount) return ackError(callback, 'Room sudah penuh.');
      const index = room.players.length;
      const player = {
        id: `u${index + 1}`,
        name: cleanName(payload.name, `Pemain ${index + 1}`),
        color: engine.COLORS[index % engine.COLORS.length].value,
        colorName: engine.COLORS[index % engine.COLORS.length].name,
        ready: false,
        connected: true,
        sessionToken: randomToken(),
        socketId: socket.id,
        left: false,
      };
      room.players.push(player);
      bindSocket(socket, room, player);
      persist(room);
      emitRoom(room);
      if (typeof callback === 'function') callback({ ok: true, code, playerId: player.id, sessionToken: player.sessionToken, room: publicRoom(room, player.id) });
      return undefined;
    });

    socket.on('room:reconnect', (payload = {}, callback) => {
      const code = String(payload.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return ackError(callback, 'Room tidak ditemukan.');
      const player = room.players.find((p) => p.sessionToken && p.sessionToken === payload.sessionToken);
      if (!player) return ackError(callback, 'Sesi reconnect tidak valid.');
      bindSocket(socket, room, player);
      persist(room);
      emitRoom(room);
      emitGame(room);
      if (typeof callback === 'function') callback({ ok: true, code, playerId: player.id, room: publicRoom(room, player.id), ...gamePayload(room) });
      return undefined;
    });

    socket.on('player:ready', (payload = {}, callback) => {
      const { room, player } = findSocketPlayer(socket);
      if (!room || !player) return ackError(callback, 'Belum masuk room.');
      if (room.status !== 'lobby') return ackError(callback, 'Ready hanya bisa diubah di lobby.');
      player.ready = Boolean(payload.ready);
      persist(room);
      emitRoom(room);
      if (typeof callback === 'function') callback({ ok: true, room: publicRoom(room, player.id) });
      return undefined;
    });

    socket.on('game:start', (_payload = {}, callback) => {
      const { room, player } = findSocketPlayer(socket);
      if (!room || !player) return ackError(callback, 'Belum masuk room.');
      if (player.id !== room.hostId) return ackError(callback, 'Hanya host yang bisa memulai.');
      const activePlayers = room.players.filter((p) => !p.left);
      if (room.status !== 'lobby') return ackError(callback, 'Pertandingan sudah berjalan.');
      if (activePlayers.length !== room.config.playerCount) return ackError(callback, 'Jumlah pemain belum sesuai.');
      if (!activePlayers.every((p) => p.ready)) return ackError(callback, 'Semua pemain harus Ready dulu.');
      room.game = engine.createGame({
        mode: room.config.mode,
        playerCount: room.config.playerCount,
        pawnCount: room.config.pawnCount,
        players: activePlayers.map((p) => ({ id: p.id, name: p.name, color: p.color, colorName: p.colorName, isBot: false })),
      });
      room.status = 'playing';
      room.matchRecordedRevision = null;
      persist(room);
      emitRoom(room);
      emitGame(room);
      if (typeof callback === 'function') callback({ ok: true, ...gamePayload(room) });
      return undefined;
    });

    socket.on('game:roll', (payload = {}, callback) => {
      if (isRateLimited(socket, 'roll')) return ackError(callback, 'Terlalu cepat.');
      const { room, player } = findSocketPlayer(socket);
      if (!room || !player || !room.game) return ackError(callback, 'Pertandingan belum mulai.');
      if (room.game.currentPlayerId !== player.id) return ackError(callback, 'Bukan giliranmu.');
      if (payload.revision !== undefined && payload.revision !== room.game.revision) return ackError(callback, 'State sudah berubah. Tunggu sinkronisasi.');
      const result = engine.rollDice(room.game);
      if (!result.ok) return ackError(callback, result.error);
      markRate(socket, 'roll');
      persist(room);
      emitGame(room);
      if (typeof callback === 'function') callback({ ok: true, ...gamePayload(room) });
      return undefined;
    });

    socket.on('game:move', (payload = {}, callback) => {
      if (isRateLimited(socket, 'move')) return ackError(callback, 'Terlalu cepat.');
      const { room, player } = findSocketPlayer(socket);
      if (!room || !player || !room.game) return ackError(callback, 'Pertandingan belum mulai.');
      if (room.game.currentPlayerId !== player.id) return ackError(callback, 'Bukan giliranmu.');
      if (payload.revision !== undefined && payload.revision !== room.game.revision) return ackError(callback, 'State sudah berubah. Tunggu sinkronisasi.');
      const result = engine.applyMove(room.game, player.id, String(payload.pawnId || ''));
      if (!result.ok) return ackError(callback, result.error);
      markRate(socket, 'move');
      if (room.game.phase === 'GAME_OVER') room.status = 'finished';
      persist(room);
      emitRoom(room);
      emitGame(room);
      if (typeof callback === 'function') callback({ ok: true, ...gamePayload(room) });
      return undefined;
    });

    socket.on('game:benefit', (payload = {}, callback) => {
      if (isRateLimited(socket, 'benefit')) return ackError(callback, 'Terlalu cepat.');
      const { room, player } = findSocketPlayer(socket);
      if (!room || !player || !room.game) return ackError(callback, 'Pertandingan belum mulai.');
      if (room.game.currentPlayerId !== player.id) return ackError(callback, 'Bukan giliranmu.');
      if (payload.revision !== undefined && payload.revision !== room.game.revision) return ackError(callback, 'State sudah berubah. Tunggu sinkronisasi.');
      const result = engine.resolveBenefit(room.game, player.id);
      if (!result.ok) return ackError(callback, result.error);
      markRate(socket, 'benefit');
      persist(room);
      emitRoom(room);
      emitGame(room);
      if (typeof callback === 'function') callback({ ok: true, ...gamePayload(room) });
      return undefined;
    });

    socket.on('game:rematch', (_payload = {}, callback) => {
      const { room, player } = findSocketPlayer(socket);
      if (!room || !player) return ackError(callback, 'Belum masuk room.');
      if (player.id !== room.hostId) return ackError(callback, 'Hanya host yang bisa rematch.');
      if (!room.game || room.game.phase !== 'GAME_OVER') return ackError(callback, 'Rematch hanya setelah pertandingan selesai.');
      const activePlayers = room.players.filter((p) => !p.left);
      room.game = engine.createGame({
        mode: room.config.mode,
        playerCount: room.config.playerCount,
        pawnCount: room.config.pawnCount,
        players: activePlayers.map((p) => ({ id: p.id, name: p.name, color: p.color, colorName: p.colorName, isBot: false })),
      });
      room.status = 'playing';
      room.matchRecordedRevision = null;
      persist(room);
      emitRoom(room);
      emitGame(room);
      if (typeof callback === 'function') callback({ ok: true, ...gamePayload(room) });
      return undefined;
    });

    socket.on('room:reset', (_payload = {}, callback) => {
      const { room, player } = findSocketPlayer(socket);
      if (!room || !player) return ackError(callback, 'Belum masuk room.');
      if (player.id !== room.hostId) return ackError(callback, 'Hanya host yang bisa reset room.');
      room.game = null;
      room.status = 'lobby';
      room.players.forEach((p) => { p.ready = p.id === room.hostId; });
      persist(room);
      emitRoom(room);
      if (typeof callback === 'function') callback({ ok: true, room: publicRoom(room, player.id) });
      return undefined;
    });

    socket.on('room:leave', (_payload = {}, callback) => {
      const { room, player } = findSocketPlayer(socket);
      if (!room || !player) return ackError(callback, 'Belum masuk room.');
      if (room.status === 'lobby') {
        room.players = room.players.filter((p) => p.id !== player.id);
        if (room.players.length === 0) {
          rooms.delete(room.code);
        } else {
          if (room.hostId === player.id) {
            room.hostId = room.players[0].id;
            room.players[0].ready = true;
          }
          persist(room);
          emitRoom(room);
        }
      } else {
        player.connected = false;
        player.socketId = null;
        player.left = true;
        persist(room);
        emitRoom(room);
      }
      socket.leave(room.code);
      socket.data.roomCode = null;
      socket.data.playerId = null;
      if (typeof callback === 'function') callback({ ok: true });
      return undefined;
    });

    socket.on('disconnect', () => {
      const { room, player } = findSocketPlayer(socket);
      if (!room || !player) return;
      if (player.socketId === socket.id) {
        player.connected = false;
        player.socketId = null;
        persist(room);
        emitRoom(room);
      }
    });
  });

  return {
    server,
    io,
    rooms,
    store,
    listen(port = Number(process.env.PORT || 3310), host = process.env.HOST || '0.0.0.0') {
      return new Promise((resolve) => server.listen(port, host, () => resolve(server.address())));
    },
    close() {
      return new Promise((resolve) => {
        io.close(() => {
          store.close();
          resolve();
        });
      });
    },
  };
}

if (require.main === module) {
  const app = createGameServer();
  app.listen().then((address) => {
    console.log(`Snake & Ladder Party berjalan di http://localhost:${address.port}`);
  });
}

module.exports = { createGameServer, normalizeConfig };
