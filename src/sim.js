// Duel rules and collisions for both modes. No DOM, deterministic for a given seed and inputs.
import { CARS, WEAPONS, cleanPick } from './loadout.js';

export const W = 22, H = 15, DT = 1 / 60, TANK_R = 0.4, SHELL_R = 0.1, BLAST_R = 1.8, WIN_SCORE = 5;

// Tuning: tiles, seconds, radians.
// Iron Meadow uses these two instead of a car and a weapon from loadout.js.
const TANK = { speed: 3.2, grip: Infinity };
const TANK_GUN = { speed: 5.5, bounces: 1, max: 5, reload: 0.1, burst: 1, gap: 0, spread: 0 };
const EXPLOSIVES = {
  moon: { speed: 0, fuse: 10, proximity: true },
  hood: { speed: 7, fuse: 1.6, proximity: false },
};
const TURN = 9, MAX_MINES = 2, ARM_TIME = 1, TRIGGER_R = 1, MINE_R = 0.25, GRENADE_DRAG = 1.2;
// Power-ups, the same in both modes. radius: tiles. delay: warning before the first hit. gap: seconds between hits.
export const POWERS = {
  airstrike: { name: 'Airstrike', radius: 1.3, delay: 1, gap: 0.15 },
  gunship: { name: 'Gunship', radius: 0.6, delay: 1, gap: 0.04 },
  artillery: { name: 'Artillery', radius: 2.7, delay: 1.2, gap: 0 },
  emp: { name: 'EMP', radius: 2.7, delay: 0.8, gap: 0 },
};
const FIRST_DROP = 5, DROP_MIN = 8, DROP_MAX = 12, MAX_DROPS = 2, PICKUP_R = 0.75, STUN = 2;
const PHASE_TIME = 2.5, DRAW_WINDOW = 1;
// Steps per tick: two rifle bullets meeting head-on close 0.1 per step, half the 0.2 they collide at.
const MUZZLE = 0.55, SHELL_STEPS = 4, EPS = 1e-6;

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const near = (a, b, r) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < r * r;
const cell = (grid, x, y) => (x < 0 || y < 0 || x >= W || y >= H ? '#' : grid[Math.floor(y)][Math.floor(x)]);
// mulberry32, returns 32 random bits
function random(state) {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let r = Math.imul(state.rng ^ (state.rng >>> 15), state.rng | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  return (r ^ (r >>> 14)) >>> 0;
}
const emit = (state, type, x, y, extra) => state.events.push({ type, x, y, ...extra });

// ---- tanks and cars: both are the same circle, called tank here ----

// Pushes a tank circle out of the tiles. Faces go before corners, so seams in a flat wall do nothing.
function settle(grid, x, y) {
  const cx = Math.floor(x), cy = Math.floor(y), solid = (i, j) => cell(grid, cx + i, cy + j) !== '.';
  if (solid(1, 0)) x = Math.min(x, cx + 1 - TANK_R);
  if (solid(-1, 0)) x = Math.max(x, cx + TANK_R);
  if (solid(0, 1)) y = Math.min(y, cy + 1 - TANK_R);
  if (solid(0, -1)) y = Math.max(y, cy + TANK_R);
  for (const i of [0, 1]) for (const j of [0, 1]) {
    if (!solid(i * 2 - 1, j * 2 - 1)) continue;
    const dx = x - cx - i, dy = y - cy - j, d = Math.hypot(dx, dy);
    if (d < TANK_R && d > 0) {
      x = cx + i + (dx / d) * TANK_R;
      y = cy + j + (dy / d) * TANK_R;
    }
  }
  return { x, y };
}

// Can a tank stand here without touching the inside of a wall, pod or pit?
export function fits(grid, x, y) {
  const p = settle(grid, x, y);
  return cell(grid, x, y) === '.' && Math.abs(p.x - x) < EPS && Math.abs(p.y - y) < EPS;
}

// t.vx and t.vy are in tiles per tick, which keeps Iron Meadow positions exact to the last bit.
function drive(state, t, mx, my) {
  const { speed, grip } = CARS[t.car] ?? TANK, follow = Math.min(1, grip * DT);
  const len = Math.hypot(mx, my), k = len < 0.01 ? 0 : (speed * DT) / Math.max(1, len);
  if (k) {
    const swing = wrap(Math.atan2(my, mx) - t.body);
    t.body = wrap(t.body + Math.max(-TURN * DT, Math.min(TURN * DT, swing)));
  }
  const vx = t.vx * (1 - follow) + mx * k * follow, vy = t.vy * (1 - follow) + my * k * follow;
  t.vx = t.vy = 0;
  if (!vx && !vy) return;
  let p = settle(state.grid, t.x + vx, t.y + vy);
  const o = state.tanks.find(o => o !== t && o.alive);
  if (o && near(p, o, 2 * TANK_R)) {
    const d = Math.hypot(p.x - o.x, p.y - o.y);
    p = settle(state.grid, o.x + ((p.x - o.x) / d) * 2 * TANK_R, o.y + ((p.y - o.y) / d) * 2 * TANK_R);
    // Squeezed between a wall and the other tank: stay at the old, valid place.
    if (near(p, o, 2 * TANK_R - EPS)) return;
  }
  if (!fits(state.grid, p.x, p.y)) return;
  // The distance really covered is the new velocity: what went into a wall is gone.
  Object.assign(t, { x: p.x, y: p.y, vx: p.x - t.x, vy: p.y - t.y });
}

// ---- shells ----

// Moves p by its velocity, one axis at a time, and mirrors it exactly on wall faces.
// Returns the number of bounces. One call must move less than half a tile.
export function moveShell(grid, p, dt) {
  const R = SHELL_R, wall = (x, y) => '#x'.includes(cell(grid, x, y));
  let bounces = 0;
  p.x += p.vx * dt;
  let s = Math.sign(p.vx), c = Math.floor(p.x + s * R);
  if (s && (wall(c, p.y - R + EPS) || wall(c, p.y + R - EPS))) {
    p.x = 2 * ((s > 0 ? c : c + 1) - s * R) - p.x;
    p.vx = -p.vx;
    bounces++;
  }
  p.y += p.vy * dt;
  s = Math.sign(p.vy);
  c = Math.floor(p.y + s * R);
  if (s && (wall(p.x - R + EPS, c) || wall(p.x + R - EPS, c))) {
    p.y = 2 * ((s > 0 ? c : c + 1) - s * R) - p.y;
    p.vy = -p.vy;
    bounces++;
  }
  return bounces;
}

function updateGun(state, t, pressed) {
  const gun = WEAPONS[t.weapon] ?? TANK_GUN;
  t.reload -= DT;
  t.gap -= DT;
  if (state.shells.filter(s => s.owner === t.id).length >= gun.max) t.burst = 0;
  else if (pressed && t.reload <= 0) {
    t.reload = gun.reload;
    t.burst = gun.burst;
    t.gap = 0;
  }
  if (!t.burst || t.gap > EPS) return;
  t.burst--;
  t.gap += gun.gap;

  const angle = t.aim + gun.spread * (random(state) / 2 ** 31 - 1);
  const vx = Math.cos(angle) * gun.speed, vy = Math.sin(angle) * gun.speed;
  const x = t.x + Math.cos(angle) * MUZZLE, y = t.y + Math.sin(angle) * MUZZLE;
  emit(state, 'fire', x, y, { weapon: t.weapon });
  // Walk the shell along the barrel; with a wall in the way it just fizzles.
  const p = { x: t.x, y: t.y, vx, vy };
  for (let i = 0; i < 11; i++) {
    if (moveShell(state.grid, p, MUZZLE / gun.speed / 11)) return emit(state, 'pop', x, y);
  }
  state.shells.push({ id: state.nextId++, ...p, owner: t.id, bounces: 0, limit: gun.bounces });
}

function kill(state, t) {
  t.alive = false;
  emit(state, 'death', t.x, t.y, { kind: t.kind });
}

function moveShells(state) {
  const pop = s => {
    s.dead = true;
    emit(state, 'pop', s.x, s.y);
  };
  for (let n = 0; n < SHELL_STEPS; n++) {
    for (const s of state.shells) {
      const bounces = moveShell(state.grid, s, DT / SHELL_STEPS);
      if (!bounces) continue;
      s.bounces += bounces;
      if (s.bounces > s.limit) pop(s);
      else emit(state, 'bounce', s.x, s.y);
    }
    state.shells.forEach((s, i) => {
      if (s.dead) return;
      const other = state.shells.find((o, j) => j > i && !o.dead && near(s, o, 2 * SHELL_R));
      // Bullets outrun a thrown grenade, so hitting your own would punish throw-then-shoot.
      const mine = state.mines.find(m => !m.dead && (state.mode !== 'hood' || m.owner !== s.owner) && near(s, m, MINE_R + SHELL_R));
      const tank = state.tanks.find(t => t.alive && (s.bounces || t.id !== s.owner) && near(s, t, TANK_R + SHELL_R));
      if (!other && !mine && !tank) return;
      pop(s);
      if (other) pop(other);
      else if (mine) explode(state, mine);
      else kill(state, tank);
    });
    state.shells = state.shells.filter(s => !s.dead);
  }
}

// ---- mines, which are thrown grenades in the hood ----

function layMine(state, t) {
  if (state.mines.filter(m => m.owner === t.id).length >= MAX_MINES) return;
  // Starts at the centre of the tank, which is never in a wall, and bounces from there.
  const { speed, fuse } = EXPLOSIVES[state.mode];
  state.mines.push({
    id: state.nextId++, x: t.x, y: t.y, vx: Math.cos(t.aim) * speed, vy: Math.sin(t.aim) * speed, fuse, owner: t.id,
  });
  emit(state, 'mine', t.x, t.y);
}

function explode(state, mine) {
  mine.dead = true;
  blast(state, mine, BLAST_R);
}

function blast(state, at, radius) {
  emit(state, 'boom', at.x, at.y, { radius });
  state.grid = state.grid.map((row, y) => row.replace(/x/g, (c, x) => {
    if (!near(at, { x: x + 0.5, y: y + 0.5 }, radius)) return c;
    emit(state, 'break', x + 0.5, y + 0.5);
    return '.';
  }));
  for (const t of state.tanks) if (t.alive && near(at, t, radius)) kill(state, t);
  for (const m of state.mines) if (!m.dead && near(at, m, radius)) explode(state, m);
}

function updateMines(state) {
  const { fuse, proximity } = EXPLOSIVES[state.mode];
  for (const m of state.mines) {
    if (m.dead) continue;
    m.fuse -= DT;
    if (m.vx || m.vy) {
      moveShell(state.grid, m, DT);
      m.vx *= 1 - GRENADE_DRAG * DT;
      m.vy *= 1 - GRENADE_DRAG * DT;
    }
    const armed = proximity && m.fuse < fuse - ARM_TIME;
    const tripped = armed && state.tanks.some(t => t.alive && t.id !== m.owner && near(t, m, TRIGGER_R));
    if (m.fuse <= 0 || tripped) explode(state, m);
  }
  state.mines = state.mines.filter(m => !m.dead);
}

// ---- power-ups ----

const inside = (v, max) => Math.max(0, Math.min(max, v));
export const clampTarget = ({ x, y }) => ({ x: inside(x, W), y: inside(y, H) });

// Where a strike lands. Rows and lines run along the aim, through the target.
export function strikePoints(power, aim, target) {
  const along = d => ({ x: target.x + Math.cos(aim) * d, y: target.y + Math.sin(aim) * d });
  if (power === 'airstrike') return [-2.2, 0, 2.2].map(along);
  if (power !== 'gunship') return [target];
  return Array.from({ length: 69 }, (_, i) => along((i - 34) * 0.8)).filter(p => p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H);
}

function callStrike(state, t, target) {
  const { power } = t, { radius, delay, gap } = POWERS[power];
  strikePoints(power, t.aim, target).forEach((p, i) => state.impacts.push({ ...p, power, radius, fuse: delay + i * gap, owner: t.id }));
  emit(state, 'strike', target.x, target.y, { power, kind: t.kind, angle: t.aim });
  t.power = null;
}

function updateImpacts(state) {
  for (const i of state.impacts) {
    i.fuse -= DT;
    if (i.fuse > 0) continue;
    if (i.power !== 'emp') {
      blast(state, i, i.radius);
      continue;
    }
    emit(state, 'emp', i.x, i.y, { radius: i.radius });
    for (const t of state.tanks) if (t.alive && t.id !== i.owner && near(i, t, i.radius)) t.stun = STUN;
  }
  state.impacts = state.impacts.filter(i => i.fuse > 0);
}

// Centres of all floor tiles that can be driven to from p.
function reachable(grid, p) {
  const found = [{ x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 }], key = q => q.y * W + q.x;
  const seen = new Set(found.map(key));
  for (const { x, y } of found) {
    for (const q of [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]) {
      if (cell(grid, q.x, q.y) !== '.' || seen.has(key(q))) continue;
      seen.add(key(q));
      found.push(q);
    }
  }
  return found;
}

function updateDrops(state) {
  const alive = state.tanks.filter(t => t.alive);
  state.dropT -= DT;
  if (state.dropT <= 0 && alive.length) {
    state.dropT = DROP_MIN + (DROP_MAX - DROP_MIN) * random(state) / 2 ** 32;
    const spots = reachable(state.grid, alive[0]).filter(p => ![...alive, ...state.drops].some(o => near(p, o, 3)));
    if (state.drops.length < MAX_DROPS && spots.length) {
      const powers = Object.keys(POWERS), spot = spots[random(state) % spots.length];
      state.drops.push({ id: state.nextId++, ...spot, power: powers[random(state) % powers.length] });
      emit(state, 'drop', spot.x, spot.y);
    }
  }
  for (const t of alive) {
    const d = !t.power && state.drops.find(d => near(d, t, PICKUP_R));
    if (!d) continue;
    t.power = d.power;
    state.drops = state.drops.filter(o => o !== d);
    emit(state, 'pickup', d.x, d.y, { power: d.power, kind: t.kind });
  }
}

// ---- rounds ----

function setPhase(state, phase) {
  state.phase = phase;
  state.phaseT = 0;
  emit(state, 'phase', 0, 0, { phase });
}

function loadRound(state) {
  const { name, map } = state.levels[state.round % state.levels.length];
  state.arenaName = name;
  state.winner = null;
  state.drawT = DRAW_WINDOW;
  state.shells = [];
  state.mines = [];
  state.drops = [];
  state.impacts = [];
  state.dropT = FIRST_DROP;
  state.grid = map.map(row => row.replace(/[12]/g, '.'));
  state.tanks = ['p1', 'p2'].map((kind, i) => {
    const spawn = String(((i + state.round) % 2) + 1); // sides swap every round
    const y = map.findIndex(row => row.includes(spawn)), x = map[y].indexOf(spawn);
    const facing = x < W / 2 ? 0 : Math.PI;
    const { car, weapon } = state.mode === 'hood' ? cleanPick(state.picks?.[i]) : { car: null, weapon: null };
    return {
      id: state.nextId++, kind, car, weapon, x: x + 0.5, y: y + 0.5, vx: 0, vy: 0, body: facing, aim: facing,
      alive: true, reload: 0, burst: 0, gap: 0, power: null, stun: 0,
    };
  });
}

export function createGame({ levels, seed, mode, picks }) {
  const state = {
    tick: 0, phase: 'intro', phaseT: 0, round: 0, scores: [0, 0], events: [],
    mode: mode === 'hood' ? 'hood' : 'moon', picks, levels: [...levels], rng: seed, nextId: 1,
  };
  // Fisher-Yates, so the seed alone decides the arena order.
  for (let i = levels.length - 1; i > 0; i--) {
    const j = random(state) % (i + 1);
    [state.levels[i], state.levels[j]] = [state.levels[j], state.levels[i]];
  }
  loadRound(state);
  return state;
}

// Inputs come from the network: anything that is not a sane value counts as idle.
function clean(raw, t) {
  const axis = v => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
  return {
    mx: axis(raw?.mx), my: axis(raw?.my), aim: Number.isFinite(raw?.aim) ? wrap(raw.aim) : t.aim,
    fire: raw?.fire === true, mine: raw?.mine === true, use: raw?.use === true,
    target: clampTarget(Number.isFinite(raw?.tx) && Number.isFinite(raw?.ty) ? { x: raw.tx, y: raw.ty } : t),
  };
}

export function step(state, inputs) {
  state.tick++;
  state.phaseT += DT;
  state.events = [];
  if (state.phase === 'matchover') return;
  if (state.phase !== 'play') {
    if (state.phaseT < PHASE_TIME - EPS) return;
    if (state.phase === 'intro') return setPhase(state, 'play');
    if (state.scores.includes(WIN_SCORE)) return setPhase(state, 'matchover');
    state.round++;
    loadRound(state);
    return setPhase(state, 'intro');
  }

  if (state.tanks.some(t => !t.alive)) state.drawT -= DT;
  state.tanks.forEach((t, i) => {
    if (!t.alive) return;
    const input = clean(inputs?.[i], t);
    t.aim = input.aim;
    updateGun(state, t, input.fire);
    const strike = input.use && t.power;
    if (strike) callStrike(state, t, input.target);
    if (input.mine || (input.use && !strike)) layMine(state, t);
    if (t.stun > 0) {
      t.stun = Math.max(0, t.stun - DT);
      t.vx = t.vy = 0;
    } else drive(state, t, input.mx, input.my);
  });
  moveShells(state);
  updateMines(state);
  updateImpacts(state);
  updateDrops(state);

  if (state.drawT > EPS) return;
  state.winner = state.tanks.findIndex(t => t.alive); // -1 when both died: a draw
  if (state.winner >= 0) state.scores[state.winner]++;
  setPhase(state, 'roundover');
}

const round = v => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
const pick = (o, ...keys) => Object.fromEntries(keys.map(k => [k, round(o[k])]));

export function snapshot(state) {
  return {
    ...pick(state, 'tick', 'phase', 'phaseT', 'round', 'arenaName', 'winner', 'mode'),
    scores: [...state.scores],
    grid: [...state.grid],
    tanks: state.tanks.map(t => pick(t, 'id', 'kind', 'x', 'y', 'body', 'aim', 'alive', 'car', 'weapon', 'power', 'stun')),
    shells: state.shells.map(s => pick(s, 'id', 'x', 'y', 'vx', 'vy', 'owner')),
    mines: state.mines.map(m => pick(m, 'id', 'x', 'y', 'vx', 'vy', 'fuse', 'owner')),
    drops: state.drops.map(d => pick(d, 'id', 'x', 'y', 'power')),
    impacts: state.impacts.map(i => pick(i, 'x', 'y', 'power', 'radius', 'fuse', 'owner')),
    events: state.events.map(e => pick(e, ...Object.keys(e))),
  };
}
