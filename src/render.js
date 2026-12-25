// Canvas drawing for Crater Crew. World units are tiles; the ground plane is not distorted.
import { W, H, BLAST_R, WIN_SCORE } from './sim.js';

const WALL_H = 0.24; // visible height of walls and pods, in tiles; more would hide a tank parked behind one
const MARGIN = { x: 0.9, top: 1.5, bottom: 1.1 }; // starry border, in tiles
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

// Seeded, so a rebuild after a pod breaks gives the same craters and facets.
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const ground = document.createElement('canvas'); // stars, floor, pits
  const walls = document.createElement('canvas'); // walls and pods, drawn in row strips
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  let s = 1, ox = 0, oy = 0, wallPx = 0; // device pixels
  let staticKey = '';
  let time = 0, shake = 0;
  let last = { phase: '', round: -1 };
  let particles = [], tracks = [], scorches = [];
  let tankPos = new Map(), shellPos = new Map();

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
    const cells = ch => {
      const found = [];
      for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (at(c, r) === ch) found.push([c, r]);
      return found;
    };
    // Rounds only the corners that stick out of a group of pits.
    const pitRadii = (c, r, radius) => {
      const [n, e, so, w] = [at(c, r - 1), at(c + 1, r), at(c, r + 1), at(c - 1, r)].map(v => v === 'o');
      return [n || w, n || e, so || e, so || w].map(joined => (joined ? 0 : radius));
    };

    ground.width = canvas.width;
    ground.height = canvas.height;
    const g = ground.getContext('2d');
    drawSpace(g, seeded(5));
    g.setTransform(s, 0, 0, s, ox, oy);
    drawPlateau(g);
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    drawRegolith(g, seeded(round * 977 + 13));

    // Light that the crystals throw on the ground, and pod shadows.
    g.fillStyle = '#1b7f9c';
    g.shadowColor = 'rgba(70,220,255,.75)';
    g.shadowBlur = s * 0.7;
    for (const [c, r] of cells('#')) g.fillRect(c, r, 1, 1);
    g.fillStyle = '#1c2233';
    g.shadowColor = 'rgba(0,0,0,.6)';
    g.shadowBlur = s * 0.25;
    for (const [c, r] of cells('x')) g.fillRect(c + 0.08, r + 0.1, 0.84, 0.86);
    g.shadowColor = 'transparent';

    g.fillStyle = '#7382a3';
    for (const [c, r] of cells('o')) {
      g.beginPath();
      g.roundRect(c - 0.05, r - 0.05, 1.1, 1.1, pitRadii(c, r, 0.31));
      g.fill();
    }
    for (const [c, r] of cells('o')) {
      g.beginPath();
      g.roundRect(c, r, 1, 1, pitRadii(c, r, 0.26));
      g.fillStyle = '#04050c';
      if (at(c, r - 1) !== 'o') { // far inner wall of the pit
        g.fillStyle = g.createLinearGradient(0, r, 0, r + 0.42);
        g.fillStyle.addColorStop(0, '#39435f');
        g.fillStyle.addColorStop(1, '#04050c');
      }
      g.fill();
    }
    g.restore();

    walls.width = W * s;
    walls.height = H * s + wallPx;
    const wctx = walls.getContext('2d');
    wctx.setTransform(s, 0, 0, s, 0, wallPx);
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const rng = seeded(r * 131 + c * 17 + 1);
        if (at(c, r) === '#') drawCrystal(wctx, c, r, rng, (dc, dr) => at(c + dc, r + dr) === '#');
        if (at(c, r) === 'x') drawPod(wctx, c, r, rng);
      }
    }
  }

  function drawSpace(g, rng) {
    const { width: w, height: h } = ground;
    const sky = g.createLinearGradient(0, 0, w, h);
    sky.addColorStop(0, '#0a0d1f');
    sky.addColorStop(0.5, '#05060f');
    sky.addColorStop(1, '#120b22');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) {
      g.globalAlpha = 0.25 + rng() * 0.75;
      g.fillStyle = ['#ffffff', '#bcd4ff', '#ffe3c2'][Math.floor(rng() * 3)];
      g.beginPath();
      g.arc(rng() * w, rng() * h, (0.5 + rng() ** 4 * 2) * s / 40, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  // The arena is a slab of moon with a raised rim, floating in space.
  function drawPlateau(g) {
    const cliff = g.createLinearGradient(0, H, 0, H + 0.95);
    cliff.addColorStop(0, '#2b3450');
    cliff.addColorStop(1, '#0b0e1c');
    const slab = (color, x, y, w, h, radii) => {
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(x, y, w, h, radii);
      g.fill();
    };
    slab(cliff, -0.38, H - 1, W + 0.76, 1.85, [0, 0, 0.6, 0.6]);
    slab('#7583a6', -0.38, -0.38, W + 0.76, H + 0.76, 0.45);
    slab('#56628a', -0.3, -0.27, W + 0.6, H + 0.6, 0.35);
    slab('#1d2438', -0.08, -0.08, W + 0.16, H + 0.16, 0);
  }

  function drawRegolith(g, rng) {
    const base = g.createRadialGradient(W * 0.4, H * 0.35, 1, W / 2, H / 2, W * 0.65);
    base.addColorStop(0, '#4d5a7a');
    base.addColorStop(1, '#343f5b');
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 26; i++) { // soft dust patches
      const x = rng() * W, y = rng() * H, r = 1.5 + rng() * 2.5;
      const tint = rng() < 0.5 ? '150,170,215' : '10,14,30';
      const dust = g.createRadialGradient(x, y, 0, x, y, r);
      dust.addColorStop(0, `rgba(${tint},.13)`);
      dust.addColorStop(1, `rgba(${tint},0)`);
      g.fillStyle = dust;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = rng() < 0.5 ? 'rgba(190,205,240,.13)' : 'rgba(8,12,26,.2)';
      g.fillRect(rng() * W, rng() * H, 0.04 + rng() * 0.05, 0.03 + rng() * 0.04);
    }
    for (let i = 0; i < 30; i++) {
      const x = rng() * W, y = rng() * H, r = 0.12 + rng() ** 3 * 0.75;
      const disc = (color, dx, dy, size) => {
        g.fillStyle = color;
        g.beginPath();
        g.arc(x + r * dx, y + r * dy, r * size, 0, TAU);
        g.fill();
      };
      disc('rgba(165,185,225,.2)', 0.06, 0.1, 1.12);
      disc('#36415d', 0, 0, 1);
      disc('rgba(120,138,178,.32)', 0.14, 0.2, 0.76);
    }
  }

  function drawCrystal(g, c, r, rng, same) {
    const h = wallPx / s, top = r - h;
    if (!same(0, 1)) { // front face: upright shards
      const cuts = [0, 0.2 + rng() * 0.2, 0.55 + rng() * 0.25, 1];
      ['#1c86a6', '#146a8a', '#1a7a9b'].forEach((tone, i) => {
        const face = g.createLinearGradient(0, r + 1 - h, 0, r + 1);
        face.addColorStop(0, tone);
        face.addColorStop(1, '#0a2f47');
        g.fillStyle = face;
        g.fillRect(c + cuts[i], r + 1 - h, cuts[i + 1] - cuts[i], h);
      });
    }
    // Top face: facets around an off-centre point.
    const px = c + 0.3 + rng() * 0.4, py = top + 0.3 + rng() * 0.4;
    const corners = [[c, top], [c + 1, top], [c + 1, top + 1], [c, top + 1]];
    g.fillStyle = '#2fa5c4';
    g.fillRect(c, top, 1, 1);
    ['#58d3ea', '#2fa5c4', '#2391b2', '#41bdd8'].forEach((tone, i) => {
      g.fillStyle = tone;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(...corners[i]);
      g.lineTo(...corners[(i + 1) % 4]);
      g.fill();
    });
    g.fillStyle = 'rgba(235,255,255,.5)';
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(px - 0.2, py - 0.05);
    g.lineTo(px - 0.03, py - 0.2);
    g.fill();
    // Bright outline only where the wall ends.
    g.strokeStyle = '#c4faff';
    g.lineWidth = 0.05;
    g.lineCap = 'square';
    g.beginPath();
    const x1 = c + 0.025, x2 = c + 0.975, y1 = top + 0.025, y2 = top + 0.975;
    if (!same(0, -1)) { g.moveTo(x1, y1); g.lineTo(x2, y1); }
    if (!same(0, 1)) { g.moveTo(x1, y2); g.lineTo(x2, y2); }
    if (!same(-1, 0)) { g.moveTo(x1, y1); g.lineTo(x1, y2); }
    if (!same(1, 0)) { g.moveTo(x2, y1); g.lineTo(x2, y2); }
    g.stroke();
  }

  // A pressurised supply canister: steel skirt, painted lid, round hatch, hot cracks.
  function drawPod(g, c, r, rng) {
    const h = wallPx / s, top = r - h + 0.05;
    const slab = (color, x, y, w, height, radius) => {
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(c + x, top + y, w, height, radius);
      g.fill();
    };
    slab('#3b4359', 0.06, 0.2, 0.88, 0.7 + h, 0.24);
    slab('#6f7a96', 0.06, 0.2, 0.88, 0.58 + h, 0.24);
    slab('#ffb13d', 0.22, 0.62 + h, 0.12, 0.09, 0.03);
    slab('#ffb13d', 0.66, 0.62 + h, 0.12, 0.09, 0.03);
    slab('#a8441a', 0.06, 0, 0.88, 0.9, 0.3);
    slab('#e8702f', 0.06, 0, 0.88, 0.84, 0.3);
    slab('#c2cbe0', 0.29, 0.21, 0.42, 0.42, 0.21);
    slab('#56607c', 0.34, 0.26, 0.32, 0.32, 0.16);
    // Cracks show that it can be broken.
    g.lineJoin = 'round';
    const start = rng() * TAU;
    for (let i = 0; i < 3; i++) {
      const a = start + i / 3 * TAU + rng() * 0.5;
      const at = (d, bend) => [c + 0.5 + Math.cos(a + bend) * d, top + 0.42 + Math.sin(a + bend) * d];
      g.beginPath();
      g.moveTo(...at(0.12, 0));
      g.lineTo(...at(0.22, 0.3));
      g.lineTo(...at(0.29, -0.1));
      g.lineTo(...at(0.4, 0.12));
      g.strokeStyle = '#5a1c08';
      g.lineWidth = 0.09;
      g.stroke();
      g.strokeStyle = '#ffe07a';
      g.lineWidth = 0.035;
      g.stroke();
    }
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
      flash(x, y, 0.1, 0.5, '#fff0b8');
      for (let i = 0; i < 5; i++) {
        const a = aim + rand(-0.4, 0.4), v = rand(1, 3);
        add('smoke', x, y, 0.35, 0.09, '#cfd6e6', Math.cos(a) * v, Math.sin(a) * v);
      }
    } else if (e.type === 'bounce') {
      flash(x, y, 0.1, 0.35, '#9ff4ff');
      burst('spark', 7, x, y, 5, 0.28, 0.05, '#b8f8ff');
    } else if (e.type === 'pop') {
      burst('spark', 5, x, y, 3.5, 0.25, 0.05, '#ffe2a0');
      burst('smoke', 4, x, y, 1, 0.4, 0.12, '#aab3c8');
    } else if (e.type === 'boom') {
      explode(x, y, BLAST_R, '#ffb347', 1);
    } else if (e.type === 'death') {
      const color = COLORS[e.kind]?.base ?? '#ffb347';
      explode(x, y, 1.1, color, 0.7);
      burst('chunk', 10, x, y, 5, 0.8, 0.15, color);
      scorches.push({ x, y, spin: Math.random() * TAU });
    } else if (e.type === 'break') {
      burst('chunk', 9, x, y, 4, 0.7, 0.16, '#e0763a');
      burst('smoke', 5, x, y, 1.2, 0.6, 0.2, '#8d93a6');
    } else if (e.type === 'mine') {
      add('ring', x, y, 0.35, 0.5, '#d5def5');
    }
  }

  function explode(x, y, radius, color, shakeBy) {
    flash(x, y, 0.16, radius * 1.1, '#fff3cf');
    add('ring', x, y, 0.4, radius, color);
    burst('smoke', 10, x, y, radius * 1.8, 0.9, radius * 0.24, '#5c6480');
    burst('smoke', 12, x, y, radius * 2, 0.45, radius * 0.2, '#ff8a2e');
    burst('smoke', 6, x, y, radius, 0.3, radius * 0.2, '#ffe59a');
    burst('spark', 12, x, y, radius * 5, 0.45, 0.06, '#ffd27a');
    if (!reduced.matches) shake = Math.min(1, shake + shakeBy);
  }

  function update(dt, tanks, shells) {
    time += dt;
    shake = Math.max(0, shake - dt * 2.8);
    const drag = Math.exp(-dt * 3.5);
    for (const p of particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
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
      if (moved > gap && moved < 2) leave(o);
      return [o.id, prev && moved <= gap ? prev : { x: o.x, y: o.y }];
    }));
    tankPos = follow(tanks, tankPos, 0.16, t => tracks.push({ x: t.x, y: t.y, body: t.body, life: TRACK_LIFE }));
    shellPos = follow(shells, shellPos, 0.25, b => add('smoke', b.x, b.y, 0.4, 0.09, '#b9c2d6'));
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

  function box(x, y, w, h, radius) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  }

  function polygon(points) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  }

  // ---------- things on the ground ----------

  function drawTracks() {
    ctx.strokeStyle = '#141a2b';
    ctx.lineWidth = 0.13;
    ctx.lineCap = 'butt';
    for (const t of tracks) {
      ctx.globalAlpha = 0.4 * Math.min(1, t.life / TRACK_LIFE * 1.3);
      const c = Math.cos(t.body), n = Math.sin(t.body);
      for (const side of [-0.28, 0.28]) {
        const x = t.x - n * side, y = t.y + c * side + 0.08;
        line(x - c * 0.05, y - n * 0.05, x + c * 0.05, y + n * 0.05);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawScorch({ x, y, spin }) {
    ctx.fillStyle = 'rgba(8,9,18,.5)';
    polygon(Array.from({ length: 18 }, (_, i) => {
      const a = spin + i / 18 * TAU, r = i % 2 ? 0.34 : 0.62 - (i % 3) * 0.08;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r];
    }));
    ctx.fillStyle = 'rgba(4,4,10,.6)';
    dot(x, y, 0.28);
  }

  const ownerColor = (o, tanks) => COLORS[tanks.find(t => t.id === o.owner)?.kind]?.base ?? '#ffffff';

  function drawMine(m, tanks) {
    // Blink phase is the integral of a rate that climbs as the fuse nears zero.
    const cycles = reduced.matches ? m.fuse : m.fuse + 5 * Math.log(Math.max(0, m.fuse) + 0.6);
    const lit = Math.sin(cycles * TAU) > 0;
    ctx.fillStyle = 'rgba(5,7,16,.5)';
    dot(m.x, m.y + 0.08, 0.32);
    ctx.fillStyle = '#1c2236';
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * TAU - Math.PI / 2;
      dot(m.x + Math.cos(a) * 0.24, m.y + Math.sin(a) * 0.24, 0.1);
    }
    ctx.fillStyle = ownerColor(m, tanks);
    dot(m.x, m.y, 0.24);
    ctx.fillStyle = '#20273d';
    dot(m.x, m.y, 0.17);
    if (lit) {
      ctx.fillStyle = 'rgba(255,74,74,.35)';
      dot(m.x, m.y, 0.4);
    }
    ctx.fillStyle = lit ? '#ff6b5e' : '#5b2630';
    dot(m.x, m.y, 0.1);
  }

  function drawShell(b, tanks) {
    const a = Math.atan2(b.vy, b.vx), ux = Math.cos(a), uy = Math.sin(a);
    ctx.fillStyle = 'rgba(5,7,16,.4)';
    dot(b.x, b.y + 0.2, 0.09);
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.2;
    ctx.globalAlpha = 0.65;
    ctx.strokeStyle = ownerColor(b, tanks);
    line(b.x, b.y, b.x - b.vx * 0.07, b.y - b.vy * 0.07);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#fffbe6';
    ctx.lineWidth = 0.17;
    line(b.x + ux * 0.05, b.y + uy * 0.05, b.x - ux * 0.09, b.y - uy * 0.09);
  }

  // ---------- tanks ----------
  // The turret sits exactly on (x, y), so the aim line and the cursor agree; the hull hangs below it.
  // P1 has a round hull, one stripe and a plain barrel. P2 has a wedge nose, two stripes and a muzzle brake.

  function drawTank(t) {
    const col = COLORS[t.kind];
    const p2 = t.kind === 'p2';
    const layer = (dy, angle, color, shape) => {
      ctx.save();
      ctx.translate(t.x, t.y + dy);
      ctx.rotate(angle);
      ctx.fillStyle = color;
      shape();
      ctx.restore();
    };
    const wheels = () => {
      for (const x of [-0.27, 0, 0.27]) for (const y of [-0.29, 0.29]) box(x - 0.115, y - 0.09, 0.23, 0.18, 0.07);
    };
    const hull = () => (p2
      ? polygon([[0.45, -0.1], [0.45, 0.1], [0.22, 0.27], [-0.34, 0.27], [-0.4, 0.2], [-0.4, -0.2], [-0.34, -0.27], [0.22, -0.27]])
      : box(-0.4, -0.26, 0.8, 0.52, 0.24));
    const stripes = () => (p2 ? [-0.2, 0.14] : [-0.045]).forEach(y => ctx.fillRect(-0.34, y, 0.56, p2 ? 0.06 : 0.09));
    const barrel = () => {
      box(0, -0.07, 0.56, 0.14, 0.04);
      if (p2) box(0.42, -0.12, 0.16, 0.24, 0.03);
    };

    ctx.fillStyle = 'rgba(5,7,16,.3)';
    dot(t.x + 0.05, t.y + 0.18, 0.48);
    dot(t.x + 0.05, t.y + 0.18, 0.4);
    layer(0.13, t.body, '#121725', wheels);
    layer(0.11, t.body, col.dark, hull);
    layer(0.03, t.body, col.base, hull);
    layer(0.03, t.body, col.light, stripes);
    layer(0.05, t.aim, '#10141f', barrel);
    layer(0, t.aim, '#d3daea', barrel);
    ctx.fillStyle = col.dark;
    dot(t.x, t.y + 0.04, 0.2);
    ctx.fillStyle = col.light;
    dot(t.x, t.y, 0.19);
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    dot(t.x - 0.06, t.y - 0.07, 0.05);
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
        ctx.fillStyle = n < score ? COLORS[kind].base : '#2c3553';
        dot(x + dir * (2.45 + n * 0.5), y, 0.17);
      }
      text(score, x + dir * (2.75 + WIN_SCORE * 0.5), y, 0.8, '#ffffff', 'center', 1);
    });
    text(`Round ${round + 1}  ·  ${arenaName}`, W / 2, y, 0.56, '#ffffff', 'center', 9);
  }

  function drawBanner({ phase, phaseT = 1, round = 0, arenaName = '', scores = [], winner }, me) {
    const mine = scores[me] ?? 0, theirs = scores[1 - me] ?? 0;
    const won = winner === me;
    let title, sub, color = won ? '#8df5c8' : '#ff7f86';
    if (phase === 'intro') {
      [title, sub, color] = [`Round ${round + 1}`, `${arenaName}  ·  You are ${me ? 'mint' : 'orange'}`, '#7fe3f5'];
    } else if (phase === 'roundover') {
      title = won ? 'You win the round' : 'Round lost';
      sub = `You ${mine}  :  ${theirs} Rival`;
      if (winner === -1) [title, color] = ['Draw', '#ffe28a'];
    } else if (phase === 'matchover') {
      title = won ? 'You win the match!' : 'Match lost';
      sub = `Final score  ${mine} : ${theirs}`;
    } else return;

    ctx.globalAlpha = Math.min(1, phaseT * 5, phase === 'intro' ? Math.max(0, (2.5 - phaseT) * 4) : 1);
    const y = H / 2;
    ctx.fillStyle = 'rgba(7,9,22,.74)';
    ctx.fillRect(0, y - 1.45, W, 2.9);
    ctx.fillStyle = color;
    ctx.fillRect(0, y - 1.45, W, 0.06);
    ctx.fillRect(0, y + 1.39, W, 0.06);
    text(title, W / 2, y - 0.35, 1.35, color, 'center', W - 2);
    text(sub, W / 2, y + 0.75, 0.62, '#ffffff', 'center', W - 2);
    ctx.globalAlpha = 1;
  }

  // ---------- frame ----------

  function draw(view, dt) {
    const { grid = [], tanks = [], shells = [], mines = [], events = [], phase = '', round = 0 } = view;
    resize();
    const key = `${round}|${grid.join('')}`;
    if (key !== staticKey) {
      buildStatic(grid, round);
      staticKey = key;
    }

    if (phase === 'intro' && (last.phase !== 'intro' || last.round !== round)) {
      particles = [];
      tracks = [];
      scorches = [];
      tankPos.clear();
      shellPos.clear();
      shake = 0;
    }
    last = { phase, round };
    const alive = tanks.filter(t => t.alive);
    for (const e of events) handleEvent(e, tanks);
    update(Math.min(dt || 0, 0.1), alive, shells);

    const jolt = () => Math.round(rand(-1, 1) * shake * shake * 0.14 * s);
    const sx = ox + jolt(), sy = oy + jolt();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(ground, 0, 0); // stays put under the shake, so no edge shows at the window border
    ctx.drawImage(ground, sx - ox, sy - oy);
    ctx.setTransform(s, 0, 0, s, sx, sy);
    drawTracks();
    scorches.forEach(drawScorch);
    for (const m of mines) drawMine(m, tanks);

    // Back to front: the wall row, then whatever stands in that row.
    const rowOf = o => Math.max(0, Math.min(H - 1, Math.floor(o.y)));
    const standing = alive.slice().sort((a, b) => a.y - b.y);
    for (let r = 0; r < H; r++) {
      const strip = r === H - 1 ? s + wallPx : s;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(walls, 0, r * s, W * s, strip, sx, sy + r * s - wallPx, W * s, strip);
      ctx.setTransform(s, 0, 0, s, sx, sy);
      for (const t of standing) if (rowOf(t) === r) drawTank(t);
      for (const b of shells) if (rowOf(b) === r) drawShell(b, tanks);
    }
    drawParticles();

    ctx.setTransform(s, 0, 0, s, ox, oy); // the overlay does not shake
    const me = view.me === 1 ? 1 : 0;
    const own = tanks[me]?.alive ? tanks[me] : null;
    drawHud(view, me);
    drawBanner(view, me);
    if (own && phase === 'intro') drawMarker(own);
    drawAim(phase === 'intro' || phase === 'play' ? own : null, view.mouse);
  }

  resize();
  return { draw, toWorld };
}
