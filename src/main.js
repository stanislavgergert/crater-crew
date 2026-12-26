import { unlock, playEvents, setMuted } from './audio.js';
import { drawCar } from './cars.js';
import { HOOD_LEVELS } from './levels-hood.js';
import { LEVELS } from './levels.js';
import { CARS, WEAPONS, cleanPick } from './loadout.js';
import { host, join, cleanCode } from './net.js';
import { createRenderer } from './render.js';
import { DT, createGame, snapshot, step } from './sim.js';
import { createTouch, isTouch } from './touch.js';

const MAX_CATCH_UP = 0.25; // seconds of simulation per wake-up
const SEND_EVERY = 2; // ticks, so 30 snapshots per second
const BUFFER = 3; // ticks the guest draws behind the newest snapshot, 50 ms
const MAX_QUEUED_PRESSES = 5;
const PICK_KEY = 'crater-crew-pick';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const menu = $('menu');
const renderer = createRenderer(canvas);

let mode = ''; // '' (main menu), 'moon' or 'hood'
let role = null; // null (not playing), 'host' or 'guest'
let pick = loadPick();
let link = null;
let me = 0;
let view = null; // what was drawn last
let events = []; // waiting for the renderer and the audio
let last = performance.now();
let acc = 0;

// Input. Presses are counted, not flagged, so that each one reaches exactly one tick.
const SLIDE = 1.6; // px of crosshair for each px of thumb
const held = new Set();
const mouse = { x: 0, y: 0 };
let presses, aim;
const take = (from, key) => from[key] > 0 && from[key]-- > 0;

// Host only
let game, guestPick, prev, cur, remote, outbox, unsent;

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
  const target = renderer.toWorld(mouse.x, mouse.y);
  return {
    mx: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + stick.x,
    my: on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') + stick.y,
    aim,
    tx: target.x,
    ty: target.y,
    fire: take(presses, 'fire'),
    mine: take(presses, 'mine'),
    use: take(presses, 'use'),
  };
}

// Host simulation

const hostSnapshot = () => ({ ...snapshot(game), nsfw: $('nsfw').checked }); // the host picks the lines for both

function newGame() {
  game = createGame({
    levels: mode === 'hood' ? HOOD_LEVELS : LEVELS,
    seed: crypto.getRandomValues(new Uint32Array(1))[0],
    mode,
    picks: [pick, guestPick],
  });
  prev = cur = hostSnapshot();
}

function tickHost() {
  // Clicks bunched up by lag wait out the end of a reload. Earlier ones are dropped, or spamming would queue up shots.
  if (game.tanks[1].reload > 0.25) remote.fire = 0;
  const fire = game.tanks[1].reload <= 0 && take(remote, 'fire');
  const guestInput = { ...remote, fire, mine: take(remote, 'mine'), use: take(remote, 'use') };
  step(game, [takeInput(), guestInput]);
  prev = cur;
  cur = hostSnapshot();
  events.push(...cur.events);
  outbox.push(...cur.events);
  unsent++;
}

function receiveInput(input) {
  const queue = (key) => Math.min(remote[key] + Number(input[key]), MAX_QUEUED_PRESSES);
  remote = { ...input, fire: queue('fire'), mine: queue('mine'), use: queue('use') };
}

// Guest playback

function receiveSnapshot(snap) {
  if (snap.mode !== mode) setMode(snap.mode); // the host decides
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
    mines: move(a.mines, b.mines),
    chasers: move(a.chasers, b.chasers, (o, next) => ({ body: mixAngle(o.body, next.body) })),
  };
}

// Runs from both the animation frame and the worker timer. The accumulator makes the extra calls harmless.
function advance() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, MAX_CATCH_UP);
  last = now;
  if (!role) return;
  for (acc += dt; acc >= DT; acc -= DT) {
    if (role === 'host') tickHost();
    else link.sendInput(takeInput());
  }
  if (role === 'host' && unsent >= SEND_EVERY && link.send({ ...cur, events: outbox })) {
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
  drawPreview(now / 1000);
  if (!role) return;
  view = role === 'host' ? blend(prev, cur, acc / DT) : guestView(dt);
  if (!view) return;
  if (view.tanks[me].alive) {
    updateAim();
    view = { ...view, tanks: view.tanks.map((tank, i) => (i === me ? { ...tank, aim } : tank)) };
  }
  showResult();
  const fresh = events;
  events = [];
  renderer.draw({ ...view, events: fresh, me, mouse: renderer.toWorld(mouse.x, mouse.y) }, dt);
  playEvents(fresh, view.mode, view.nsfw);
}

// Car and weapon

function loadPick() {
  try {
    return cleanPick(JSON.parse(localStorage.getItem(PICK_KEY)));
  } catch { // storage blocked or damaged
    return cleanPick();
  }
}

function buildOptions(group, table) {
  $(`${group}-options`).append(...Object.entries(table).map(([key, { name, about }]) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    const title = document.createElement('strong');
    const text = document.createElement('small');
    Object.assign(input, { type: 'radio', name: group, value: key, checked: pick[group] === key });
    title.textContent = name;
    text.textContent = about;
    label.append(input, title, text);
    return label;
  }));
}

function changePick(e) {
  pick = { ...pick, [e.target.name]: e.target.value };
  try {
    localStorage.setItem(PICK_KEY, JSON.stringify(pick));
  } catch { /* storage blocked: the pick lasts until the page closes */ }
  if (role === 'host') game.picks = [pick, guestPick];
  if (role === 'guest') link.sendPick(pick);
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
function drawPreview(time) {
  const box = $('preview');
  const { clientWidth: w, clientHeight: h } = box;
  if (!w) return; // not on screen
  const width = Math.round(w * devicePixelRatio), height = Math.round(h * devicePixelRatio);
  if (box.width !== width || box.height !== height) Object.assign(box, { width, height });
  const ctx = box.getContext('2d');
  const zoom = height * 0.75;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.setTransform(zoom, 0, 0, zoom, width / 2, height / 2);
  const t = calm.matches ? 0 : time;
  drawCar(ctx, { ...pick, player: role ? me : 0, body: 0, aim: t * 0.8 - 0.6, alive: true, time: t, moving: false });
}

// Screens

function setMode(newMode) {
  mode = newMode;
  document.body.dataset.mode = mode; // the page's CSS shows the parts for this mode
}

function showMainMenu() {
  const card = $(mode);
  setMode('');
  $('lobby').hidden = true;
  $('main-menu').hidden = false;
  card.focus();
}

function showHome(message) {
  $('home-pick').append($('picker'));
  $('start').hidden = $('lobby').hidden = $('home').hidden = $('home-pick').hidden = false;
  $('main-menu').hidden = $('wait').hidden = $('result').hidden = $('pad').hidden = true;
  $('status').textContent = message;
  $('host').focus();
}

function openMenu() {
  $('menu-pick').append($('picker'));
  menu.showModal();
}

function showWait(message) {
  $('home').hidden = $('home-pick').hidden = $('room').hidden = true;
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
  $('rematch').hidden = role === 'guest';
  $('waiting').hidden = role === 'host';
}

function play(newRole) {
  role = newRole;
  me = role === 'host' ? 0 : 1;
  view = null;
  events = [];
  outbox = [];
  snaps = [];
  unsent = acc = aim = 0;
  presses = { fire: 0, mine: 0, use: 0 };
  remote = { mx: 0, my: 0, aim: Math.PI, fire: 0, mine: 0, use: 0 };
  held.clear();
  if (isTouch.matches) Object.assign(mouse, { x: innerWidth / 2, y: innerHeight / 2 });
  if (role === 'host') newGame();
  $('start').hidden = true;
  $('pad').hidden = false;
  canvas.focus();
}

function leave(message = '') {
  role = null;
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
  const invite = new URLSearchParams(location.hash.slice(1));
  const code = cleanCode(invite.get('room') ?? '');
  if (!code || role || link) return;
  setMode(invite.get('mode') === 'hood' ? 'hood' : 'moon');
  showHome(`You are invited to room ${code}. ${mode === 'hood' ? 'Pick your car and weapon, then press' : 'Press'} Join to play.`);
  $('code').value = code;
  $('join').focus();
}

for (const id of ['moon', 'hood']) {
  $(id).addEventListener('click', () => {
    setMode(id);
    showHome('');
  });
}
$('back').addEventListener('click', showMainMenu);
$('picker').addEventListener('change', changePick);

$('host').addEventListener('click', () => {
  showWait('Opening a room…');
  link = host({
    onCode(code) {
      $('room-code').textContent = code;
      $('invite').value = `${location.href.split('#')[0]}#room=${code}&mode=${mode}`;
      $('room').hidden = $('home-pick').hidden = false; // the car can still change while waiting
      $('status').textContent = 'Waiting for your friend. The match starts when they join.';
      $('copy').focus();
    },
    onJoin(newPick) {
      guestPick = newPick;
      play('host');
    },
    onPick(newPick) {
      guestPick = newPick;
      game.picks = [pick, guestPick];
    },
    onInput: receiveInput,
    onLeave: partnerLeft,
    onNotice: (message) => { $('status').textContent = message; },
    onError: leave,
  });
});

$('join-form').addEventListener('submit', (e) => {
  e.preventDefault();
  showWait('Connecting to your friend…');
  link = join($('code').value, pick, {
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
  if (!role) return;
  if (e.code === 'Escape') {
    e.preventDefault(); // otherwise the browser closes the dialog that this key just opened
    held.clear();
    if (menu.open) menu.close();
    else openMenu();
  } else if (GAME_KEYS.includes(e.code) && !menu.open && !(e.code === 'Space' && e.target.closest('button'))) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    held.add(e.code);
    if (e.code === 'Space' && !e.repeat) presses.use++; // a held power-up, or else a mine
  }
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
addEventListener('mousemove', (e) => { if (isTouch.matches) return; mouse.x = e.clientX; mouse.y = e.clientY; });
for (const type of ['pointerdown', 'pointerup']) addEventListener(type, unlock); // a touch counts only when it ends
canvas.addEventListener('mousedown', (e) => {
  if (!role) return;
  if (e.button === 0) presses.fire++;
  if (e.button === 2) presses.mine++;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
const stick = createTouch($('pad'), {
  onSlide(dx, dy) {
    mouse.x = Math.max(0, Math.min(innerWidth, mouse.x + dx * SLIDE));
    mouse.y = Math.max(0, Math.min(innerHeight, mouse.y + dy * SLIDE));
  },
  onButton(name, down) { if (down) presses[name]++; },
});
$('pad-menu').addEventListener('click', openMenu);
addEventListener('hashchange', readInvite);
addEventListener('pagehide', () => link?.close());

// Browsers stop animation frames in a background tab, but not a worker's timer.
const timer = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 1000 / 60)'])));
timer.onmessage = advance;

buildOptions('car', CARS);
buildOptions('weapon', WEAPONS);
readInvite();
frame();
