'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../engine');

function rngFrom(values) {
  let index = 0;
  return () => {
    const value = values[index % values.length];
    index += 1;
    return (value - 1) / 6 + 0.01;
  };
}

function makeGame(mode = 'simple', pawnCount = 2, playerCount = 2, options = {}) {
  return engine.createGame({
    mode,
    pawnCount,
    playerCount,
    shuffleOrder: false,
    benefitSquares: [],
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isBot: true })),
    ...options,
  });
}

test('board MVP valid and endpoints are not starts', () => {
  const result = engine.validateBoard(engine.DEFAULT_BOARD);
  assert.equal(result.ok, true, result.errors.join('; '));
  assert.equal(engine.resolveTile(3).position, 22);
  assert.equal(engine.resolveTile(98).position, 76);
});

test('Simple exits base with every dice value and dice 6 grants one extra roll', () => {
  for (let dice = 1; dice <= 6; dice += 1) {
    const game = makeGame('simple', 1);
    const rolled = engine.rollDice(game, rngFrom([dice]));
    assert.equal(rolled.ok, true);
    assert.equal(game.phase, 'WAIT_MOVE');
    const move = engine.getLegalMoves(game)[0];
    assert.equal(move.landing, dice);
    const applied = engine.applyMove(game, 'p1', move.pawnId);
    assert.equal(applied.ok, true);
    assert.equal(game.currentPlayerId, dice === 6 ? 'p1' : 'p2');
    assert.equal(applied.event.bonus, dice === 6);
    assert.equal(applied.event.bonusRollsEarned, dice === 6 ? 1 : 0);
  }
});

test('Challenge requires 6 to exit to square 1 and grants bonus turn', () => {
  const game = makeGame('challenge', 2);
  let rolled = engine.rollDice(game, rngFrom([5]));
  assert.equal(rolled.ok, true);
  assert.equal(game.lastEvent.type, 'no_moves');
  assert.equal(game.currentPlayerId, 'p2');

  engine.rollDice(game, rngFrom([6]));
  assert.equal(game.phase, 'WAIT_MOVE');
  const exit = engine.getLegalMoves(game).find((m) => m.isExit);
  assert.equal(exit.landing, 1);
  const applied = engine.applyMove(game, 'p2', exit.pawnId);
  assert.equal(applied.ok, true);
  assert.equal(game.currentPlayerId, 'p2');
  assert.equal(applied.event.bonus, true);
});

test('Challenge 6 can move an active pawn instead of exiting', () => {
  const game = makeGame('challenge', 2);
  game.players[0].pawns[0].position = 10;
  engine.rollDice(game, rngFrom([6]));
  const moves = engine.getLegalMoves(game);
  assert.equal(moves.some((m) => m.pawnIndex === 1 && m.landing === 16), true);
  assert.equal(moves.some((m) => m.pawnIndex === 2 && m.landing === 1), true);
});

test('capture sends opponent pawn to base and grants one extra roll', () => {
  const game = makeGame('simple', 1);
  game.players[0].pawns[0].position = 10;
  game.players[1].pawns[0].position = 13;
  engine.rollDice(game, rngFrom([3]));
  const move = engine.getLegalMoves(game)[0];
  assert.equal(move.capturedCount, 1);
  const applied = engine.applyMove(game, 'p1', move.pawnId);
  assert.equal(applied.ok, true);
  assert.equal(game.players[1].pawns[0].position, 0);
  assert.equal(game.players[0].stats.captures, 1);
  assert.equal(game.players[1].stats.captured, 1);
  assert.equal(applied.event.bonusRollsEarned, 1);
  assert.equal(game.currentPlayerId, 'p1');
});

test('shield benefit prevents capture return to base and is consumed', () => {
  const game = makeGame('simple', 1);
  game.players[0].pawns[0].position = 10;
  game.players[1].pawns[0].position = 13;
  game.players[1].pawns[0].effects.shield = 1;
  engine.rollDice(game, rngFrom([3]));
  const move = engine.getLegalMoves(game)[0];
  assert.equal(move.capturedCount, 0);
  assert.equal(move.shieldedCount, 1);
  const applied = engine.applyMove(game, 'p1', move.pawnId);
  assert.equal(applied.ok, true);
  assert.equal(game.players[1].pawns[0].position, 13);
  assert.equal(game.players[1].pawns[0].effects.shield, 0);
  assert.equal(applied.event.bonusRollsEarned, 0);
  assert.equal(game.currentPlayerId, 'p2');
});

test('benefit squares are fixed at 16, 33, 68, and 80', () => {
  assert.equal(engine.DEFAULT_BENEFIT_COUNT, 4);
  assert.deepEqual(engine.DEFAULT_BENEFIT_SQUARES, [16, 33, 68, 80]);
  const defaultGame = engine.createGame({ mode: 'simple', playerCount: 2, pawnCount: 1, shuffleOrder: false, rng: engine.createRng(7) });
  assert.deepEqual(defaultGame.benefitSquares, [16, 33, 68, 80]);
  const generated = engine.generateBenefitSquares(engine.DEFAULT_BOARD, engine.createRng(42), 8);
  assert.equal(generated.length, 8);
  assert.equal(new Set(generated).size, 8);
  const forbidden = new Set([1, 100, 3, 8, 20, 39, 56, 71, 98, 87, 64, 47, 31, 22, 30, 41, 60, 79, 92, 76, 53, 36, 26, 14]);
  assert.equal(generated.some((square) => forbidden.has(square)), false);
  assert.deepEqual(engine.normalizeBenefitSquares([10, 3, 22, 10, 100, 99], engine.DEFAULT_BOARD), [10, 99]);
});

test('landing on benefit square waits for wheel spin and applies the spun benefit', () => {
  const game = makeGame('simple', 1, 2, { benefitSquares: [10] });
  game.players[0].pawns[0].position = 7;
  engine.rollDice(game, rngFrom([3]));
  const move = engine.getLegalMoves(game)[0];
  assert.equal(move.benefit, true);
  const applied = engine.applyMove(game, 'p1', move.pawnId);
  assert.equal(applied.ok, true);
  assert.equal(game.phase, 'WAIT_BENEFIT');
  assert.equal(game.pendingBenefit.position, 10);
  const resolved = engine.resolveBenefit(game, 'p1', () => 0);
  assert.equal(resolved.ok, true);
  assert.equal(resolved.benefit.id, 'shield');
  assert.equal(game.players[0].pawns[0].effects.shield, 1);
  assert.equal(game.phase, 'WAIT_ROLL');
  assert.equal(game.currentPlayerId, 'p2');
});

test('double dice benefit multiplies the next roll once', () => {
  const game = makeGame('simple', 1, 2, { benefitSquares: [10] });
  game.players[0].pawns[0].position = 7;
  engine.rollDice(game, rngFrom([3]));
  engine.applyMove(game, 'p1', engine.getLegalMoves(game)[0].pawnId);
  assert.equal(game.phase, 'WAIT_BENEFIT');
  const resolved = engine.resolveBenefit(game, 'p1', () => 0.7);
  assert.equal(resolved.benefit.id, 'doubleDice');
  assert.equal(game.players[0].doubleDice, 1);
  assert.equal(game.currentPlayerId, 'p2');

  engine.rollDice(game, rngFrom([1]));
  engine.applyMove(game, 'p2', engine.getLegalMoves(game)[0].pawnId);
  assert.equal(game.currentPlayerId, 'p1');
  const rolled = engine.rollDice(game, rngFrom([4]));
  assert.equal(rolled.event.rawDice, 4);
  assert.equal(rolled.event.dice, 8);
  assert.equal(rolled.event.diceMultiplier, 2);
  assert.equal(game.players[0].doubleDice, 0);
  assert.equal(engine.getLegalMoves(game)[0].landing, 18);

  const challengeGame = makeGame('challenge', 1);
  challengeGame.players[0].doubleDice = 1;
  engine.rollDice(challengeGame, rngFrom([3]));
  assert.equal(challengeGame.lastEvent.type, 'no_moves');
  assert.equal(challengeGame.lastEvent.dice, 6);
  assert.equal(challengeGame.lastEvent.rawDice, 3);
  assert.equal(challengeGame.currentPlayerId, 'p2');
});

test('backward benefit makes the next roll move backward once', () => {
  const game = makeGame('simple', 1, 2, { benefitSquares: [10] });
  game.players[0].pawns[0].position = 7;
  engine.rollDice(game, rngFrom([3]));
  engine.applyMove(game, 'p1', engine.getLegalMoves(game)[0].pawnId);
  const resolved = engine.resolveBenefit(game, 'p1', () => 0.99);
  assert.equal(resolved.benefit.id, 'backwardDice');
  assert.equal(game.players[0].backwardDice, 1);

  engine.rollDice(game, rngFrom([1]));
  engine.applyMove(game, 'p2', engine.getLegalMoves(game)[0].pawnId);
  const rolled = engine.rollDice(game, rngFrom([3]));
  assert.equal(rolled.event.diceDirection, -1);
  assert.equal(game.players[0].backwardDice, 0);
  const move = engine.getLegalMoves(game)[0];
  assert.equal(move.direction, -1);
  assert.equal(move.landing, 7);
  assert.deepEqual(move.path, [9, 8, 7]);
  engine.applyMove(game, 'p1', move.pawnId);
  assert.equal(game.players[0].pawns[0].position, 7);

  const clampGame = makeGame('simple', 1);
  clampGame.players[0].pawns[0].position = 5;
  clampGame.players[0].backwardDice = 1;
  engine.rollDice(clampGame, rngFrom([6]));
  assert.equal(engine.getLegalMoves(clampGame)[0].landing, 0);
});

test('ladder lock and snake shield benefits block one ladder climb or snake drop', () => {
  const ladderGame = makeGame('simple', 1);
  ladderGame.players[0].pawns[0].position = 17;
  ladderGame.players[0].pawns[0].effects.ladderLock = 1;
  engine.rollDice(ladderGame, rngFrom([3]));
  let move = engine.getLegalMoves(ladderGame)[0];
  assert.equal(move.effect, 'ladder_blocked');
  assert.equal(move.resolvedTo, 20);
  engine.applyMove(ladderGame, 'p1', move.pawnId);
  assert.equal(ladderGame.players[0].pawns[0].position, 20);
  assert.equal(ladderGame.players[0].pawns[0].effects.ladderLock, 0);
  assert.equal(ladderGame.players[0].stats.ladders, 0);

  const snakeGame = makeGame('simple', 1);
  snakeGame.players[0].pawns[0].position = 95;
  snakeGame.players[0].pawns[0].effects.snakeShield = 1;
  engine.rollDice(snakeGame, rngFrom([3]));
  move = engine.getLegalMoves(snakeGame)[0];
  assert.equal(move.effect, 'snake_blocked');
  assert.equal(move.resolvedTo, 98);
  engine.applyMove(snakeGame, 'p1', move.pawnId);
  assert.equal(snakeGame.players[0].pawns[0].position, 98);
  assert.equal(snakeGame.players[0].pawns[0].effects.snakeShield, 0);
  assert.equal(snakeGame.players[0].stats.snakes, 0);
});

test('exact finish only: overshoot is invalid and no-move turn is processed', () => {
  const game = makeGame('simple', 1);
  game.players[0].pawns[0].position = 98;
  engine.rollDice(game, rngFrom([3]));
  assert.equal(game.lastEvent.type, 'no_moves');
  assert.equal(game.currentPlayerId, 'p2');
  assert.equal(game.players[0].pawns[0].position, 98);

  const finishGame = makeGame('simple', 1);
  finishGame.players[0].pawns[0].position = 98;
  engine.rollDice(finishGame, rngFrom([2]));
  const move = engine.getLegalMoves(finishGame)[0];
  assert.equal(move.isFinish, true);
  engine.applyMove(finishGame, 'p1', move.pawnId);
  assert.equal(finishGame.phase, 'GAME_OVER');
});

test('snakes and ladders trigger only on exact landing, not passing', () => {
  const game = makeGame('simple', 1);
  game.players[0].pawns[0].position = 1;
  engine.rollDice(game, rngFrom([4])); // passes 3, lands 5
  let move = engine.getLegalMoves(game)[0];
  assert.equal(move.landing, 5);
  assert.equal(move.effect, null);

  const ladderGame = makeGame('simple', 1);
  engine.rollDice(ladderGame, rngFrom([3])); // base -> 3 -> ladder 22
  move = engine.getLegalMoves(ladderGame)[0];
  assert.equal(move.effect, 'ladder');
  assert.equal(move.resolvedTo, 22);
});

test('win requires all pawns finished', () => {
  const game = makeGame('simple', 2);
  game.players[0].pawns[0].position = 100;
  game.players[0].pawns[1].position = 99;
  engine.rollDice(game, rngFrom([1]));
  const move = engine.getLegalMoves(game)[0];
  engine.applyMove(game, 'p1', move.pawnId);
  assert.equal(game.phase, 'GAME_OVER');
  assert.equal(game.winnerId, 'p1');
});

test('bot prefers finish, ladder, capture, and avoids snake when possible', () => {
  const finishGame = makeGame('simple', 2);
  finishGame.players[0].pawns[0].position = 99;
  finishGame.players[0].pawns[1].position = 10;
  engine.rollDice(finishGame, rngFrom([1]));
  assert.equal(engine.chooseBotMove(finishGame).pawnIndex, 1);

  const ladderGame = makeGame('simple', 2);
  ladderGame.players[0].pawns[0].position = 17; // +3 -> 20 -> ladder 41
  ladderGame.players[0].pawns[1].position = 50; // +3 -> 53
  engine.rollDice(ladderGame, rngFrom([3]));
  assert.equal(engine.chooseBotMove(ladderGame).pawnIndex, 1);

  const snakeGame = makeGame('challenge', 2);
  snakeGame.players[0].pawns[0].position = 92; // +6 -> 98 -> snake 76
  snakeGame.players[0].pawns[1].position = 0; // exit to 1
  engine.rollDice(snakeGame, rngFrom([6]));
  assert.equal(engine.chooseBotMove(snakeGame).pawnIndex, 2);

  const captureGame = makeGame('simple', 2);
  captureGame.players[0].pawns[0].position = 10; // +3 -> 13 captures p2
  captureGame.players[0].pawns[1].position = 50; // +3 -> 53
  captureGame.players[1].pawns[0].position = 13;
  engine.rollDice(captureGame, rngFrom([3]));
  assert.equal(engine.chooseBotMove(captureGame).pawnIndex, 1);
});

test('all player/pawn/mode combinations can be created and simulated by bots', () => {
  for (const mode of ['simple', 'challenge']) {
    for (let playerCount = 2; playerCount <= 4; playerCount += 1) {
      for (let pawnCount = 1; pawnCount <= 4; pawnCount += 1) {
        const result = engine.simulateBotGame({
          mode,
          playerCount,
          pawnCount,
          seed: 1000 + playerCount * 100 + pawnCount * 10 + (mode === 'challenge' ? 1 : 0),
          players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isBot: true })),
        }, 20000);
        assert.equal(result.finished, true, `${mode} ${playerCount} players ${pawnCount} pawns should finish`);
        const winner = result.state.players.find((p) => p.id === result.state.winnerId);
        assert.equal(winner.pawns.every((p) => p.position === 100), true);
      }
    }
  }
});

test('board coordinates use zigzag rows', () => {
  assert.deepEqual(engine.positionToXY(1), { x: 0, y: 0 });
  assert.deepEqual(engine.positionToXY(10), { x: 9, y: 0 });
  assert.deepEqual(engine.positionToXY(11), { x: 9, y: 1 });
  assert.deepEqual(engine.positionToXY(20), { x: 0, y: 1 });
  assert.deepEqual(engine.positionToXY(100), { x: 0, y: 9 });
  assert.equal(engine.cellNumberAt(0, 9), 100);
  assert.equal(engine.cellNumberAt(9, 9), 91);
});
