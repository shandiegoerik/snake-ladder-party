(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SnakeLadderEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const COLORS = [
    { id: 'red', name: 'Merah', value: '#E65355' },
    { id: 'blue', name: 'Biru', value: '#4389E9' },
    { id: 'green', name: 'Hijau', value: '#39A66B' },
    { id: 'yellow', name: 'Kuning', value: '#E7AD31' },
  ];

  const DEFAULT_BOARD = Object.freeze({
    ladders: Object.freeze({ 3: 22, 8: 30, 20: 41, 39: 60, 56: 79, 71: 92 }),
    snakes: Object.freeze({ 98: 76, 87: 53, 64: 36, 47: 26, 31: 14 }),
  });

  const BENEFITS = Object.freeze([
    Object.freeze({
      id: 'shield',
      label: 'Perisai Anti-Tabrak',
      icon: '🛡',
      description: 'Saat bidak ini ditabrak lawan, bidak tidak kembali ke base.',
    }),
    Object.freeze({
      id: 'ladderLock',
      label: 'Kunci Tangga',
      icon: '🔒',
      description: 'Saat bidak ini mendapat tangga, bidak tidak bisa naik satu kali.',
    }),
    Object.freeze({
      id: 'snakeShield',
      label: 'Anti-Ular',
      icon: '🐍',
      description: 'Saat bidak ini mendapat ular, bidak tidak bisa turun satu kali.',
    }),
    Object.freeze({
      id: 'doubleDice',
      label: 'Dadu ×2',
      icon: '🎲',
      description: 'Kocokan dadu berikutnya angkanya dikali 2.',
    }),
    Object.freeze({
      id: 'backwardDice',
      label: 'Mundur',
      icon: '↩',
      description: 'Kocokan berikutnya bidak bergerak mundur sesuai angka dadu.',
    }),
  ]);

  const DEFAULT_BENEFIT_COUNT = 4;
  const DEFAULT_BENEFIT_SQUARES = Object.freeze([16, 33, 68, 80]);

  function clone(value) {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function createRng(seed) {
    let t = Number(seed >>> 0) || 1;
    return function rng() {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(items, rng) {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function normalizeBoard(board) {
    const source = board || DEFAULT_BOARD;
    const ladders = {};
    const snakes = {};
    for (const [from, to] of Object.entries(source.ladders || {})) ladders[Number(from)] = Number(to);
    for (const [from, to] of Object.entries(source.snakes || {})) snakes[Number(from)] = Number(to);
    return { ladders, snakes };
  }

  function validateBoard(board) {
    const normalized = normalizeBoard(board);
    const errors = [];
    const starts = new Set();
    const check = (kind, from, to) => {
      if (!Number.isInteger(from) || !Number.isInteger(to)) errors.push(`${kind} ${from}->${to} harus bilangan bulat`);
      if (from < 2 || from > 99) errors.push(`${kind} ${from}->${to} titik awal harus 2-99`);
      if (to < 1 || to > 100) errors.push(`${kind} ${from}->${to} titik akhir harus 1-100`);
      if (kind === 'ladder' && to <= from) errors.push(`ladder ${from}->${to} harus naik`);
      if (kind === 'snake' && to >= from) errors.push(`snake ${from}->${to} harus turun`);
      if (starts.has(from)) errors.push(`titik awal ${from} dipakai lebih dari sekali`);
      starts.add(from);
    };
    for (const [from, to] of Object.entries(normalized.ladders)) check('ladder', Number(from), Number(to));
    for (const [from, to] of Object.entries(normalized.snakes)) check('snake', Number(from), Number(to));
    for (const to of [...Object.values(normalized.ladders), ...Object.values(normalized.snakes)]) {
      if (starts.has(to)) errors.push(`titik akhir ${to} tidak boleh menjadi titik awal ular/tangga lain`);
    }
    return { ok: errors.length === 0, errors, board: normalized };
  }

  function resolveTile(position, board) {
    const normalized = normalizeBoard(board);
    if (Object.prototype.hasOwnProperty.call(normalized.ladders, position)) {
      return { position: normalized.ladders[position], effect: 'ladder', from: position, to: normalized.ladders[position] };
    }
    if (Object.prototype.hasOwnProperty.call(normalized.snakes, position)) {
      return { position: normalized.snakes[position], effect: 'snake', from: position, to: normalized.snakes[position] };
    }
    return { position, effect: null, from: position, to: position };
  }

  function emptyEffects() {
    return { shield: 0, ladderLock: 0, snakeShield: 0 };
  }

  function normalizeEffects(effects) {
    const normalized = emptyEffects();
    if (effects && typeof effects === 'object') {
      for (const id of Object.keys(normalized)) {
        normalized[id] = Math.max(0, Number(effects[id] || 0));
      }
    }
    return normalized;
  }

  function benefitForbiddenSquares(board) {
    const normalized = normalizeBoard(board);
    const forbidden = new Set([1, 100]);
    for (const [from, to] of Object.entries(normalized.ladders)) { forbidden.add(Number(from)); forbidden.add(Number(to)); }
    for (const [from, to] of Object.entries(normalized.snakes)) { forbidden.add(Number(from)); forbidden.add(Number(to)); }
    return forbidden;
  }

  function generateBenefitSquares(board, rng = Math.random, count = DEFAULT_BENEFIT_COUNT) {
    const forbidden = benefitForbiddenSquares(board);
    const candidates = [];
    for (let square = 2; square <= 99; square += 1) {
      if (!forbidden.has(square)) candidates.push(square);
    }
    return shuffle(candidates, rng).slice(0, Math.min(Math.max(0, Number(count || 0)), candidates.length)).sort((a, b) => a - b);
  }

  function normalizeBenefitSquares(squares, board) {
    const forbidden = benefitForbiddenSquares(board);
    const unique = [...new Set((Array.isArray(squares) ? squares : []).map(Number))]
      .filter((square) => Number.isInteger(square) && square >= 2 && square <= 99 && !forbidden.has(square))
      .sort((a, b) => a - b);
    return unique;
  }

  function cleanName(name, fallback) {
    const text = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    return text || fallback;
  }

  function createGame(options = {}) {
    const mode = options.mode === 'challenge' ? 'challenge' : 'simple';
    const playerCount = Math.min(4, Math.max(2, Number(options.playerCount || (options.players && options.players.length) || 4)));
    const pawnCount = Math.min(4, Math.max(1, Number(options.pawnCount || 2)));
    const rng = typeof options.rng === 'function' ? options.rng : Math.random;
    const boardCheck = validateBoard(options.board || DEFAULT_BOARD);
    if (!boardCheck.ok) throw new Error(`Papan tidak valid: ${boardCheck.errors.join('; ')}`);

    const inputPlayers = Array.isArray(options.players) ? options.players : [];
    let players = Array.from({ length: playerCount }, (_, index) => {
      const input = inputPlayers[index] || {};
      const id = String(input.id || `p${index + 1}`);
      return {
        id,
        name: cleanName(input.name, input.isBot ? `Bot ${index}` : `Pemain ${index + 1}`),
        color: input.color || COLORS[index % COLORS.length].value,
        colorName: input.colorName || COLORS[index % COLORS.length].name,
        isBot: Boolean(input.isBot),
        pawns: Array.from({ length: pawnCount }, (_, pawnIndex) => ({
          id: `${id}-pawn-${pawnIndex + 1}`,
          index: pawnIndex + 1,
          position: 0,
          effects: emptyEffects(),
        })),
        doubleDice: 0,
        backwardDice: 0,
        stats: { rolls: 0, ladders: 0, snakes: 0, finishes: 0, captures: 0, captured: 0, benefits: 0 },
      };
    });

    if (options.shuffleOrder !== false) players = shuffle(players, rng);

    const benefitSquares = Array.isArray(options.benefitSquares)
      ? normalizeBenefitSquares(options.benefitSquares, boardCheck.board)
      : options.benefitCount === undefined
        ? [...DEFAULT_BENEFIT_SQUARES]
        : generateBenefitSquares(boardCheck.board, rng, options.benefitCount);

    return {
      id: options.id || `game-${Date.now().toString(36)}`,
      mode,
      board: boardCheck.board,
      benefitSquares,
      players,
      currentPlayerIndex: 0,
      currentPlayerId: players[0].id,
      dice: null,
      rawDice: null,
      lastDice: null,
      lastDiceMultiplier: 1,
      diceDirection: 1,
      lastDiceDirection: 1,
      phase: 'WAIT_ROLL',
      winnerId: null,
      revision: 0,
      turnCount: 0,
      bonusRolls: 0,
      pendingBenefit: null,
      lastEvent: { type: 'created', playerId: players[0].id },
      lastMove: null,
      createdAt: new Date().toISOString(),
    };
  }

  function currentPlayer(state) {
    return state.players[state.currentPlayerIndex] || state.players.find((p) => p.id === state.currentPlayerId) || null;
  }

  function findPlayer(state, playerId) {
    return state.players.find((p) => p.id === playerId) || null;
  }

  function pathForMove(from, landing, direction = 1) {
    if (direction < 0) return Array.from({ length: from - landing }, (_, i) => from - i - 1);
    if (from === 0) return Array.from({ length: landing }, (_, i) => i + 1);
    return Array.from({ length: landing - from }, (_, i) => from + i + 1);
  }

  function capturePreview(state, player, resolvedTo) {
    if (!state || !player || resolvedTo <= 0 || resolvedTo >= 100) return [];
    const captures = [];
    for (const opponent of state.players) {
      if (opponent.id === player.id) continue;
      for (const opponentPawn of opponent.pawns) {
        if (opponentPawn.position === resolvedTo) {
          const effects = normalizeEffects(opponentPawn.effects);
          captures.push({
            playerId: opponent.id,
            playerName: opponent.name,
            pawnId: opponentPawn.id,
            pawnIndex: opponentPawn.index,
            shielded: effects.shield > 0,
          });
        }
      }
    }
    return captures;
  }

  function legalMoveForPawn(state, player, pawn, dice) {
    if (!player || !pawn || !Number.isInteger(dice) || dice < 1 || dice > 12) return null;
    if (pawn.position >= 100) return null;
    const rawDice = state && Number.isInteger(state.rawDice) ? state.rawDice : dice;
    const direction = state && state.diceDirection === -1 ? -1 : 1;

    let landing = null;
    let isExit = false;
    if (direction < 0) {
      if (pawn.position === 0) return null;
      landing = Math.max(0, pawn.position - dice);
    } else if (pawn.position === 0) {
      if (state.mode === 'challenge') {
        if (rawDice !== 6) return null;
        landing = 1;
      } else {
        landing = dice;
      }
      isExit = true;
    } else {
      landing = pawn.position + dice;
      if (landing > 100) return null;
    }

    const tile = landing > 0 ? resolveTile(landing, state.board) : { position: 0, effect: null, from: 0, to: 0 };
    const effects = normalizeEffects(pawn.effects);
    let resolvedTo = tile.position;
    let effect = tile.effect;
    let blockedEffect = null;
    if (tile.effect === 'ladder' && effects.ladderLock > 0) {
      resolvedTo = landing;
      effect = 'ladder_blocked';
      blockedEffect = 'ladderLock';
    } else if (tile.effect === 'snake' && effects.snakeShield > 0) {
      resolvedTo = landing;
      effect = 'snake_blocked';
      blockedEffect = 'snakeShield';
    }
    const captures = capturePreview(state, player, resolvedTo);
    const capturedCount = captures.filter((capture) => !capture.shielded).length;
    const shieldedCount = captures.filter((capture) => capture.shielded).length;
    const benefit = Array.isArray(state.benefitSquares) && state.benefitSquares.includes(resolvedTo) && resolvedTo !== 100;
    return {
      playerId: player.id,
      pawnId: pawn.id,
      pawnIndex: pawn.index,
      from: pawn.position,
      landing,
      direction,
      resolvedTo,
      effect,
      effectFrom: tile.effect ? tile.from : null,
      effectTo: tile.effect ? resolvedTo : null,
      blockedEffect,
      captures,
      capturedCount,
      shieldedCount,
      benefit,
      isExit,
      isFinish: resolvedTo === 100,
      path: pathForMove(pawn.position, landing, direction),
    };
  }

  function getLegalMoves(state, playerId = state.currentPlayerId, dice = state.dice) {
    if (!state || state.phase !== 'WAIT_MOVE') return [];
    const player = findPlayer(state, playerId);
    if (!player || player.id !== state.currentPlayerId) return [];
    return player.pawns.map((pawn) => legalMoveForPawn(state, player, pawn, dice)).filter(Boolean);
  }

  function advancePlayer(state) {
    state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
    state.currentPlayerId = state.players[state.currentPlayerIndex].id;
  }

  function resolveTurnAfterAction(state) {
    state.dice = null;
    state.rawDice = null;
    state.diceDirection = 1;
    state.phase = 'WAIT_ROLL';
    if (!state.bonusRolls || state.bonusRolls <= 0) {
      state.bonusRolls = 0;
      advancePlayer(state);
    }
  }

  function rollDice(state, rng = Math.random) {
    if (!state || state.phase !== 'WAIT_ROLL') return { ok: false, error: 'Dadu hanya bisa dikocok saat menunggu roll.' };
    const player = currentPlayer(state);
    if (!player) return { ok: false, error: 'Pemain aktif tidak ditemukan.' };

    const usingBonus = Boolean(state.bonusRolls && state.bonusRolls > 0);
    if (usingBonus) state.bonusRolls -= 1;

    const rawDice = 1 + Math.floor(Math.min(0.999999, Math.max(0, rng())) * 6);
    const diceMultiplier = player.doubleDice > 0 ? 2 : 1;
    if (diceMultiplier === 2) player.doubleDice -= 1;
    const diceDirection = player.backwardDice > 0 ? -1 : 1;
    if (diceDirection === -1) player.backwardDice -= 1;
    const dice = rawDice * diceMultiplier;
    state.dice = dice;
    state.rawDice = rawDice;
    state.lastDice = rawDice;
    state.lastDiceMultiplier = diceMultiplier;
    state.diceDirection = diceDirection;
    state.lastDiceDirection = diceDirection;
    state.turnCount += 1;
    player.stats.rolls += 1;
    state.phase = 'WAIT_MOVE';

    const legalMoves = getLegalMoves(state, player.id, dice);
    if (legalMoves.length === 0) {
      const bonusRollsEarned = rawDice === 6 ? 1 : 0;
      state.bonusRolls = (state.bonusRolls || 0) + bonusRollsEarned;
      const bonus = state.bonusRolls > 0;
      state.lastEvent = {
        type: 'no_moves',
        playerId: player.id,
        dice,
        rawDice,
        diceMultiplier,
        diceDirection,
        bonus,
        bonusRollsEarned,
        bonusRollsRemaining: state.bonusRolls,
        usingBonus,
        message: diceDirection === -1
          ? 'Benefit Mundur aktif, tetapi tidak ada bidak aktif untuk mundur.'
          : state.mode === 'challenge' && player.pawns.every((p) => p.position === 0 || p.position === 100)
            ? 'Butuh angka 6 untuk keluar base.'
            : 'Tidak ada langkah valid.',
      };
      resolveTurnAfterAction(state);
      state.revision += 1;
      return { ok: true, dice, legalMoves, event: clone(state.lastEvent), state };
    }

    state.lastEvent = {
      type: 'rolled',
      playerId: player.id,
      dice,
      rawDice,
      diceMultiplier,
      diceDirection,
      usingBonus,
      bonusRollsRemaining: state.bonusRolls || 0,
      legalPawnIds: legalMoves.map((m) => m.pawnId),
    };
    state.revision += 1;
    return { ok: true, dice, legalMoves, event: clone(state.lastEvent), state };
  }

  function applyMove(state, playerId, pawnId) {
    if (!state || state.phase !== 'WAIT_MOVE') return { ok: false, error: 'Belum ada dadu yang menunggu langkah.' };
    if (playerId !== state.currentPlayerId) return { ok: false, error: 'Bukan giliran pemain ini.' };
    const player = findPlayer(state, playerId);
    const pawn = player && player.pawns.find((p) => p.id === pawnId);
    if (!player || !pawn) return { ok: false, error: 'Bidak tidak ditemukan.' };

    const move = legalMoveForPawn(state, player, pawn, state.dice);
    if (!move) return { ok: false, error: 'Langkah bidak tidak valid.' };

    const dice = state.dice;
    const rawDice = Number.isInteger(state.rawDice) ? state.rawDice : dice;
    pawn.effects = normalizeEffects(pawn.effects);
    if (move.blockedEffect) pawn.effects[move.blockedEffect] = Math.max(0, pawn.effects[move.blockedEffect] - 1);
    pawn.position = move.resolvedTo;
    if (move.effect === 'ladder') player.stats.ladders += 1;
    if (move.effect === 'snake') player.stats.snakes += 1;
    if (move.isFinish) player.stats.finishes += 1;

    const captures = [];
    if (move.resolvedTo > 0 && move.resolvedTo < 100) {
      for (const opponent of state.players) {
        if (opponent.id === player.id) continue;
        for (const opponentPawn of opponent.pawns) {
          if (opponentPawn.position !== move.resolvedTo) continue;
          opponentPawn.effects = normalizeEffects(opponentPawn.effects);
          if (opponentPawn.effects.shield > 0) {
            opponentPawn.effects.shield -= 1;
            captures.push({ playerId: opponent.id, playerName: opponent.name, pawnId: opponentPawn.id, pawnIndex: opponentPawn.index, shielded: true });
          } else {
            opponentPawn.position = 0;
            opponent.stats.captured = (opponent.stats.captured || 0) + 1;
            player.stats.captures = (player.stats.captures || 0) + 1;
            captures.push({ playerId: opponent.id, playerName: opponent.name, pawnId: opponentPawn.id, pawnIndex: opponentPawn.index, shielded: false });
          }
        }
      }
    }
    const capturedCount = captures.filter((capture) => !capture.shielded).length;
    const shieldedCount = captures.filter((capture) => capture.shielded).length;
    move.captures = captures;
    move.capturedCount = capturedCount;
    move.shieldedCount = shieldedCount;

    const won = player.pawns.every((p) => p.position === 100);
    const bonusRollsEarned = won ? 0 : (rawDice === 6 ? 1 : 0) + (capturedCount > 0 ? 1 : 0);
    state.bonusRolls = (state.bonusRolls || 0) + bonusRollsEarned;
    const benefitPending = !won && move.benefit;
    state.lastMove = clone(move);
    state.lastEvent = {
      type: won ? 'win' : benefitPending ? 'benefit_pending' : 'move',
      playerId: player.id,
      pawnId: pawn.id,
      dice,
      rawDice,
      diceMultiplier: state.lastDiceMultiplier || 1,
      diceDirection: move.direction || 1,
      move: clone(move),
      captures: clone(captures),
      capturedCount,
      shieldedCount,
      bonus: state.bonusRolls > 0,
      bonusRollsEarned,
      bonusRollsRemaining: state.bonusRolls,
      benefitPending,
      winnerId: won ? player.id : null,
    };
    state.dice = null;

    if (won) {
      state.phase = 'GAME_OVER';
      state.winnerId = player.id;
      state.pendingBenefit = null;
    } else if (benefitPending) {
      state.phase = 'WAIT_BENEFIT';
      state.pendingBenefit = { playerId: player.id, pawnId: pawn.id, pawnIndex: pawn.index, position: pawn.position };
    } else {
      resolveTurnAfterAction(state);
    }
    state.revision += 1;
    return { ok: true, move: clone(move), event: clone(state.lastEvent), state };
  }

  function resolveBenefit(state, playerId, rng = Math.random) {
    if (!state || state.phase !== 'WAIT_BENEFIT' || !state.pendingBenefit) return { ok: false, error: 'Tidak ada benefit yang menunggu putaran roda.' };
    if (playerId !== state.pendingBenefit.playerId || playerId !== state.currentPlayerId) return { ok: false, error: 'Bukan pemain yang mendapat benefit.' };
    const player = findPlayer(state, playerId);
    const pawn = player && player.pawns.find((p) => p.id === state.pendingBenefit.pawnId);
    if (!player || !pawn) return { ok: false, error: 'Bidak benefit tidak ditemukan.' };

    const benefit = BENEFITS[Math.floor(Math.min(0.999999, Math.max(0, rng())) * BENEFITS.length)];
    if (benefit.id === 'doubleDice') {
      player.doubleDice = (player.doubleDice || 0) + 1;
    } else if (benefit.id === 'backwardDice') {
      player.backwardDice = (player.backwardDice || 0) + 1;
    } else {
      pawn.effects = normalizeEffects(pawn.effects);
      pawn.effects[benefit.id] += 1;
    }
    player.stats.benefits = (player.stats.benefits || 0) + 1;
    const pending = clone(state.pendingBenefit);
    state.pendingBenefit = null;
    state.lastEvent = {
      type: 'benefit',
      playerId: player.id,
      pawnId: pawn.id,
      pawnIndex: pawn.index,
      position: pending.position,
      benefit: clone(benefit),
      bonus: state.bonusRolls > 0,
      bonusRollsRemaining: state.bonusRolls || 0,
    };
    resolveTurnAfterAction(state);
    state.revision += 1;
    return { ok: true, benefit: clone(benefit), event: clone(state.lastEvent), state };
  }

  function scoreBotMove(move) {
    let score = move.resolvedTo * 8 + move.landing;
    if (move.isFinish) score += 10000;
    if (move.effect === 'ladder') score += 1200;
    if (move.effect === 'snake') score -= 1200;
    if (move.effect === 'snake_blocked') score += 350;
    if (move.capturedCount) score += move.capturedCount * 1000;
    if (move.benefit) score += 180;
    if (move.isExit) score += 2;
    return score;
  }

  function chooseBotMove(state, playerId = state.currentPlayerId) {
    const moves = getLegalMoves(state, playerId);
    if (!moves.length) return null;
    return moves.slice().sort((a, b) => {
      const diff = scoreBotMove(b) - scoreBotMove(a);
      if (diff !== 0) return diff;
      if (b.resolvedTo !== a.resolvedTo) return b.resolvedTo - a.resolvedTo;
      return a.pawnIndex - b.pawnIndex;
    })[0];
  }

  function simulateBotGame(options = {}, maxRolls = 10000) {
    const rng = typeof options.rng === 'function' ? options.rng : createRng(options.seed || 12345);
    const state = createGame({ ...options, rng });
    let rolls = 0;
    while (state.phase !== 'GAME_OVER' && rolls < maxRolls) {
      if (state.phase === 'WAIT_BENEFIT') {
        const resolved = resolveBenefit(state, state.currentPlayerId, rng);
        if (!resolved.ok) throw new Error(resolved.error);
        continue;
      }
      const rolled = rollDice(state, rng);
      if (!rolled.ok) throw new Error(rolled.error);
      rolls += 1;
      if (state.phase === 'WAIT_MOVE') {
        const move = chooseBotMove(state, state.currentPlayerId);
        if (!move) throw new Error('Bot tidak menemukan langkah valid.');
        const applied = applyMove(state, state.currentPlayerId, move.pawnId);
        if (!applied.ok) throw new Error(applied.error);
      }
    }
    return { state, rolls, finished: state.phase === 'GAME_OVER' };
  }

  function positionToXY(position) {
    const pos = Math.min(100, Math.max(1, Number(position)));
    const row = Math.floor((pos - 1) / 10);
    const offset = (pos - 1) % 10;
    const x = row % 2 === 0 ? offset : 9 - offset;
    return { x, y: row };
  }

  function cellNumberAt(x, yFromBottom) {
    const offset = yFromBottom % 2 === 0 ? x : 9 - x;
    return yFromBottom * 10 + offset + 1;
  }

  function playerProgress(player) {
    const finished = player.pawns.filter((p) => p.position === 100).length;
    const total = player.pawns.length;
    const sum = player.pawns.reduce((acc, p) => acc + p.position, 0);
    return { finished, total, sum, label: `${finished}/${total}` };
  }

  return {
    COLORS,
    DEFAULT_BOARD,
    BENEFITS,
    DEFAULT_BENEFIT_COUNT,
    DEFAULT_BENEFIT_SQUARES,
    clone,
    createRng,
    shuffle,
    normalizeBoard,
    validateBoard,
    resolveTile,
    emptyEffects,
    normalizeEffects,
    generateBenefitSquares,
    normalizeBenefitSquares,
    createGame,
    currentPlayer,
    findPlayer,
    getLegalMoves,
    legalMoveForPawn,
    capturePreview,
    rollDice,
    applyMove,
    resolveBenefit,
    chooseBotMove,
    scoreBotMove,
    simulateBotGame,
    positionToXY,
    cellNumberAt,
    playerProgress,
  };
});
