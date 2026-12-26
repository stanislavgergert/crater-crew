// Canvas drawing for Crater Crew. World units are tiles; the ground plane is not distorted.
import { W, H, BLAST_R, POWERS, WIN_SCORE, clampTarget, strikePoints } from './sim.js';
import {
  HOOD_SKIN, buildHood, drawGrenade, drawHoodCar, drawSkids, drawTracer, drawWreck,
} from './render-hood.js';
import { FIELD_SKIN, buildField } from './render-field.js';
import {
  POWER_COLORS, drawBiker, drawCuffs, drawDrop, drawHelicopter, drawNitro, drawNuke, drawPlane, drawPolice, drawStun, drawTarget,
} from './render-powers.js';
import { drawFieldMine, drawFieldShell, drawFieldTank, drawFieldWreck, drawTreads } from './tanks.js';

const WALL_H = 0.24; // visible height of walls and crates, in tiles; more would hide a tank parked behind one
const MARGIN = { x: 0.9, top: 1.5, bottom: 1.1 }; // border around the arena, in tiles
const MAX_PARTICLES = 350;
const MAX_TRACKS = 600;
const TRACK_LIFE = 7;
const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
const TAU = Math.PI * 2;

const COLORS = {
  p1: { base: '#ff8b3d', dark: '#8a3f12', light: '#ffc79c' },
  p2: { base: '#4fe3ac', dark: '#1a6f58', light: '#bdfbe1' },
};

const rand = (a, b) => a + Math.random() * (b - a);

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const ground = document.createElement('canvas'); // surroundings, floor, pools and craters
  const walls = document.createElement('canvas'); // walls and crates, drawn in row strips
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  let s = 1, ox = 0, oy = 0, wallPx = 0; // device pixels
  let staticKey = '';
  let time = 0, shake = 0;
  let hood = false, skin = FIELD_SKIN;
  let last = { phase: '', round: -1, hood };
  let particles = [], tracks = [];
  let tankPos = new Map(), shellPos = new Map();
  let motion = new Map(); // vehicles and mines or grenades: last position, and how they move

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(innerWidth * dpr));
    const h = Math.max(1, Math.round(innerHeight * dpr));
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${innerWidth}px`;
    canvas.style.height = `${innerHeight}px`;
    const fullH = H + MARGIN.top + MARGIN.bottom;
    s = Math.max(4, Math.floor(Math.min(w / (W + MARGIN.x * 2), h / fullH)));
    ox = Math.round((w - W * s) / 2);
    oy = Math.round((h - fullH * s) / 2 + MARGIN.top * s);
    wallPx = Math.round(WALL_H * s);
    staticKey = '';
  }

  function toWorld(clientX, clientY) {
    const box = canvas.getBoundingClientRect();
    return {
      x: ((clientX - box.left) * canvas.width / box.width - ox) / s,
      y: ((clientY - box.top) * canvas.height / box.height - oy) / s,
    };
  }

  // ---------- static arena ----------

  function buildStatic(grid, round) {
    const at = (c, r) => (r < 0 || c < 0 || r >= H || c >= W ? '' : grid[r]?.[c] ?? '.');
    ground.width = canvas.width;
    ground.height = canvas.height;
    walls.width = W * s;
    walls.height = H * s + wallPx;
    const g = ground.getContext('2d');
    const wctx = walls.getContext('2d');
    wctx.setTransform(s, 0, 0, s, 0, wallPx);
    g.setTransform(s, 0, 0, s, ox, oy);
    const area = { x: -ox / s, y: -oy / s, w: canvas.width / s, h: canvas.height / s };
    (hood ? buildHood : buildField)({ ground: g, walls: wctx, at, round, area, h: wallPx / s });
  }

  // ---------- effects ----------

  function add(type, x, y, life, size, color, vx = 0, vy = 0) {
    if (particles.length >= MAX_PARTICLES) particles.shift();
    particles.push({ type, x, y, vx, vy, life, max: life, size, color, spin: Math.random() * TAU });
  }

  function burst(type, n, x, y, speed, life, size, color) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = speed * rand(0.3, 1);
      add(type, x, y, life * rand(0.6, 1), size * rand(0.6, 1.2), color, Math.cos(a) * v, Math.sin(a) * v);
    }
  }

  function flash(x, y, life, size, color) {
    if (!reduced.matches) add('flash', x, y, life, size, color);
  }

  function handleEvent(e, tanks) {
    const { x, y } = e;
    if (e.type === 'fire') {
      const distance = t => Math.hypot(t.x - x, t.y - y);
      const aim = tanks.slice().sort((a, b) => distance(a) - distance(b))[0]?.aim ?? 0;
      flash(x, y, 0.1, hood ? 0.34 : 0.5, '#fff0b8');
      for (let i = 0; i < (hood ? 2 : 5); i++) {
        const a = aim + rand(-0.4, 0.4), v = rand(1, 3);
        add('smoke', x, y, 0.35, 0.09, '#cfd6e6', Math.cos(a) * v, Math.sin(a) * v);
      }
    } else if (e.type === 'bounce') {
      flash(x, y, 0.1, 0.35, skin.glint);
      burst('spark', 7, x, y, 5, 0.28, 0.05, skin.spark);
    } else if (e.type === 'pop') {
      burst('spark', 5, x, y, 3.5, 0.25, 0.05, '#ffe2a0');
      burst('smoke', 4, x, y, 1, 0.4, 0.12, skin.puff);
    } else if (e.type === 'boom') {
      const radius = e.radius ?? BLAST_R;
      explode(x, y, radius, '#ffb347', Math.min(1, radius / BLAST_R));
    } else if (e.type === 'death') {
      const color = COLORS[e.kind]?.base ?? '#ffb347';
      explode(x, y, 1.1, color, 0.7);
      burst('chunk', 10, x, y, 5, 0.8, 0.15, color);
    } else if (e.type === 'break') {
      burst('chunk', 9, x, y, 4, 0.7, 0.16, skin.debris);
      burst('smoke', 5, x, y, 1.2, 0.6, 0.2, skin.dust);
    } else if (e.type === 'emp') {
      flash(x, y, 0.2, e.radius, '#d8f8ff');
      add('ring', x, y, 0.6, e.radius, POWER_COLORS.emp);
      burst('spark', 40, x, y, e.radius * 4, 0.6, 0.07, POWER_COLORS.emp);
    } else if (e.type === 'strike' && (e.power === 'airstrike' || e.power === 'gunship')) {
      // The shadow is above the target when the first bomb lands.
      const speed = e.power === 'airstrike' ? 22 : 13, dx = Math.cos(e.angle) * speed, dy = Math.sin(e.angle) * speed;
      add('plane', x - dx * POWERS[e.power].delay, y - dy * POWERS[e.power].delay, 3.2, e.power === 'gunship' ? 2 : 1, '', dx, dy);
    } else if (e.type === 'drop' || e.type === 'pickup') {
      add('ring', x, y, 0.5, 1, '#ffffff');
      burst('spark', 10, x, y, 3, 0.4, 0.05, POWER_COLORS[e.power] ?? '#ffffff');
    } else if (e.type === 'mine' && !hood) {
      add('ring', x, y, 0.35, 0.5, '#d5def5');
    }
  }

  function explode(x, y, radius, color, shakeBy) {
    const share = Math.min(1, radius / 1.1); // a gunship line is many small blasts, so each gets fewer particles
    flash(x, y, 0.16, radius * 1.1, '#fff3cf');
    add('ring', x, y, 0.4, radius, color);
    burst('smoke', 10 * share, x, y, radius * 1.8, 0.9, radius * 0.24, skin.smoke);
    burst('smoke', 12 * share, x, y, radius * 2, 0.45, radius * 0.2, '#ff8a2e');
    burst('smoke', 6 * share, x, y, radius, 0.3, radius * 0.2, '#ffe59a');
    burst('spark', 12 * share, x, y, radius * 5, 0.45, 0.06, '#ffd27a');
    if (!reduced.matches) shake = Math.min(1, shake + shakeBy);
  }

  function update(dt, tanks, shells, mines) {
    time += dt;
    shake = Math.max(0, shake - dt * 2.8);
    const drag = Math.exp(-dt * 3.5);
    for (const p of particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.type === 'plane') continue;
      p.vx *= drag;
      p.vy *= drag;
    }
    particles = particles.filter(p => p.life > 0);
    for (const t of tracks) t.life -= dt;
    tracks = tracks.filter(t => t.life > 0).slice(-MAX_TRACKS);

    // Calls leave(object) each time it has travelled `gap`; a longer jump is a respawn, not travel.
    const follow = (objects, seen, gap, leave) => new Map(objects.map(o => {
      const prev = seen.get(o.id);
      const moved = prev ? Math.hypot(o.x - prev.x, o.y - prev.y) : 0;
      if (moved > gap && moved < 2) leave(o, prev);
      return [o.id, prev && moved <= gap ? prev : { x: o.x, y: o.y, body: o.body }];
    }));
    trackMotion(dt, [...tanks, ...mines]);
    if (hood) {
      tankPos = follow(tanks, tankPos, 0.12, skid);
      return;
    }
    tankPos = follow(tanks, tankPos, 0.16, t => tracks.push({ x: t.x, y: t.y, body: t.body, life: TRACK_LIFE }));
    shellPos = follow(shells, shellPos, 0.25, b => add('smoke', b.x, b.y, 0.4, 0.09, '#b9c2d6'));
  }

  // Tyres mark the road when the car travels across the direction it points.
  function skid(t, prev) {
    const travel = Math.atan2(t.y - prev.y, t.x - prev.x);
    if (Math.abs(Math.sin(travel - t.body)) < 0.34) return;
    tracks.push({ from: prev, to: { x: t.x, y: t.y, body: t.body }, life: TRACK_LIFE });
    const x = t.x - Math.cos(t.body) * 0.36, y = t.y - Math.sin(t.body) * 0.36;
    add('smoke', x, y, 0.5, 0.13, '#d9c8c0', rand(-0.4, 0.4), rand(-0.4, 0.4));
  }

  function trackMotion(dt, objects) {
    motion = new Map(objects.map(o => {
      const prev = motion.get(o.id) ?? { x: o.x, y: o.y, roll: 0, dir: 0 };
      const dx = o.x - prev.x, dy = o.y - prev.y, d = Math.hypot(dx, dy);
      return [o.id, { x: o.x, y: o.y, moving: d > 0.3 * dt, roll: prev.roll + d, dir: d > 0.002 ? Math.atan2(dy, dx) : prev.dir }];
    }));
  }

  function drawParticles() {
    for (const p of particles) {
      const t = p.life / p.max;
      ctx.fillStyle = ctx.strokeStyle = p.color;
      if (p.type === 'smoke') {
        ctx.globalAlpha = t * 0.6;
        dot(p.x, p.y, p.size * (2 - t));
      } else if (p.type === 'spark') {
        ctx.globalAlpha = t;
        ctx.lineWidth = p.size;
        line(p.x, p.y, p.x - p.vx * 0.05, p.y - p.vy * 0.05);
      } else if (p.type === 'ring') {
        ctx.globalAlpha = t;
        ctx.lineWidth = 0.02 + 0.14 * t;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - t * t * 0.85), 0, TAU);
        ctx.stroke();
      } else if (p.type === 'plane') {
        drawPlane(ctx, p.x, p.y, Math.atan2(p.vy, p.vx), p.size > 1);
      } else if (p.type === 'flash') {
        ctx.globalAlpha = t * 0.45;
        dot(p.x, p.y, p.size);
        ctx.globalAlpha = t;
        dot(p.x, p.y, p.size * 0.6);
      } else {
        ctx.globalAlpha = Math.min(1, t * 2);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.spin + p.life * 9);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  function dot(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  function line(x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function polygon(points) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  }

  // ---------- things on the ground ----------

  const ownerColor = (o, tanks) => COLORS[tanks.find(t => t.id === o.owner)?.kind]?.base ?? '#ffffff';

  // Blink phase is the integral of a rate that climbs as the fuse nears zero.
  function isLit({ fuse }) {
    const cycles = reduced.matches ? fuse : fuse + 5 * Math.log(Math.max(0, fuse) + 0.6);
    return Math.sin(cycles * TAU) > 0;
  }

  // ---------- overlay ----------

  function drawAim(tank, mouse) {
    if (!Number.isFinite(mouse?.x) || !Number.isFinite(mouse?.y)) return;
    if (tank) {
      const dx = mouse.x - tank.x, dy = mouse.y - tank.y, len = Math.hypot(dx, dy);
      ctx.fillStyle = COLORS[tank.kind].light;
      ctx.globalAlpha = 0.65;
      for (let d = 0.85; d < len - 0.35; d += 0.42) dot(tank.x + dx / len * d, tank.y + dy / len * d, 0.045);
      ctx.globalAlpha = 1;
    }
    ctx.lineCap = 'round';
    for (const [color, width] of [['rgba(5,7,16,.7)', 0.12], ['#ffffff', 0.05]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, 0.24, 0, TAU);
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(mouse.x + x * 0.17, mouse.y + y * 0.17);
        ctx.lineTo(mouse.x + x * 0.36, mouse.y + y * 0.36);
      }
      ctx.stroke();
    }
  }

  // Position and size are in tiles, but the font itself needs a size in pixels.
  function text(str, x, y, size, color, align, maxWidth) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, ox + x * s, oy + y * s);
    ctx.font = `700 ${Math.round(size * s)}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, 0, 0, maxWidth * s);
    ctx.restore();
  }

  function drawMarker(tank) {
    const y = tank.y - 0.6 - (reduced.matches ? 0 : Math.abs(Math.sin(time * 4)) * 0.15);
    const arrow = grow => polygon([[tank.x, y + grow], [tank.x - 0.22 - grow, y - 0.3 - grow], [tank.x + 0.22 + grow, y - 0.3 - grow]]);
    ctx.fillStyle = '#0b0e1a';
    arrow(0.08);
    ctx.fillStyle = COLORS[tank.kind].light;
    arrow(0);
    text('YOU', tank.x, y - 0.62, 0.45, '#ffffff', 'center', 3);
  }

  function drawHud({ round = 0, arenaName = '', scores = [] }, me) {
    const y = -0.95;
    ['p1', 'p2'].forEach((kind, i) => {
      const dir = i ? -1 : 1, x = i ? W : 0;
      const score = scores[i] ?? 0;
      text(i === me ? 'YOU' : 'RIVAL', x, y, 0.56, COLORS[kind].base, i ? 'right' : 'left', 2);
      for (let n = 0; n < WIN_SCORE; n++) {
        ctx.fillStyle = n < score ? COLORS[kind].base : skin.pip;
        dot(x + dir * (2.45 + n * 0.5), y, 0.17);
      }
      text(score, x + dir * (2.75 + WIN_SCORE * 0.5), y, 0.8, '#ffffff', 'center', 1);
    });
    text(`Round ${round + 1}  ·  ${arenaName}`, W / 2, y, 0.56, '#ffffff', 'center', 9);
  }

  // Hovers over the last hit, the centre of its circle, and turns to the next one.
  function drawHelicopters(impacts) {
    const hits = impacts.filter(i => i.power === 'helicopter');
    for (const owner of new Set(hits.map(i => i.owner))) {
      const own = hits.filter(i => i.owner === owner), next = own[0], last = own.at(-1);
      const angle = own.length > 1 ? Math.atan2(next.y - last.y, next.x - last.x) : 0;
      const away = Math.max(0, last.fuse - 2.6) * 7;
      drawHelicopter(ctx, last.x - away, last.y - away * 0.4, next.fuse < 0.07 ? next : null, angle, Math.min(1, last.fuse * 3), reduced.matches ? 0 : time);
    }
  }

  function drawHeldPower(tank, mouse) {
    const { radius, name } = POWERS[tank.power];
    if (Number.isFinite(mouse?.x) && Number.isFinite(mouse?.y)) {
      for (const p of strikePoints(tank.power, tank.aim, clampTarget(mouse))) drawTarget(ctx, { ...p, radius }, POWER_COLORS[tank.power], 0);
    }
    text(`SPACE  ·  ${name}`, W / 2, H + 0.62, 0.6, POWER_COLORS[tank.power], 'center', 12);
  }

  function drawBanner({ phase, phaseT = 1, round = 0, arenaName = '', scores = [], winner }, me) {
    const mine = scores[me] ?? 0, theirs = scores[1 - me] ?? 0;
    const won = winner === me;
    let title, sub, color = won ? skin.won : skin.lost;
    if (phase === 'intro') {
      [title, sub, color] = [`Round ${round + 1}`, `${arenaName}  ·  You are ${me ? 'mint' : 'orange'}`, skin.intro];
    } else if (phase === 'roundover') {
      title = won ? 'You win the round' : 'Round lost';
      sub = `You ${mine}  :  ${theirs} Rival`;
      if (winner === -1) [title, color] = ['Draw', skin.draw];
    } else if (phase === 'matchover') {
      title = won ? 'You win the match!' : 'Match lost';
      sub = `Final score  ${mine} : ${theirs}`;
    } else return;

    ctx.globalAlpha = Math.min(1, phaseT * 5, phase === 'intro' ? Math.max(0, (2.5 - phaseT) * 4) : 1);
    const y = H / 2;
    ctx.fillStyle = skin.band;
    ctx.fillRect(0, y - 1.45, W, 2.9);
    ctx.fillStyle = color;
    ctx.fillRect(0, y - 1.45, W, 0.06);
    ctx.fillRect(0, y + 1.39, W, 0.06);
    text(title, W / 2, y - 0.35, 1.35, color, 'center', W - 2);
    text(sub, W / 2, y + 0.75, 0.62, '#ffffff', 'center', W - 2);
    ctx.globalAlpha = 1;
  }

  // A car is longer than its collision circle; the building beside it hides the bumper, not the reverse.
  function coverBumpers(t, r, sx, sy) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const c of [Math.floor(t.x) - 1, Math.floor(t.x) + 1]) {
      if (c >= 0 && c < W) ctx.drawImage(walls, c * s, r * s, s, s, sx + c * s, sy + r * s - wallPx, s, s);
    }
    ctx.setTransform(s, 0, 0, s, sx, sy);
  }

  // ---------- frame ----------

  function draw(view, dt) {
    const { grid = [], tanks = [], shells = [], mines = [], drops = [], impacts = [], chasers = [], events = [], phase = '', phaseT = 0, round = 0 } = view;
    resize();
    hood = view.mode === 'hood';
    skin = hood ? HOOD_SKIN : FIELD_SKIN;
    const key = `${hood}|${round}|${grid.join('')}`;
    if (key !== staticKey) {
      buildStatic(grid, round);
      staticKey = key;
    }

    if (phase === 'intro' && (last.phase !== 'intro' || last.round !== round || last.hood !== hood)) {
      particles = [];
      tracks = [];
      tankPos.clear();
      shellPos.clear();
      shake = 0;
    }
    last = { phase, round, hood };
    const alive = tanks.filter(t => t.alive);
    for (const e of events) handleEvent(e, tanks);
    update(Math.min(dt || 0, 0.1), alive, shells, mines);

    // Winning the match in Iron Meadow ends in one blast, starting at the loser's tank.
    const nuked = !hood && phase === 'matchover' && tanks[1 - view.winner];
    if (nuked && !reduced.matches) shake = Math.max(shake, 1 - phaseT / 3);
    const jolt = () => Math.round(rand(-1, 1) * shake * shake * 0.14 * s);
    const sx = ox + jolt(), sy = oy + jolt();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(ground, 0, 0); // stays put under the shake, so no edge shows at the window border
    ctx.drawImage(ground, sx - ox, sy - oy);
    ctx.setTransform(s, 0, 0, s, sx, sy);
    if (hood) {
      drawSkids(ctx, tracks, TRACK_LIFE);
      tanks.forEach((t, i) => t.alive || drawWreck(ctx, t, i, time));
    } else {
      drawTreads(ctx, tracks, TRACK_LIFE);
      tanks.forEach((t, i) => t.alive || drawFieldWreck(ctx, t, i, reduced.matches ? 0 : time));
      for (const m of mines) drawFieldMine(ctx, m, isLit(m), ownerColor(m, tanks));
    }

    // Back to front: the wall row, then whatever stands in that row.
    const rowOf = o => Math.max(0, Math.min(H - 1, Math.floor(o.y)));
    const standing = alive.slice().sort((a, b) => a.y - b.y);
    for (let r = 0; r < H; r++) {
      const strip = r === H - 1 ? s + wallPx : s;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(walls, 0, r * s, W * s, strip, sx, sy + r * s - wallPx, W * s, strip);
      ctx.setTransform(s, 0, 0, s, sx, sy);
      for (const c of chasers) {
        if (rowOf(c) !== r) continue;
        (c.power === 'biker' ? drawBiker : drawPolice)(ctx, c, ownerColor(c, tanks), reduced.matches ? 0 : time);
        coverBumpers(c, r, sx, sy);
      }
      for (const t of standing) {
        if (rowOf(t) !== r) continue;
        if (hood) {
          if (t.boost > 0) drawNitro(ctx, t, reduced.matches ? 0 : time);
          drawHoodCar(ctx, t, tanks.indexOf(t), time, motion.get(t.id).moving);
          coverBumpers(t, r, sx, sy);
        } else drawFieldTank(ctx, t, tanks.indexOf(t), time, motion.get(t.id).moving);
      }
      for (const b of shells) {
        if (rowOf(b) !== r) continue;
        if (hood) drawTracer(ctx, b, ownerColor(b, tanks));
        else drawFieldShell(ctx, b, ownerColor(b, tanks));
      }
    }
    // Grenades start inside the thrower's car and pass through cars, so they go on top.
    if (hood) for (const m of mines) drawGrenade(ctx, m, motion.get(m.id), isLit(m), ownerColor(m, tanks));
    for (const d of drops) drawDrop(ctx, d, reduced.matches ? 0 : time);
    for (const t of alive) if (t.stun > 0) (hood ? drawCuffs : drawStun)(ctx, t, reduced.matches ? 0 : time);
    if (phase === 'play') {
      for (const i of impacts) drawTarget(ctx, i, POWER_COLORS[i.power], Math.max(0, Math.min(1, 1 - i.fuse / POWERS[i.power].delay)));
    }
    drawParticles();
    if (phase === 'play') drawHelicopters(impacts);
    if (nuked) drawNuke(ctx, phaseT, nuked, reduced.matches);

    ctx.setTransform(s, 0, 0, s, ox, oy); // the overlay does not shake
    const me = view.me === 1 ? 1 : 0;
    const own = tanks[me]?.alive ? tanks[me] : null;
    drawHud(view, me);
    drawBanner(view, me);
    if (own && phase === 'intro') drawMarker(own);
    if (own?.power && phase === 'play') drawHeldPower(own, view.mouse);
    drawAim(phase === 'intro' || phase === 'play' ? own : null, view.mouse);
  }

  resize();
  return { draw, toWorld };
}
