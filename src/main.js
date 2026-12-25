import { unlock, playEvents, setMuted } from './audio.js';
import { LEVELS } from './levels.js';
import { host, join, cleanCode } from './net.js';
import { createRenderer } from './render.js';
import { DT, createGame, snapshot, step } from './sim.js';

const MAX_CATCH_UP = 0.25; // seconds of simulation per wake-up
const SEND_EVERY = 2; // ticks, so 30 snapshots per second
const BUFFER = 3; // ticks the guest draws behind the newest snapshot, 50 ms
const MAX_QUEUED_PRESSES = 5;

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const menu = $('menu');
const renderer = createRenderer(canvas);

let mode = null; // null (start screen), 'host' or 'guest'
let link = null;
let me = 0;
let view = null; // what was drawn last
let events = []; // waiting for the renderer and the audio
let last = performance.now();
let acc = 0;

// Input. Presses are counted, not flagged, so that each one reaches exactly one tick.
const held = new Set();
const mouse = { x: 0, y: 0 };
let presses, aim;
const take = (from, key) => from[key] > 0 && from[key]-- > 0;

// Host only
let game, prev, cur, remote, outbox, unsent;

// Guest only
let snaps, clock;

function updateAim() {
  const tank = view?.tanks[me];
  if (!tank) return;
  const target = renderer.toWorld(mouse.x, mouse.y);
  aim = Math.atan2(target.y - tank.y, target.x - tank.x);
}

function takeInput() {
  const on = (...codes) => Number(codes.some((code) => held.has(code)));
  updateAim();
  return {
    mx: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'),
    my: on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp'),
    aim,
    fire: take(presses, 'fire'),
    mine: take(presses, 'mine'),
  };
}

// Host simulation

function newGame() {
  game = createGame({ levels: LEVELS, seed: crypto.getRandomValues(new Uint32Array(1))[0] });
  prev = cur = snapshot(game);
}

function tickHost() {
  // Clicks bunched up by lag wait for the reload instead of being swallowed by it.
  const guestInput = { ...remote, fire: game.tanks[1].reload <= 0 && take(remote, 'fire'), mine: take(remote, 'mine') };
  step(game, [takeInput(), guestInput]);
  prev = cur;
  cur = snapshot(game);
  events.push(...cur.events);
  outbox.push(...cur.events);
  unsent++;
}

function receiveInput(input) {
  const queue = (key) => Math.min(remote[key] + Number(input[key]), MAX_QUEUED_PRESSES);
  remote = { ...input, fire: queue('fire'), mine: queue('mine') };
}

// Guest playback

function receiveSnapshot(snap) {
  if (snaps.length && snap.tick <= snaps.at(-1).tick) { // the host started a rematch
    for (const skipped of snaps.slice(1)) events.push(...skipped.events);
    snaps = [];
  }
  snaps.push(snap);
  if (snaps.length === 1) {
    clock = snap.tick;
    events.push(...snap.events);
  } else if (snaps.length > 60) nextSnapshot(); // nothing is drawn while the tab is hidden
}

function nextSnapshot() {
  snaps.shift();
  events.push(...snaps[0].events);
}

function guestView(dt) {
  if (!snaps.length) return null;
  const target = snaps.at(-1).tick - BUFFER;
  clock += dt / DT;
  clock = Math.abs(target - clock) > 30 ? target : clock + (target - clock) * 0.05;
  while (snaps.length > 1 && snaps[1].tick <= clock) nextSnapshot();
  const [a, b] = snaps;
  return b ? blend(a, b, Math.max(0, (clock - a.tick) / (b.tick - a.tick))) : a;
}

// Both sides

function blend(a, b, t) {
  const mix = (n, m) => n + (m - n) * t;
  const mixAngle = (n, m) => n + Math.atan2(Math.sin(m - n), Math.cos(m - n)) * t;
  const move = (list, others, extra) => list.map((o) => {
    const next = others.find(({ id }) => id === o.id);
    if (!next || Math.hypot(next.x - o.x, next.y - o.y) > 1) return o; // gone, or moved to a new spawn
    return { ...o, x: mix(o.x, next.x), y: mix(o.y, next.y), ...extra?.(o, next) };
  });
  return {
    ...a,
    tanks: move(a.tanks, b.tanks, (o, next) => ({ body: mixAngle(o.body, next.body), aim: mixAngle(o.aim, next.aim) })),
    shells: move(a.shells, b.shells),
  };
}

// Runs from both the animation frame and the worker timer. The accumulator makes the extra calls harmless.
function advance() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, MAX_CATCH_UP);
  last = now;
  if (!mode) return;
  for (acc += dt; acc >= DT; acc -= DT) {
    if (mode === 'host') tickHost();
    else link.sendInput(takeInput());
  }
  if (mode === 'host' && unsent >= SEND_EVERY && link.send({ ...cur, events: outbox })) {
    outbox = [];
    unsent = 0;
  }
  if (document.hidden) events = []; // no burst of old effects when the tab comes back
}

let lastFrame = performance.now();
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  advance();
  if (!mode) return;
  view = mode === 'host' ? blend(prev, cur, acc / DT) : guestView(dt);
  if (!view) return;
  if (view.tanks[me].alive) {
    updateAim();
    view = { ...view, tanks: view.tanks.map((tank, i) => (i === me ? { ...tank, aim } : tank)) };
  }
  showResult();
  const fresh = events;
  events = [];
  renderer.draw({ ...view, events: fresh, me, mouse: renderer.toWorld(mouse.x, mouse.y) }, dt);
  playEvents(fresh);
}

// Screens

function showHome(message) {
  $('start').hidden = $('home').hidden = false;
  $('wait').hidden = $('result').hidden = true;
  $('status').textContent = message;
}

function showWait(message) {
  $('home').hidden = $('room').hidden = true;
  $('wait').hidden = false;
  $('status').textContent = message;
  $('cancel').focus();
}

function showResult() {
  const over = view.phase === 'matchover';
  if ($('result').hidden === !over) return;
  $('result').hidden = !over;
  if (!over) return;
  $('result-text').textContent =
    `${view.winner === me ? 'You win the match' : 'Your friend wins the match'}, ${view.scores[me]} to ${view.scores[1 - me]}`;
  $('rematch').hidden = mode === 'guest';
  $('waiting').hidden = mode === 'host';
}

function play(newMode) {
  mode = newMode;
  me = mode === 'host' ? 0 : 1;
  view = null;
  events = [];
  outbox = [];
  snaps = [];
  unsent = acc = aim = 0;
  presses = { fire: 0, mine: 0 };
  remote = { mx: 0, my: 0, aim: Math.PI, fire: 0, mine: 0 };
  held.clear();
  if (mode === 'host') newGame();
  $('start').hidden = true;
  canvas.focus();
}

function leave(message = '') {
  mode = null;
  link?.close();
  link = null;
  menu.close();
  showHome(message);
}

const partnerLeft = () => leave('Your friend left the game or lost the connection.');

function copyLink() {
  const field = $('invite');
  field.select();
  navigator.clipboard.writeText(field.value).then(
    () => { $('status').textContent = 'Invite link copied. Send it to your friend.'; },
    () => { $('status').textContent = 'Could not copy. The link is selected, press Ctrl+C.'; },
  );
}

function readInvite() {
  const code = cleanCode(new URLSearchParams(location.hash.slice(1)).get('room') ?? '');
  if (!code || mode || link) return;
  $('code').value = code;
  $('status').textContent = `You are invited to room ${code}. Press Join to play.`;
  $('join').focus();
}

$('host').addEventListener('click', () => {
  showWait('Opening a room…');
  link = host({
    onCode(code) {
      $('room-code').textContent = code;
      $('invite').value = `${location.href.split('#')[0]}#room=${code}`;
      $('room').hidden = false;
      $('status').textContent = 'Waiting for your friend. The match starts when they join.';
      $('copy').focus();
    },
    onJoin: () => play('host'),
    onInput: receiveInput,
    onLeave: partnerLeft,
    onError: leave,
  });
});

$('join-form').addEventListener('submit', (e) => {
  e.preventDefault();
  showWait('Connecting to your friend…');
  link = join($('code').value, {
    onOpen: () => play('guest'),
    onSnapshot: receiveSnapshot,
    onLeave: partnerLeft,
    onError: leave,
  });
});

$('copy').addEventListener('click', copyLink);
$('cancel').addEventListener('click', () => leave());
$('rematch').addEventListener('click', () => { newGame(); canvas.focus(); });
$('result-leave').addEventListener('click', () => leave());
$('resume').addEventListener('click', () => menu.close());
$('mute').addEventListener('change', (e) => setMuted(e.target.checked));
$('leave').addEventListener('click', () => leave());

// Keyboard and mouse

const GAME_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space'];

addEventListener('keydown', (e) => {
  unlock();
  if (!mode) return;
  if (e.code === 'Escape') {
    e.preventDefault(); // otherwise the browser closes the dialog that this key just opened
    held.clear();
    if (menu.open) menu.close();
    else menu.showModal();
  } else if (GAME_KEYS.includes(e.code) && !menu.open && !(e.code === 'Space' && e.target.closest('button'))) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    held.add(e.code);
    if (e.code === 'Space' && !e.repeat) presses.mine++;
  }
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
addEventListener('pointerdown', unlock);
canvas.addEventListener('mousedown', (e) => {
  if (!mode) return;
  if (e.button === 0) presses.fire++;
  if (e.button === 2) presses.mine++;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('hashchange', readInvite);
addEventListener('pagehide', () => link?.close());

// Browsers stop animation frames in a background tab, but not a worker's timer.
const timer = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 1000 / 60)'])));
timer.onmessage = advance;

readInvite();
frame();
