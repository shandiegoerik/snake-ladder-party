'use strict';

const E = window.SnakeLadderEngine;
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));
const SVG_NS = 'http://www.w3.org/2000/svg';

const settings = loadSettings();
const setup = {
  playType: 'local',
  mode: 'simple',
  playerCount: 4,
  pawnCount: 2,
  names: ['Pemain 1', 'Pemain 2', 'Pemain 3', 'Pemain 4'],
  hostName: 'Host',
  humanName: 'Kamu',
};

let localGame = null;
let localConfig = null;
let localTurnToken = 0;
let busy = false;
let overridePositions = new Map();
let pawnNodes = new Map();
let toastTimer = null;
let audioContext = null;
let musicTimer = null;
let musicStep = 0;
let benefitSpinning = false;
let benefitWheelRotation = 0;

const online = {
  socket: null,
  available: false,
  room: null,
  game: null,
  legalMoves: [],
  meId: null,
  code: null,
  sessionToken: null,
  bound: false,
  lastRevision: null,
};

function loadSettings() {
  const fallback = { music: false, sfx: true, vibration: true, reducedMotion: false, animationSpeed: 1 };
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem('snake-ladder-settings') || '{}') };
  } catch (_) {
    return fallback;
  }
}

function saveSettings() {
  localStorage.setItem('snake-ladder-settings', JSON.stringify(settings));
  document.body.classList.toggle('reduced-motion', Boolean(settings.reducedMotion));
  if (settings.music) startMusic(); else stopMusic();
}

function delay(ms) {
  const factor = settings.reducedMotion ? 0.05 : Number(settings.animationSpeed || 1);
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms * factor)));
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
}

function vibrate(pattern) {
  if (settings.vibration && navigator.vibrate) navigator.vibrate(pattern);
}

function ensureAudio() {
  if (!settings.sfx && !settings.music) return null;
  if (!audioContext) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    audioContext = new AudioCtor();
  }
  if (audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}

function beep(frequency, duration = 0.09, type = 'sine', gainValue = 0.05, when = 0) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = ctx.currentTime + when;
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
}

function playSfx(name) {
  if (!settings.sfx) return;
  if (name === 'roll') { beep(180, 0.05, 'square', 0.025); beep(240, 0.05, 'square', 0.02, 0.06); }
  if (name === 'step') beep(520, 0.045, 'sine', 0.025);
  if (name === 'ladder') [523, 659, 784].forEach((f, i) => beep(f, 0.09, 'triangle', 0.045, i * 0.07));
  if (name === 'snake') [392, 330, 262].forEach((f, i) => beep(f, 0.1, 'sawtooth', 0.025, i * 0.08));
  if (name === 'finish') [659, 784, 988].forEach((f, i) => beep(f, 0.1, 'triangle', 0.045, i * 0.07));
  if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.14, 'triangle', 0.05, i * 0.1));
  if (name === 'bonus') beep(880, 0.09, 'triangle', 0.04);
  if (name === 'capture') [220, 330, 440].forEach((f, i) => beep(f, 0.08, 'square', 0.03, i * 0.06));
  if (name === 'benefit') [784, 988, 1175].forEach((f, i) => beep(f, 0.09, 'triangle', 0.04, i * 0.07));
  if (name === 'ladder_blocked' || name === 'snake_blocked') beep(330, 0.12, 'triangle', 0.04);
}

function startMusic() {
  if (!settings.music || musicTimer) return;
  const notes = [262, 330, 392, 330, 294, 370, 440, 370];
  musicTimer = setInterval(() => {
    if (!settings.music) return;
    beep(notes[musicStep % notes.length], 0.22, 'sine', 0.012);
    musicStep += 1;
  }, 520);
}

function stopMusic() {
  if (musicTimer) clearInterval(musicTimer);
  musicTimer = null;
}

function syncViewportVars() {
  const vv = window.visualViewport;
  const width = vv ? vv.width : window.innerWidth;
  const height = vv ? vv.height : window.innerHeight;
  document.documentElement.style.setProperty('--vvw', `${width}px`);
  document.documentElement.style.setProperty('--vvh', `${height}px`);
}

function syncForceLandscape() {
  syncViewportVars();
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const portrait = window.matchMedia('(orientation: portrait)').matches;
  const active = document.body.classList.contains('game-active');
  document.body.classList.toggle('force-landscape', active && coarse && portrait);
}

async function enterLandscapeMode() {
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  syncForceLandscape();
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
  } catch (_) {}
  try {
    if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape');
  } catch (_) {}
  setTimeout(syncForceLandscape, 350);
}

function exitLandscapeMode() {
  document.body.classList.remove('force-landscape');
  try {
    if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
  } catch (_) {}
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

function showView(id) {
  $$('.view').forEach((view) => view.classList.toggle('is-active', view.id === id));
  document.body.classList.toggle('game-active', id === 'view-game');
  if (id === 'view-game') enterLandscapeMode();
  else exitLandscapeMode();
  window.scrollTo({ top: 0, behavior: settings.reducedMotion ? 'auto' : 'smooth' });
}

function openModal(id) { $(`#${id}`).hidden = false; }
function closeModal(id) { $(`#${id}`).hidden = true; }

function svgEl(name, attrs = {}) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function cellCenter(position) {
  const xy = E.positionToXY(position);
  return { x: xy.x * 100 + 50, y: (9 - xy.y) * 100 + 50 };
}

function offsetsFor(count, index) {
  const patterns = {
    1: [[0, 0]],
    2: [[-26, 0], [26, 0]],
    3: [[0, -24], [-24, 18], [24, 18]],
    4: [[-24, -24], [24, -24], [-24, 24], [24, 24]],
  };
  if (patterns[count]) return patterns[count][index];
  const cols = Math.ceil(Math.sqrt(count));
  const row = Math.floor(index / cols);
  const col = index % cols;
  return [(col - (cols - 1) / 2) * 24, (row - (cols - 1) / 2) * 24];
}

function buildBoard() {
  const svg = $('#boardSvg');
  svg.innerHTML = '';

  const cells = svgEl('g', { id: 'cellLayer' });
  const numbers = svgEl('g', { id: 'numberLayer' });
  for (let displayRow = 0; displayRow < 10; displayRow += 1) {
    const yFromBottom = 9 - displayRow;
    for (let x = 0; x < 10; x += 1) {
      const number = E.cellNumberAt(x, yFromBottom);
      let fill = (x + yFromBottom) % 2 === 0 ? '#F6EFCE' : '#EADFAE';
      if (number === 1) fill = '#BFE3CF';
      if (number === 100) fill = '#F0CD7E';
      cells.appendChild(svgEl('rect', {
        x: x * 100,
        y: displayRow * 100,
        width: 100,
        height: 100,
        rx: 10,
        fill,
        class: 'board-cell',
      }));
      numbers.appendChild(svgEl('rect', { x: x * 100 + 6, y: displayRow * 100 + 6, width: 36, height: 27, rx: 7, class: 'board-cell-number-bg' }));
      const text = svgEl('text', { x: x * 100 + 12, y: displayRow * 100 + 26, class: 'board-cell-number', 'font-size': 20 });
      text.textContent = number;
      numbers.appendChild(text);
    }
  }
  svg.appendChild(cells);

  const ladderLayer = svgEl('g', { id: 'ladderLayer' });
  for (const [fromText, to] of Object.entries(E.DEFAULT_BOARD.ladders)) {
    const from = Number(fromText);
    const a = cellCenter(from);
    const b = cellCenter(to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy) || 1;
    const px = (-dy / length) * 17;
    const py = (dx / length) * 17;
    ladderLayer.appendChild(svgEl('line', { x1: a.x + px, y1: a.y + py, x2: b.x + px, y2: b.y + py, stroke: '#8A5A2B', 'stroke-width': 9, 'stroke-linecap': 'round' }));
    ladderLayer.appendChild(svgEl('line', { x1: a.x - px, y1: a.y - py, x2: b.x - px, y2: b.y - py, stroke: '#8A5A2B', 'stroke-width': 9, 'stroke-linecap': 'round' }));
    for (let t = 0.14; t < 0.9; t += 0.13) {
      const x = a.x + dx * t;
      const y = a.y + dy * t;
      ladderLayer.appendChild(svgEl('line', { x1: x + px, y1: y + py, x2: x - px, y2: y - py, stroke: '#C89B62', 'stroke-width': 7, 'stroke-linecap': 'round' }));
    }
  }
  svg.appendChild(ladderLayer);

  const snakeLayer = svgEl('g', { id: 'snakeLayer' });
  const snakeColors = ['#39A66B', '#E65355', '#7C5CBF', '#327E69', '#D97706'];
  Object.entries(E.DEFAULT_BOARD.snakes).forEach(([fromText, to], index) => {
    const from = Number(fromText);
    const head = cellCenter(from);
    const tail = cellCenter(to);
    const dx = tail.x - head.x;
    const dy = tail.y - head.y;
    const length = Math.hypot(dx, dy) || 1;
    const px = (-dy / length) * 78;
    const py = (dx / length) * 78;
    const c1 = { x: head.x + dx * 0.34 + px, y: head.y + dy * 0.34 + py };
    const c2 = { x: head.x + dx * 0.68 - px, y: head.y + dy * 0.68 - py };
    const color = snakeColors[index % snakeColors.length];
    snakeLayer.appendChild(svgEl('path', {
      d: `M ${head.x} ${head.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${tail.x} ${tail.y}`,
      fill: 'none',
      stroke: color,
      'stroke-width': 21,
      'stroke-linecap': 'round',
      opacity: 0.92,
    }));
    snakeLayer.appendChild(svgEl('path', {
      d: `M ${head.x} ${head.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${tail.x} ${tail.y}`,
      fill: 'none',
      stroke: 'rgba(255,255,255,0.35)',
      'stroke-width': 6,
      'stroke-linecap': 'round',
      'stroke-dasharray': '2 22',
    }));
    snakeLayer.appendChild(svgEl('circle', { cx: tail.x, cy: tail.y, r: 10, fill: color }));
    snakeLayer.appendChild(svgEl('circle', { cx: head.x, cy: head.y, r: 25, fill: color, stroke: 'rgba(255,255,255,0.75)', 'stroke-width': 4 }));
    snakeLayer.appendChild(svgEl('circle', { cx: head.x - 8, cy: head.y - 6, r: 5, fill: 'white' }));
    snakeLayer.appendChild(svgEl('circle', { cx: head.x + 8, cy: head.y - 6, r: 5, fill: 'white' }));
    snakeLayer.appendChild(svgEl('circle', { cx: head.x - 8, cy: head.y - 6, r: 2.4, fill: '#132E36' }));
    snakeLayer.appendChild(svgEl('circle', { cx: head.x + 8, cy: head.y - 6, r: 2.4, fill: '#132E36' }));
    snakeLayer.appendChild(svgEl('path', { d: `M ${head.x} ${head.y + 16} l 0 14 M ${head.x} ${head.y + 30} l -7 8 M ${head.x} ${head.y + 30} l 7 8`, stroke: '#E65355', 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round' }));
  });
  svg.appendChild(snakeLayer);
  svg.appendChild(numbers);
  svg.appendChild(svgEl('g', { id: 'benefitLayer' }));
  svg.appendChild(svgEl('g', { id: 'destinationLayer' }));
  svg.appendChild(svgEl('g', { id: 'pawnLayer' }));
}

function renderBenefitSquares(game) {
  const layer = $('#benefitLayer');
  if (!layer || !game) return;
  layer.innerHTML = '';
  for (const square of game.benefitSquares || []) {
    const center = cellCenter(square);
    const group = svgEl('g', { 'aria-label': `Kotak benefit ${square}` });
    group.appendChild(svgEl('circle', { class: 'benefit-square', cx: center.x, cy: center.y, r: 39 }));
    const star = svgEl('text', { class: 'benefit-star', x: center.x, y: center.y - 4, 'font-size': 50 });
    star.textContent = '★';
    group.appendChild(star);
    const label = svgEl('text', { class: 'benefit-label', x: center.x, y: center.y + 29, 'font-size': 13 });
    label.textContent = 'BENEFIT';
    group.appendChild(label);
    layer.appendChild(group);
  }
}

function ensurePawnNodes(game) {
  const layer = $('#pawnLayer');
  if (!layer || !game) return;
  const seen = new Set();
  for (const player of game.players) {
    for (const pawn of player.pawns) {
      seen.add(pawn.id);
      if (!pawnNodes.has(pawn.id)) {
        const group = svgEl('g', { class: 'pawn', 'data-pawn-id': pawn.id, 'data-player-id': player.id, tabindex: 0, role: 'button', 'aria-label': `${player.name} bidak ${pawn.index}` });
        const ring = svgEl('circle', { class: 'pawn-ring', r: 34, cx: 0, cy: 0 });
        ring.style.display = 'none';
        const circle = svgEl('circle', { class: 'pawn-circle', r: 25, cx: 0, cy: 0, fill: player.color });
        const label = svgEl('text', { class: 'pawn-label', x: 0, y: 1, 'font-size': 22 });
        label.textContent = pawn.index;
        group.append(ring, circle, label);
        group.addEventListener('click', () => choosePawn(pawn.id));
        group.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choosePawn(pawn.id); }
        });
        layer.appendChild(group);
        pawnNodes.set(pawn.id, group);
      }
    }
  }
  for (const [pawnId, node] of pawnNodes.entries()) {
    if (!seen.has(pawnId)) { node.remove(); pawnNodes.delete(pawnId); }
  }
}

function renderPawns(game, legalMoves = []) {
  ensurePawnNodes(game);
  const legalIds = new Set(legalMoves.map((m) => m.pawnId));
  const byPosition = new Map();
  const positions = new Map();
  for (const player of game.players) {
    for (const pawn of player.pawns) {
      const position = overridePositions.has(pawn.id) ? overridePositions.get(pawn.id) : pawn.position;
      positions.set(pawn.id, position);
      if (position > 0) {
        if (!byPosition.has(position)) byPosition.set(position, []);
        byPosition.get(position).push(pawn.id);
      }
    }
  }
  for (const player of game.players) {
    for (const pawn of player.pawns) {
      const node = pawnNodes.get(pawn.id);
      if (!node) continue;
      const position = positions.get(pawn.id);
      if (!position) {
        node.style.display = 'none';
        continue;
      }
      const group = byPosition.get(position) || [pawn.id];
      const [ox, oy] = offsetsFor(group.length, group.indexOf(pawn.id));
      const center = cellCenter(position);
      node.style.display = '';
      node.style.transform = `translate(${center.x + ox}px, ${center.y + oy}px)`;
      const ring = node.querySelector('.pawn-ring');
      if (ring) ring.style.display = legalIds.has(pawn.id) && canCurrentHumanMove() ? '' : 'none';
    }
  }
}

function renderDestinations(legalMoves = []) {
  const layer = $('#destinationLayer');
  if (!layer) return;
  layer.innerHTML = '';
  if (!canCurrentHumanMove()) return;
  const grouped = new Map();
  for (const move of legalMoves) {
    if (!grouped.has(move.resolvedTo)) grouped.set(move.resolvedTo, []);
    grouped.get(move.resolvedTo).push(move);
  }
  for (const [position, moves] of grouped.entries()) {
    moves.forEach((move, index) => {
      const center = cellCenter(position);
      const [ox, oy] = offsetsFor(moves.length, index);
      const group = svgEl('g', { tabindex: 0, role: 'button', 'aria-label': `Pilih bidak ${move.pawnIndex} ke ${position}` });
      group.style.cursor = 'pointer';
      group.appendChild(svgEl('circle', { class: 'destination-marker', cx: center.x + ox, cy: center.y + oy, r: moves.length > 1 ? 21 : 31 }));
      const label = svgEl('text', { class: 'destination-label', x: center.x + ox, y: center.y + oy + 1, 'font-size': 22 });
      label.textContent = move.pawnIndex;
      group.appendChild(label);
      group.addEventListener('click', () => choosePawn(move.pawnId));
      layer.appendChild(group);
    });
  }
}

function renderDice(face, multiplier = 1, direction = 1) {
  const box = $('#diceBox');
  box.innerHTML = '';
  const positions = {
    1: [[50, 50]],
    2: [[28, 28], [72, 72]],
    3: [[26, 26], [50, 50], [74, 74]],
    4: [[28, 28], [72, 28], [28, 72], [72, 72]],
    5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
    6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
  };
  for (const [x, y] of positions[face] || positions[1]) {
    const pip = document.createElement('span');
    pip.className = 'pip';
    pip.style.left = `${x}%`;
    pip.style.top = `${y}%`;
    box.appendChild(pip);
  }
  if (multiplier === 2 || direction === -1) {
    const badge = document.createElement('span');
    badge.className = 'dice-multiplier';
    badge.textContent = `${multiplier === 2 ? '×2' : ''}${direction === -1 ? ' ↩' : ''}`.trim();
    box.appendChild(badge);
  }
  box.setAttribute('aria-label', `Dadu menunjukkan ${face}${multiplier === 2 ? ` dikali 2 menjadi ${face * 2}` : ''}${direction === -1 ? ', bergerak mundur' : ''}`);
}

async function animateDice(finalFace) {
  const box = $('#diceBox');
  playSfx('roll');
  if (settings.reducedMotion) { renderDice(finalFace); return; }
  box.classList.add('is-rolling');
  const started = Date.now();
  while (Date.now() - started < 520) {
    renderDice(1 + Math.floor(Math.random() * 6));
    await delay(70);
  }
  box.classList.remove('is-rolling');
  renderDice(finalFace);
}

function activeGame() {
  return online.game || localGame;
}

function activeLegalMoves(game) {
  if (!game) return [];
  if (online.game) return online.legalMoves && online.legalMoves.length ? online.legalMoves : E.getLegalMoves(game, game.currentPlayerId, game.dice);
  return E.getLegalMoves(game, game.currentPlayerId, game.dice);
}

function isOnlineGame() { return Boolean(online.game && online.room); }

function canCurrentHumanMove() {
  const game = activeGame();
  if (!game || busy || game.phase !== 'WAIT_MOVE') return false;
  if (isOnlineGame()) return game.currentPlayerId === online.meId;
  const player = E.currentPlayer(game);
  return Boolean(player && !player.isBot);
}

function canCurrentHumanRoll() {
  const game = activeGame();
  if (!game || busy || game.phase !== 'WAIT_ROLL') return false;
  if (isOnlineGame()) return game.currentPlayerId === online.meId;
  const player = E.currentPlayer(game);
  return Boolean(player && !player.isBot);
}

function benefitMeta(id) {
  return (E.BENEFITS || []).find((benefit) => benefit.id === id) || { id, label: id, icon: '★', description: '' };
}

function effectText(pawn) {
  const effects = E.normalizeEffects ? E.normalizeEffects(pawn.effects) : (pawn.effects || {});
  const parts = [];
  for (const benefit of E.BENEFITS || []) {
    if (effects[benefit.id]) parts.push(`${benefit.icon}${effects[benefit.id] > 1 ? `×${effects[benefit.id]}` : ''}`);
  }
  return parts.length ? ` ${parts.join(' ')}` : '';
}

function canSpinBenefit() {
  const game = activeGame();
  if (!game || game.phase !== 'WAIT_BENEFIT' || benefitSpinning) return false;
  if (isOnlineGame()) return game.currentPlayerId === online.meId;
  const player = E.currentPlayer(game);
  return Boolean(player && !player.isBot);
}

function showBenefitModal() {
  const game = activeGame();
  if (!game || game.phase !== 'WAIT_BENEFIT' || !game.pendingBenefit) return;
  const player = game.players.find((p) => p.id === game.pendingBenefit.playerId);
  $('#benefitCopy').textContent = `${player ? player.name : 'Pemain'} mendarat di kotak benefit ${game.pendingBenefit.position} dengan Bidak ${game.pendingBenefit.pawnIndex}. Putar roda untuk menentukan benefit bidak ini.`;
  if (!benefitSpinning) $('#benefitResult').textContent = 'Siap memutar…';
  const button = $('#spinBenefitButton');
  if (isOnlineGame() && game.currentPlayerId !== online.meId) {
    button.disabled = true;
    button.textContent = 'MENUNGGU PEMAIN';
  } else if (!isOnlineGame() && player && player.isBot) {
    button.disabled = true;
    button.textContent = 'Bot memutar…';
  } else {
    button.disabled = benefitSpinning;
    button.textContent = 'PUTAR RODA';
  }
  openModal('benefitModal');
}

function syncBenefitModal() {
  if (benefitSpinning) return;
  const game = activeGame();
  if (game && game.phase === 'WAIT_BENEFIT') showBenefitModal();
  else closeModal('benefitModal');
}

async function animateBenefitResult(benefit) {
  const meta = benefitMeta(benefit && benefit.id);
  benefitSpinning = true;
  openModal('benefitModal');
  $('#benefitResult').textContent = 'Roda berputar…';
  $('#spinBenefitButton').disabled = true;
  const centers = { shield: 0, ladderLock: 72, snakeShield: 144, doubleDice: 216, backwardDice: 288 };
  const center = centers[meta.id] || 0;
  const current = ((benefitWheelRotation % 360) + 360) % 360;
  const adjustment = ((360 - center - current) % 360 + 360) % 360;
  benefitWheelRotation += 1080 + adjustment;
  const wheel = $('#benefitWheel');
  wheel.style.transform = `rotate(${benefitWheelRotation}deg)`;
  playSfx('benefit');
  await delay(1700);
  $('#benefitResult').textContent = `${meta.icon} ${meta.label}: ${meta.description}`;
  await delay(950);
  benefitSpinning = false;
  closeModal('benefitModal');
}

async function spinLocalBenefit(token = localTurnToken) {
  if (!localGame || localGame.phase !== 'WAIT_BENEFIT' || benefitSpinning) return;
  const player = E.currentPlayer(localGame);
  if (!player) return;
  const result = E.resolveBenefit(localGame, player.id);
  if (!result.ok) { showToast(result.error); renderGame(); return; }
  await animateBenefitResult(result.benefit);
  if (token !== localTurnToken) return;
  renderGame();
  if (!finishIfNeeded()) scheduleBot(token);
}

async function handleBenefitFlow(token = localTurnToken) {
  if (!localGame || localGame.phase !== 'WAIT_BENEFIT') return;
  showBenefitModal();
  const player = E.currentPlayer(localGame);
  if (player && player.isBot) {
    await delay(650);
    if (token === localTurnToken) await spinLocalBenefit(token);
  }
}

function movePreview(move) {
  const from = move.from === 0 ? 'Base' : move.from;
  const parts = [];
  if (move.isFinish) parts.push('Finish!');
  else if (move.effect === 'ladder') parts.push(`Tangga ke ${move.resolvedTo}`);
  else if (move.effect === 'snake') parts.push(`Ular ke ${move.resolvedTo}`);
  else if (move.effect === 'ladder_blocked') parts.push('Kunci Tangga: tidak naik');
  else if (move.effect === 'snake_blocked') parts.push('Anti-Ular: tidak turun');
  if (move.direction === -1) parts.push('Mundur');
  if (move.capturedCount) parts.push(`Tabrak ${move.capturedCount} bidak`);
  if (move.shieldedCount) parts.push('Perisai lawan');
  if (move.benefit) parts.push('Kotak benefit ★');
  return `${from} → ${move.landing}${parts.length ? ` · ${parts.join(' · ')}` : ''}`;
}

function gameMessage(game, legalMoves) {
  if (!game) return 'Siap bermain.';
  const current = E.currentPlayer(game);
  const event = game.lastEvent || {};
  if (game.phase === 'GAME_OVER') {
    const winner = game.players.find((p) => p.id === game.winnerId);
    return `${winner ? winner.name : 'Pemenang'} menang. Semua bidaknya finish!`;
  }
  if (event.type === 'no_moves') {
    return `${event.message || 'Tidak ada langkah valid.'}${event.bonus ? ' Kocokan tambahan!' : ''}`;
  }
  if (game.phase === 'WAIT_BENEFIT') {
    if (isOnlineGame() && game.currentPlayerId !== online.meId) return `Menunggu ${current.name} memutar roda benefit.`;
    if (current && current.isBot) return `${current.name} mendarat di kotak benefit dan akan memutar roda.`;
    return 'Mendarat di kotak benefit! Putar roda untuk mendapat benefit.';
  }
  if (event.type === 'benefit' && event.benefit) {
    const meta = benefitMeta(event.benefit.id);
    if (event.benefit.id === 'doubleDice') return `${meta.icon} ${meta.label} aktif untuk kocokan berikutnya.${event.bonus ? ' Kocokan tambahan!' : ''}`;
    if (event.benefit.id === 'backwardDice') return `${meta.icon} ${meta.label} aktif: kocokan berikutnya bergerak mundur.${event.bonus ? ' Kocokan tambahan!' : ''}`;
    return `${meta.icon} ${meta.label} aktif untuk Bidak ${event.pawnIndex}.${event.bonus ? ' Kocokan tambahan!' : ''}`;
  }
  if (game.phase === 'WAIT_MOVE') {
    if (isOnlineGame() && game.currentPlayerId !== online.meId) return `Menunggu ${current.name} memilih bidak.`;
    if (current && current.isBot) return `${current.name} sedang memilih bidak terbaik.`;
    return legalMoves.length === 1 ? 'Satu bidak valid. Ketuk bidak atau tujuannya.' : 'Pilih bidak yang ditandai.';
  }
  if (event.type === 'move' || event.type === 'win' || event.type === 'benefit_pending') {
    const move = event.move;
    if (move && move.isFinish) return 'Finish! Satu bidak mencapai kotak 100.';
    if (event.capturedCount) return `Menabrak lawan! ${event.capturedCount} bidak lawan kembali ke base. Kocokan tambahan!`;
    if (event.shieldedCount) return 'Perisai Anti-Tabrak aktif! Bidak lawan tidak kembali ke base.';
    if (move && move.direction === -1) return `Mundur ${event.dice} langkah ke ${move.resolvedTo === 0 ? 'base' : move.resolvedTo}.`;
    if (move && move.effect === 'ladder') return `Naik tangga ${move.effectFrom} → ${move.effectTo}.`;
    if (move && move.effect === 'snake') return `Turun ular ${move.effectFrom} → ${move.effectTo}.`;
    if (move && move.effect === 'ladder_blocked') return 'Kunci Tangga aktif. Bidak tidak bisa naik.';
    if (move && move.effect === 'snake_blocked') return 'Anti-Ular aktif. Bidak tidak bisa turun.';
    if (event.bonus) return event.rawDice === 6 ? 'Angka 6. Kocokan tambahan!' : 'Kocokan tambahan!';
  }
  if (game.mode === 'challenge' && current && current.pawns.every((p) => p.position === 0 || p.position === 100)) {
    return 'Butuh angka 6 untuk keluar base.';
  }
  if (isOnlineGame() && game.currentPlayerId !== online.meId) return `Giliran ${current.name}.`;
  if (current && current.isBot) return `${current.name} akan mengocok dadu.`;
  return 'Kocok dadu untuk mulai bergerak.';
}

function renderPlayers(game, legalMoves) {
  const legalIds = new Set(legalMoves.map((m) => m.pawnId));
  $('#playerCards').innerHTML = game.players.map((player, playerIndex) => {
    const progress = E.playerProgress(player);
    const baseCount = player.pawns.filter((pawn) => pawn.position === 0).length;
    const initial = escapeHtml((player.name || 'P').trim().charAt(0).toUpperCase() || 'P');
    const baseIcons = player.pawns.filter((pawn) => pawn.position === 0).map(() => '<span class="base-pawn-icon" aria-hidden="true"></span>').join('');
    const chips = player.pawns.map((pawn) => {
      const label = pawn.position === 0 ? 'Base' : pawn.position === 100 ? 'Finish' : pawn.position;
      return `<span class="pawn-chip ${pawn.position === 100 ? 'finished' : ''} ${legalIds.has(pawn.id) ? 'legal' : ''}">B${pawn.index}: ${label}${effectText(pawn)}</span>`;
    }).join('');
    return `
      <article class="player-card corner-${playerIndex + 1} ${player.id === game.currentPlayerId && game.phase !== 'GAME_OVER' ? 'is-active' : ''}" style="--player-color:${player.color}">
        <div class="player-main">
          <span class="player-avatar" aria-hidden="true">${initial}${player.isBot ? '<small>BOT</small>' : ''}</span>
          <div class="player-info">
            <strong>P${playerIndex + 1} · ${escapeHtml(player.name)}</strong>
            <span class="base-count">Di Base: ${baseCount} / ${player.pawns.length}</span>
            <span class="base-icons" aria-hidden="true">${baseIcons}</span>
          </div>
        </div>
        <div class="player-sub">${progress.label} finish${player.doubleDice ? ` · Dadu ×2${player.doubleDice > 1 ? ` (${player.doubleDice})` : ''}` : ''}${player.backwardDice ? ` · ↩ Mundur${player.backwardDice > 1 ? ` (${player.backwardDice})` : ''}` : ''}</div>
        <div class="pawn-chips">${chips}</div>
      </article>`;
  }).join('');
}

function renderBaseTray(game) {
  const tokens = [];
  for (const player of game.players) {
    for (const pawn of player.pawns) {
      if (pawn.position === 0) {
        tokens.push(`<span class="base-token"><span class="mini-pawn" style="background:${player.color}">${pawn.index}</span>${escapeHtml(player.name)} · Base</span>`);
      }
    }
  }
  $('#baseTray').innerHTML = tokens.length ? tokens.join('') : '<span class="base-token">Semua bidak sudah keluar base</span>';
}

function renderControls(game, legalMoves) {
  const current = E.currentPlayer(game);
  $('#gameModeLabel').textContent = `Mode: ${game.mode === 'challenge' ? 'Challenge' : 'Simple'}${isOnlineGame() ? ` · Room ${online.code}` : ''}`;
  $('#gameSetupLabel').textContent = `Pemain: ${game.players.length} | Bidak per Pemain: ${game.players[0] ? game.players[0].pawns.length : 0}`;
  $('#turnText').textContent = game.phase === 'GAME_OVER' ? 'Selesai' : current ? current.name : '-';
  $('#gameMessage').textContent = gameMessage(game, legalMoves);
  renderDice(game.lastDice || game.dice || 1, game.lastDiceMultiplier || 1, game.lastDiceDirection || 1);

  const rollButton = $('#rollButton');
  rollButton.disabled = !canCurrentHumanRoll();
  rollButton.textContent = game.phase === 'WAIT_MOVE' ? 'Pilih Bidak' : game.phase === 'WAIT_BENEFIT' ? 'Putar Benefit' : game.bonusRolls ? 'Kocok Bonus' : 'Kocok Dadu';

  const choices = $('#pawnChoices');
  if (canCurrentHumanMove() && legalMoves.length) {
    choices.innerHTML = legalMoves.map((move) => `
      <button class="pawn-choice" type="button" data-choose-pawn="${move.pawnId}">
        Bidak ${move.pawnIndex}
        <small>${movePreview(move)}</small>
      </button>`).join('');
    choices.querySelectorAll('[data-choose-pawn]').forEach((button) => {
      button.addEventListener('click', () => choosePawn(button.dataset.choosePawn));
    });
  } else {
    choices.innerHTML = '';
  }

  if (isOnlineGame()) {
    const roomPlayer = online.room && online.room.players.find((p) => p.id === game.currentPlayerId);
    $('#gameNote').textContent = roomPlayer && !roomPlayer.connected ? `${roomPlayer.name} sedang terputus. Ia bisa reconnect dengan sesi yang sama.` : 'Server menentukan dadu dan memvalidasi langkah.';
  } else {
    $('#gameNote').textContent = 'Angka 6 & tabrakan: kocokan ekstra. ★ = benefit acak.';
  }
}

function renderGame() {
  const game = activeGame();
  if (!game) return;
  const legalMoves = activeLegalMoves(game);
  renderBenefitSquares(game);
  renderPawns(game, legalMoves);
  renderDestinations(legalMoves);
  renderPlayers(game, legalMoves);
  renderBaseTray(game);
  renderControls(game, legalMoves);
  syncBenefitModal();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

async function animateMoveEvent(event) {
  if (!event || !event.move) return;
  const move = event.move;
  busy = true;
  overridePositions.set(move.pawnId, move.from > 0 ? move.from : move.path[0]);
  renderGame();
  await delay(160);
  for (const position of move.path) {
    overridePositions.set(move.pawnId, position);
    renderPawns(activeGame(), []);
    playSfx('step');
    await delay(260);
  }
  if (move.effect) {
    await delay(180);
    overridePositions.set(move.pawnId, move.resolvedTo);
    renderPawns(activeGame(), []);
    playSfx(move.effect);
    vibrate(move.effect === 'snake' ? [80, 40, 80] : 60);
    await delay(520);
  }
  if (move.isFinish) { playSfx('finish'); vibrate(70); }
  if (event.capturedCount) { playSfx('capture'); vibrate([70, 40, 70]); }
  if (event.shieldedCount) playSfx('ladder_blocked');
  if (event.bonus) playSfx('bonus');
  overridePositions.delete(move.pawnId);
  busy = false;
  renderGame();
}

function finishIfNeeded() {
  const game = activeGame();
  if (game && game.phase === 'GAME_OVER') {
    playSfx('win');
    vibrate([80, 60, 120]);
    renderResult();
    showView('view-result');
    return true;
  }
  return false;
}

function scheduleBot(token = localTurnToken) {
  if (isOnlineGame() || !localGame || busy) return;
  const current = E.currentPlayer(localGame);
  if (!current || !current.isBot || localGame.phase === 'GAME_OVER') return;
  setTimeout(() => {
    if (token !== localTurnToken || busy || isOnlineGame()) return;
    if (localGame.phase === 'WAIT_BENEFIT') handleBenefitFlow(token);
    else botTurn(token);
  }, settings.reducedMotion ? 60 : 650 * Number(settings.animationSpeed || 1));
}

async function botTurn(token) {
  if (!localGame || token !== localTurnToken) return;
  const current = E.currentPlayer(localGame);
  if (!current || !current.isBot) return;
  if (localGame.phase === 'WAIT_BENEFIT') { await handleBenefitFlow(token); return; }
  busy = true;
  renderGame();
  const result = E.rollDice(localGame);
  if (!result.ok) { busy = false; showToast(result.error); renderGame(); return; }
  await animateDice(result.dice);
  busy = false;
  renderGame();
  if (finishIfNeeded()) return;
  if (localGame.phase === 'WAIT_MOVE') {
    await delay(520);
    if (token !== localTurnToken) return;
    const move = E.chooseBotMove(localGame, localGame.currentPlayerId);
    if (move) await applyLocalMove(move.pawnId, token);
  } else {
    await delay(650);
    scheduleBot(token);
  }
}

async function applyLocalMove(pawnId, token = localTurnToken) {
  if (!localGame || busy) return;
  const result = E.applyMove(localGame, localGame.currentPlayerId, pawnId);
  if (!result.ok) { showToast(result.error); renderGame(); return; }
  await animateMoveEvent(result.event);
  if (token !== localTurnToken) return;
  if (localGame.phase === 'WAIT_BENEFIT') {
    await handleBenefitFlow(token);
    if (localGame.phase === 'WAIT_BENEFIT') return;
  }
  if (!finishIfNeeded()) scheduleBot(token);
}

async function handleLocalRoll() {
  if (!localGame || busy || !canCurrentHumanRoll()) return;
  busy = true;
  renderGame();
  const result = E.rollDice(localGame);
  if (!result.ok) { busy = false; showToast(result.error); renderGame(); return; }
  await animateDice(result.dice);
  busy = false;
  renderGame();
  if (localGame.phase === 'WAIT_ROLL') scheduleBot(localTurnToken);
}

function choosePawn(pawnId) {
  if (!canCurrentHumanMove()) return;
  if (isOnlineGame()) {
    sendOnlineMove(pawnId);
  } else {
    applyLocalMove(pawnId);
  }
}

function modeRuleText(mode) {
  return mode === 'challenge'
    ? 'Challenge: keluar base wajib angka 6 ke kotak 1. Angka 6 dan tabrakan memberi kocokan tambahan; kotak ★ memberi benefit roda putar.'
    : 'Simple: semua angka dadu bisa keluar base. Angka 6 dan tabrakan memberi kocokan tambahan; kotak ★ memberi benefit roda putar.';
}

function renderSetup() {
  $('#setupTitle').textContent = setup.playType === 'private' ? 'Private Room Setup' : 'Game Setup';
  $('#setupTypeBadge').textContent = setup.playType === 'bot' ? 'Vs Bot' : setup.playType === 'private' ? 'Online' : 'Local';
  $('#playerCountLabel').textContent = setup.playType === 'bot' ? 'Total pemain (termasuk bot)' : 'Jumlah pemain';
  $$('[data-mode]').forEach((button) => button.classList.toggle('is-selected', button.dataset.mode === setup.mode));
  $$('[data-player-count]').forEach((button) => button.classList.toggle('is-selected', Number(button.dataset.playerCount) === setup.playerCount));
  $$('[data-pawn-count]').forEach((button) => button.classList.toggle('is-selected', Number(button.dataset.pawnCount) === setup.pawnCount));
  $('#modeRuleNote').textContent = modeRuleText(setup.mode);
  $('#totalPawns').textContent = setup.playerCount * setup.pawnCount;
  $('#startSetupButton').textContent = setup.playType === 'private' ? 'CREATE ROOM' : 'START GAME';
  $('#setupNote').textContent = setup.playType === 'private'
    ? (online.available ? 'Room online memakai server sebagai penentu dadu dan validator langkah.' : 'Server online belum terhubung di halaman ini. Mode lokal dan bot tetap bisa dimainkan.')
    : 'Urutan pemain pertama diacak oleh game engine.';

  const fields = $('#nameFields');
  if (setup.playType === 'bot') {
    fields.innerHTML = `
      <label class="name-field">Nama kamu
        <input class="text-input" id="humanNameInput" maxlength="24" value="${escapeHtml(setup.humanName)}" autocomplete="nickname">
      </label>
      <div class="name-field"><span>Bot</span><div class="rule-note">${setup.playerCount - 1} bot akan memilih langkah valid: finish, tangga, lalu posisi terbaik.</div></div>`;
    $('#humanNameInput').addEventListener('input', (event) => { setup.humanName = event.target.value; });
  } else if (setup.playType === 'private') {
    fields.innerHTML = `
      <label class="name-field">Nama host
        <input class="text-input" id="hostNameInput" maxlength="24" value="${escapeHtml(setup.hostName)}" autocomplete="nickname">
      </label>
      <div class="name-field"><span>Pemain lain</span><div class="rule-note">Teman masuk memakai kode room atau link undangan, lalu menekan Ready.</div></div>`;
    $('#hostNameInput').addEventListener('input', (event) => { setup.hostName = event.target.value; });
  } else {
    fields.innerHTML = Array.from({ length: setup.playerCount }, (_, index) => `
      <label class="name-field">Pemain ${index + 1}
        <input class="text-input" data-name-index="${index}" maxlength="24" value="${escapeHtml(setup.names[index] || `Pemain ${index + 1}`)}" autocomplete="nickname">
      </label>`).join('');
    fields.querySelectorAll('[data-name-index]').forEach((input) => {
      input.addEventListener('input', () => { setup.names[Number(input.dataset.nameIndex)] = input.value; });
    });
  }
}

function openSetup(playType) {
  setup.playType = playType;
  renderSetup();
  showView('view-setup');
}

function buildLocalPlayers() {
  if (setup.playType === 'bot') {
    const players = [{ name: setup.humanName || 'Kamu', isBot: false }];
    for (let i = 1; i < setup.playerCount; i += 1) players.push({ name: `Bot ${i}`, isBot: true });
    return players;
  }
  return Array.from({ length: setup.playerCount }, (_, index) => ({ name: setup.names[index] || `Pemain ${index + 1}`, isBot: false }));
}

function startLocalGame(config = null) {
  const effective = config || {
    playType: setup.playType,
    mode: setup.mode,
    playerCount: setup.playerCount,
    pawnCount: setup.pawnCount,
    players: buildLocalPlayers(),
  };
  localConfig = effective;
  online.game = null;
  online.room = null;
  localTurnToken += 1;
  busy = false;
  benefitSpinning = false;
  closeModal('benefitModal');
  overridePositions.clear();
  localGame = E.createGame({
    mode: effective.mode,
    playerCount: effective.playerCount,
    pawnCount: effective.pawnCount,
    players: effective.players,
  });
  showView('view-game');
  renderGame();
  scheduleBot(localTurnToken);
}

function renderResult() {
  const game = activeGame();
  if (!game) return;
  const winner = game.players.find((p) => p.id === game.winnerId);
  $('#resultTitle').textContent = winner ? `${winner.name} Menang!` : 'Pertandingan Selesai';
  const totalLadders = game.players.reduce((sum, p) => sum + p.stats.ladders, 0);
  const totalSnakes = game.players.reduce((sum, p) => sum + p.stats.snakes, 0);
  const totalCaptures = game.players.reduce((sum, p) => sum + (p.stats.captures || 0), 0);
  const totalBenefits = game.players.reduce((sum, p) => sum + (p.stats.benefits || 0), 0);
  $('#resultSummary').textContent = `${game.turnCount} roll dadu · ${totalLadders} tangga · ${totalSnakes} ular · ${totalCaptures} tabrakan · ${totalBenefits} benefit · Mode ${game.mode === 'challenge' ? 'Challenge' : 'Simple'}.`;
  const rows = game.players.map((player) => {
    const progress = E.playerProgress(player);
    const positions = player.pawns.map((p) => p.position === 0 ? 'Base' : p.position).join(', ');
    return `
      <div class="result-row">
        <span class="player-identity"><span class="color-dot" style="background:${player.color}"></span><span><strong>${escapeHtml(player.name)}${player.id === game.winnerId ? ' · Pemenang' : ''}</strong><br><small>Bidak: ${positions}</small></span></span>
        <span class="ready-pill ${player.id === game.winnerId ? '' : 'waiting'}">${progress.label} finish</span>
      </div>`;
  }).join('');
  $('#resultProgress').innerHTML = rows;
  const rematch = $('#rematchButton');
  if (isOnlineGame()) {
    const isHost = online.room && online.room.hostId === online.meId;
    rematch.disabled = !isHost;
    $('#resultNote').textContent = isHost ? 'Rematch mereset posisi, dadu, dan pemenang untuk room yang sama.' : 'Menunggu host memulai rematch.';
  } else {
    rematch.disabled = false;
    $('#resultNote').textContent = 'Rematch memakai setup yang sama dengan urutan awal baru.';
  }
}

function basePath() {
  return location.pathname.endsWith('/') ? location.pathname : location.pathname.replace(/[^/]*$/, '');
}

function inviteLink(code = online.code) {
  return `${location.origin}${basePath()}?room=${encodeURIComponent(code || '')}`;
}

function renderRoomQr(room) {
  const box = $('#roomQr');
  const linkEl = $('#roomInviteLink');
  if (!box || !room) return;
  const link = inviteLink(room.code);
  if (linkEl) linkEl.textContent = link;
  if (typeof window.qrcode !== 'function') {
    box.textContent = room.code;
    return;
  }
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 12, scalable: true, alt: `QR undangan room ${room.code}`, title: `QR undangan room ${room.code}` });
  } catch (_) {
    box.textContent = room.code;
  }
}

function loadSocketClient() {
  return new Promise((resolve) => {
    if (window.io) { resolve(true); return; }
    if (location.protocol === 'file:') { resolve(false); return; }
    const script = document.createElement('script');
    script.src = `${basePath()}socket.io/socket.io.js`;
    script.onload = () => resolve(Boolean(window.io));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

async function ensureSocket() {
  if (online.socket) return online.socket;
  const loaded = await loadSocketClient();
  if (!loaded) {
    online.available = false;
    updateOnlineStatus();
    return null;
  }
  online.socket = window.io({ path: `${basePath()}socket.io`, transports: ['websocket', 'polling'] });
  online.socket.on('connect', () => {
    online.available = true;
    updateOnlineStatus();
    tryReconnectFromStorage(false);
  });
  online.socket.on('disconnect', () => {
    online.available = false;
    online.bound = false;
    updateOnlineStatus();
    if (online.room) showToast('Koneksi room terputus. Reconnect otomatis dicoba.');
  });
  online.socket.on('connect_error', () => {
    online.available = false;
    updateOnlineStatus();
  });
  online.socket.on('room:state', (room) => {
    online.room = room;
    online.meId = room.meId || online.meId;
    online.code = room.code;
    online.bound = true;
    saveOnlineSession();
    renderLobby();
    if (online.game) renderGame();
  });
  online.socket.on('game:state', (payload) => handleOnlineGamePayload(payload));
  return online.socket;
}

function updateOnlineStatus() {
  const text = online.available
    ? 'Server private room terhubung. Mode lokal, bot, dan online siap dimainkan.'
    : 'Mode lokal dan bot siap dimainkan. Private room aktif saat server online tersedia.';
  $('#onlineStatus').textContent = text;
  $('#privateRoomHint').textContent = online.available ? 'Buat room dan undang teman' : 'Butuh server online';
  if (setup.playType === 'private') renderSetup();
}

function saveOnlineSession() {
  if (online.code && online.sessionToken) {
    localStorage.setItem('snake-ladder-session', JSON.stringify({ code: online.code, sessionToken: online.sessionToken, playerId: online.meId }));
  }
}

function clearOnlineSession() {
  localStorage.removeItem('snake-ladder-session');
}

function renderResumeCard() {
  const card = $('#resumeRoomCard');
  if (!card) return;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('snake-ladder-session') || 'null'); } catch (_) { saved = null; }
  const show = Boolean(saved && saved.code && saved.sessionToken && !online.room);
  card.hidden = !show;
  if (show) $('#resumeRoomTitle').textContent = `Pertandingan Room ${saved.code} belum selesai`;
}

async function tryReconnectFromStorage(showErrors = true) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('snake-ladder-session') || 'null'); } catch (_) { saved = null; }
  const params = new URLSearchParams(location.search);
  const queryRoom = params.get('room');
  if (queryRoom) $('#joinCode').value = queryRoom.toUpperCase();
  if (!saved || !saved.code || !saved.sessionToken) { renderResumeCard(); return; }
  if (queryRoom && saved.code !== queryRoom.toUpperCase()) return;
  if (online.room && saved.code !== online.code) return;
  if (online.room && online.bound) return;
  const socket = await ensureSocket();
  if (!socket) return;
  socket.emit('room:reconnect', { code: saved.code, sessionToken: saved.sessionToken }, (response) => {
    if (!response || !response.ok) {
      clearOnlineSession();
      renderResumeCard();
      if (showErrors) showToast(response && response.error ? response.error : 'Reconnect gagal.');
      return;
    }
    online.code = response.code;
    online.meId = response.playerId;
    online.sessionToken = saved.sessionToken;
    online.room = response.room;
    online.bound = true;
    saveOnlineSession();
    renderResumeCard();
    if (response.game) {
      handleOnlineGamePayload(response, true);
      showView('view-game');
    } else {
      renderLobby();
      showView('view-lobby');
    }
  });
}

async function createOnlineRoom() {
  const socket = await ensureSocket();
  if (!socket) {
    showToast('Server private room belum tersedia di halaman ini. Deploy server dulu untuk online.');
    return;
  }
  socket.emit('room:create', {
    name: setup.hostName || 'Host',
    config: { mode: setup.mode, playerCount: setup.playerCount, pawnCount: setup.pawnCount },
  }, (response) => {
    if (!response || !response.ok) { showToast(response && response.error ? response.error : 'Gagal membuat room.'); return; }
    online.code = response.code;
    online.meId = response.playerId;
    online.sessionToken = response.sessionToken;
    online.room = response.room;
    online.bound = true;
    online.game = null;
    online.lastRevision = null;
    saveOnlineSession();
    renderLobby();
    showView('view-lobby');
  });
}

async function joinOnlineRoom() {
  const socket = await ensureSocket();
  if (!socket) {
    $('#joinNote').textContent = 'Server private room belum tersedia di halaman ini. Deploy server dulu untuk online.';
    return;
  }
  const code = $('#joinCode').value.trim().toUpperCase();
  const name = $('#joinName').value.trim() || 'Pemain';
  if (!code) { $('#joinNote').textContent = 'Masukkan kode room dulu.'; return; }
  socket.emit('room:join', { code, name }, (response) => {
    if (!response || !response.ok) { $('#joinNote').textContent = response && response.error ? response.error : 'Gagal masuk room.'; return; }
    online.code = response.code;
    online.meId = response.playerId;
    online.sessionToken = response.sessionToken;
    online.room = response.room;
    online.bound = true;
    online.game = null;
    online.lastRevision = null;
    saveOnlineSession();
    renderLobby();
    showView('view-lobby');
  });
}

function renderLobby() {
  const room = online.room;
  if (!room) return;
  $('#roomCodeText').textContent = room.code;
  renderRoomQr(room);
  $('#lobbyConfigBadge').textContent = `${room.config.mode === 'challenge' ? 'Challenge' : 'Simple'} · ${room.config.pawnCount} bidak`;
  const slots = Array.from({ length: room.config.playerCount }, (_, index) => room.players[index] || null);
  $('#lobbyPlayers').innerHTML = slots.map((player, index) => {
    if (!player) {
      return `<div class="lobby-player"><span class="player-identity"><span class="color-dot" style="background:#5B737A"></span><strong>Slot ${index + 1}</strong></span><span class="ready-pill empty">Empty</span></div>`;
    }
    const labels = [];
    if (player.id === room.hostId) labels.push('Host');
    if (player.id === online.meId) labels.push('Kamu');
    if (!player.connected) labels.push('Terputus');
    return `<div class="lobby-player"><span class="player-identity"><span class="color-dot" style="background:${player.color}"></span><strong>${escapeHtml(player.name)}${labels.length ? ` · ${labels.join(' · ')}` : ''}</strong></span><span class="ready-pill ${player.ready ? '' : 'waiting'}">${player.ready ? 'Ready' : 'Waiting'}</span></div>`;
  }).join('');
  const me = room.players.find((p) => p.id === online.meId);
  $('#readyButton').textContent = me && me.ready ? 'Batal Ready' : 'Ready';
  $('#readyButton').disabled = room.status !== 'lobby';
  $('#startOnlineButton').disabled = !room.canStart;
  $('#startOnlineButton').style.display = room.hostId === online.meId ? '' : 'none';
  $('#lobbyNote').textContent = room.canStart
    ? 'Semua siap. Host bisa memulai pertandingan.'
    : room.hostId === online.meId
      ? 'Start aktif saat jumlah pemain sesuai dan semua Ready.'
      : 'Tekan Ready dan tunggu host memulai.';
}

async function handleOnlineGamePayload(payload, force = false) {
  if (!payload || !payload.game) return;
  const game = payload.game;
  const previousRevision = online.lastRevision;
  online.game = game;
  online.legalMoves = payload.legalMoves || [];
  localGame = null;
  if (!force && previousRevision !== null && game.revision <= previousRevision) {
    renderGame();
    return;
  }
  online.lastRevision = game.revision;
  showView(game.phase === 'GAME_OVER' ? 'view-game' : 'view-game');
  const event = game.lastEvent || {};
  if (previousRevision !== null && (event.type === 'move' || event.type === 'win' || event.type === 'benefit_pending') && event.move) {
    await animateMoveEvent(event);
  } else if (previousRevision !== null && event.type === 'benefit' && event.benefit) {
    await animateBenefitResult(event.benefit);
    renderGame();
  } else {
    if (event.type === 'rolled' || event.type === 'no_moves') renderDice(event.dice || game.lastDice || 1);
    renderGame();
  }
  finishIfNeeded();
}

function sendOnlineRoll() {
  if (!online.socket || !online.game || !canCurrentHumanRoll()) return;
  busy = true;
  renderGame();
  online.socket.emit('game:roll', { revision: online.game.revision }, async (response) => {
    busy = false;
    if (!response || !response.ok) {
      showToast(response && response.error ? response.error : 'Roll gagal.');
      renderGame();
      return;
    }
    if (response.game) await animateDice(response.game.lastDice || response.game.dice || 1);
    handleOnlineGamePayload(response);
  });
}

function sendOnlineMove(pawnId) {
  if (!online.socket || !online.game || !canCurrentHumanMove()) return;
  busy = true;
  renderGame();
  online.socket.emit('game:move', { pawnId, revision: online.game.revision }, (response) => {
    busy = false;
    if (!response || !response.ok) {
      showToast(response && response.error ? response.error : 'Langkah gagal.');
      renderGame();
      return;
    }
    handleOnlineGamePayload(response);
  });
}

function sendOnlineBenefit() {
  if (!online.socket || !online.game || !canSpinBenefit()) return;
  benefitSpinning = true;
  $('#spinBenefitButton').disabled = true;
  $('#benefitResult').textContent = 'Meminta server memutar roda…';
  online.socket.emit('game:benefit', { revision: online.game.revision }, (response) => {
    if (!response || !response.ok) {
      benefitSpinning = false;
      showToast(response && response.error ? response.error : 'Putar benefit gagal.');
      renderGame();
      return;
    }
    handleOnlineGamePayload(response);
  });
}

function leaveOnlineRoom() {
  const keepSession = Boolean(online.room && online.room.status === 'playing' && !(online.game && online.game.phase === 'GAME_OVER'));
  if (keepSession) saveOnlineSession();
  if (online.socket && online.room) online.socket.emit('room:leave', {}, () => {});
  online.room = null;
  online.game = null;
  online.legalMoves = [];
  online.meId = null;
  online.code = null;
  online.sessionToken = null;
  online.bound = false;
  online.lastRevision = null;
  if (!keepSession) clearOnlineSession();
  renderResumeCard();
}

function leaveCurrentGame() {
  const game = activeGame();
  if (game && game.phase !== 'GAME_OVER') {
    const ok = window.confirm(isOnlineGame() ? 'Keluar sementara? Kamu bisa reconnect dan melanjutkan pertandingan ini dari menu utama.' : 'Keluar dari pertandingan? Progress pertandingan ini akan ditinggalkan.');
    if (!ok) return;
  }
  localTurnToken += 1;
  busy = false;
  benefitSpinning = false;
  closeModal('benefitModal');
  overridePositions.clear();
  if (isOnlineGame() || online.room) leaveOnlineRoom();
  localGame = null;
  showView('view-home');
}

async function copyText(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMessage);
  } catch (_) {
    showToast(text);
  }
}

function bindEvents() {
  $('#homeButton').addEventListener('click', () => {
    if (activeGame() || online.room) leaveCurrentGame(); else showView('view-home');
  });
  $('#settingsButton').addEventListener('click', () => openModal('settingsModal'));
  $('#settingsRulesButton').addEventListener('click', () => { closeModal('settingsModal'); openModal('rulesModal'); });
  $('#howToButton').addEventListener('click', () => openModal('rulesModal'));
  $('#quickMatchButton').addEventListener('click', () => showToast('Quick Match masuk setelah MVP private room stabil.'));
  $('#joinRoomButton').addEventListener('click', () => showView('view-join'));
  $$('[data-play-type]').forEach((button) => button.addEventListener('click', () => openSetup(button.dataset.playType)));
  $$('[data-back-home]').forEach((button) => button.addEventListener('click', () => showView('view-home')));
  $$('[data-mode]').forEach((button) => button.addEventListener('click', () => { setup.mode = button.dataset.mode; renderSetup(); }));
  $$('[data-player-count]').forEach((button) => button.addEventListener('click', () => { setup.playerCount = Number(button.dataset.playerCount); renderSetup(); }));
  $$('[data-pawn-count]').forEach((button) => button.addEventListener('click', () => { setup.pawnCount = Number(button.dataset.pawnCount); renderSetup(); }));
  $('#startSetupButton').addEventListener('click', () => {
    ensureAudio();
    if (setup.playType === 'private') createOnlineRoom(); else startLocalGame();
  });
  $('#joinSubmitButton').addEventListener('click', joinOnlineRoom);
  $('#copyRoomButton').addEventListener('click', () => online.code && copyText(online.code, 'Kode room disalin.'));
  $('#shareRoomButton').addEventListener('click', async () => {
    if (!online.code) return;
    const link = inviteLink(online.code);
    if (navigator.share) {
      try { await navigator.share({ title: 'Snake & Ladder Party', text: `Masuk room ${online.code}`, url: link }); } catch (_) {}
    } else {
      copyText(link, 'Link undangan disalin.');
    }
  });
  $('#readyButton').addEventListener('click', () => {
    if (!online.socket || !online.room) return;
    const me = online.room.players.find((p) => p.id === online.meId);
    online.socket.emit('player:ready', { ready: !(me && me.ready) }, (response) => {
      if (!response || !response.ok) showToast(response && response.error ? response.error : 'Gagal mengubah Ready.');
    });
  });
  $('#startOnlineButton').addEventListener('click', () => {
    if (!online.socket) return;
    online.socket.emit('game:start', {}, (response) => {
      if (!response || !response.ok) showToast(response && response.error ? response.error : 'Gagal memulai.');
      else handleOnlineGamePayload(response, true);
    });
  });
  $('#leaveLobbyButton').addEventListener('click', leaveCurrentGame);
  $('#leaveGameButton').addEventListener('click', leaveCurrentGame);
  $('#landscapeButton').addEventListener('click', () => enterLandscapeMode());
  window.addEventListener('resize', syncForceLandscape);
  window.addEventListener('orientationchange', () => setTimeout(syncForceLandscape, 80));
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncForceLandscape);
    window.visualViewport.addEventListener('scroll', syncViewportVars);
  }
  $('#resumeRoomButton').addEventListener('click', () => tryReconnectFromStorage(true));
  $('#clearSessionButton').addEventListener('click', () => { clearOnlineSession(); renderResumeCard(); });
  $('#rollButton').addEventListener('click', () => {
    ensureAudio();
    if (isOnlineGame()) sendOnlineRoll(); else handleLocalRoll();
  });
  $('#spinBenefitButton').addEventListener('click', () => {
    ensureAudio();
    if (isOnlineGame()) sendOnlineBenefit(); else spinLocalBenefit(localTurnToken);
  });
  $('#rematchButton').addEventListener('click', () => {
    if (isOnlineGame()) {
      online.socket.emit('game:rematch', {}, (response) => {
        if (!response || !response.ok) showToast(response && response.error ? response.error : 'Rematch gagal.');
        else handleOnlineGamePayload(response, true);
      });
    } else if (localConfig) {
      startLocalGame(localConfig);
    }
  });
  $('#resultSetupButton').addEventListener('click', () => {
    if (isOnlineGame()) {
      showToast('Untuk mengubah setup online, keluar room lalu buat room baru.');
      return;
    }
    if (localConfig) {
      setup.playType = localConfig.playType;
      setup.mode = localConfig.mode;
      setup.playerCount = localConfig.playerCount;
      setup.pawnCount = localConfig.pawnCount;
    }
    renderSetup();
    showView('view-setup');
  });
  $('#resultHomeButton').addEventListener('click', leaveCurrentGame);

  $$('[data-close-modal]').forEach((button) => button.addEventListener('click', () => closeModal(button.dataset.closeModal)));
  $$('.modal-backdrop').forEach((backdrop) => backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop && backdrop.id !== 'benefitModal') backdrop.hidden = true;
  }));

  $('#musicToggle').checked = Boolean(settings.music);
  $('#sfxToggle').checked = Boolean(settings.sfx);
  $('#vibrationToggle').checked = Boolean(settings.vibration);
  $('#reducedMotionToggle').checked = Boolean(settings.reducedMotion);
  $('#animationSpeed').value = String(settings.animationSpeed || 1);
  $('#musicToggle').addEventListener('change', (event) => { settings.music = event.target.checked; saveSettings(); });
  $('#sfxToggle').addEventListener('change', (event) => { settings.sfx = event.target.checked; saveSettings(); });
  $('#vibrationToggle').addEventListener('change', (event) => { settings.vibration = event.target.checked; saveSettings(); });
  $('#reducedMotionToggle').addEventListener('change', (event) => { settings.reducedMotion = event.target.checked; saveSettings(); renderGame(); });
  $('#animationSpeed').addEventListener('change', (event) => { settings.animationSpeed = Number(event.target.value); saveSettings(); });
}

async function init() {
  syncViewportVars();
  buildBoard();
  renderDice(6);
  renderResumeCard();
  bindEvents();
  saveSettings();
  renderSetup();
  const params = new URLSearchParams(location.search);
  if (params.get('room')) {
    $('#joinCode').value = params.get('room').toUpperCase();
    showView('view-join');
  }
  await ensureSocket();
  await tryReconnectFromStorage(false);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

document.addEventListener('DOMContentLoaded', init);
