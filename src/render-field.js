// Battlefield look: grass, dirt and field fortifications. render.js owns the camera, effects and HUD.
// The sun is in the upper left, so every shadow falls to the lower right.
import { W, H } from './sim.js';
import { seeded } from './render-hood.js';

const TAU = Math.PI * 2;
const TERRAIN_PX = 13; // terrain samples per tile; blades and stones on top are drawn at full resolution

export const FIELD_SKIN = {
  pip: '#4a5540', intro: '#f0e0a0', won: '#a9f2b4', lost: '#ff9a86', draw: '#ffe6b0', band: 'rgba(20,25,14,.84)',
  glint: '#fff0b8', spark: '#ffd98a', puff: '#b9ae98', debris: '#b98a52', dust: '#a8957a', smoke: '#55514a',
};

const clamp = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const pickFrom = (list, rng) => list[Math.floor(rng() * list.length)];

function dot(g, x, y, r, color) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}

function slab(g, x, y, w, h, radius, color) {
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, w, h, radius);
  g.fill();
}

function polygon(g, points, color) {
  g.fillStyle = color;
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.fill();
}

function stroke(g, points, color, width) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  for (const [x, y] of points) g.lineTo(x, y);
  g.stroke();
}

// Irregular round outline, for stones, holes and stains.
const blob = (x, y, r, rng, n = 9) => Array.from({ length: n }, (_, i) => {
  const a = i / n * TAU, d = r * (0.72 + rng() * 0.4);
  return [x + Math.cos(a) * d, y + Math.sin(a) * d];
});

// `ground` and `walls` are already scaled to tiles; `area` is the visible rectangle in tiles, `h` the wall height.
export function buildField({ ground, walls, at, round, area, h }) {
  const cells = ch => {
    const found = [];
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (at(c, r) === ch) found.push([c, r]);
    return found;
  };
  const solid = cells('#'), pits = cells('o'), crates = cells('x');
  const noise = makeNoise(round * 613 + 41);

  // Nothing on the ground depends on crates, so it does not move when they break.
  const dirtAt = drawTerrain(ground, area, seeded(round * 977 + 29), noise, solid, pits);
  drawPlants(ground, area, seeded(round * 331 + 7), noise, dirtAt);
  drawSurroundings(ground, area);
  ground.save();
  ground.beginPath();
  ground.rect(0, 0, W, H);
  ground.clip();
  drawCraters(ground, trace(pits), noise);
  drawShadows(ground, solid, crates);
  ground.restore();

  // Fronts, then crates, then tops: each may cover the one before it.
  const blocks = findBlocks(solid, at, round);
  for (const block of blocks) drawFronts(walls, block, h, at);
  for (const [c, r] of crates) drawCrate(walls, c, r, h);
  walls.save();
  walls.translate(0, -h);
  for (const block of blocks) drawTop(walls, block, at);
  walls.restore();
}

// ---------- shapes ----------

// '#' tiles that touch are one structure. Types take turns, so every arena shows a mix.
function findBlocks(cells, at, round) {
  const seen = new Set(), blocks = [];
  for (const start of cells) {
    if (seen.has(String(start))) continue;
    seen.add(String(start));
    const block = [start];
    for (const [c, r] of block) { // grows while it is walked
      for (const next of [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]]) {
        if (at(...next) !== '#' || seen.has(String(next))) continue;
        seen.add(String(next));
        block.push(next);
      }
    }
    const type = ['concrete', 'sandbags', 'bunker'][(blocks.length + round) % 3];
    blocks.push({ cells: block, type, loops: trace(block), seed: start[0] * 71 + start[1] * 389 + 3 });
  }
  return blocks;
}

// Clockwise outlines of a set of tiles, as corners with the direction before (`a`) and after (`b`) each.
function trace(cells) {
  const own = new Set(cells.map(String)), edges = new Map();
  for (const [c, r] of cells) {
    for (const [x, y, dx, dy] of [[c, r, 1, 0], [c + 1, r, 0, 1], [c + 1, r + 1, -1, 0], [c, r + 1, 0, -1]]) {
      if (own.has(`${c + dy},${r - dx}`)) continue;
      const key = `${x},${y}`;
      edges.set(key, [...(edges.get(key) ?? []), [dx, dy]]);
    }
  }
  const loops = [];
  while (edges.size) {
    let [x, y] = edges.keys().next().value.split(',').map(Number);
    let a = null;
    const loop = [], take = () => {
      const key = `${x},${y}`, options = edges.get(key);
      if (!options) return null;
      // Where two tiles meet only at a corner, turning right keeps them apart.
      const right = a ? options.findIndex(([dx, dy]) => dx === -a[1] && dy === a[0]) : 0;
      const [b] = options.splice(Math.max(0, right), 1);
      if (!options.length) edges.delete(key);
      return b;
    };
    for (let b = take(); b; b = take()) {
      loop.push({ x, y, a, b });
      [x, y, a] = [x + b[0], y + b[1], b];
    }
    loop[0].a = a;
    loops.push(loop.filter(p => String(p.a) !== String(p.b)));
  }
  return loops;
}

const inset = (loop, k) => loop.map(({ x, y, a, b }) => [x - (a[1] + b[1]) * k, y + (a[0] + b[0]) * k]);

// Rounds the corners of an outline and lets noise push it in and out.
function organic(points, noise, wobble) {
  let out = points.flatMap(([x, y], i) => {
    const [x2, y2] = points[(i + 1) % points.length];
    const n = Math.max(1, Math.round(Math.hypot(x2 - x, y2 - y) / 0.55));
    return Array.from({ length: n }, (_, k) => [x + (x2 - x) * k / n, y + (y2 - y) * k / n]);
  });
  for (let pass = 0; pass < 3; pass++) {
    out = out.flatMap(([x, y], i) => {
      const [x2, y2] = out[(i + 1) % out.length];
      return [[x * 0.75 + x2 * 0.25, y * 0.75 + y2 * 0.25], [x * 0.25 + x2 * 0.75, y * 0.25 + y2 * 0.75]];
    });
  }
  return out.map(([x, y]) => [x + (noise(x * 2.3, y * 2.3) - 0.5) * wobble, y + (noise(x * 2.3 + 40, y * 2.3) - 0.5) * wobble]);
}

function fillLoops(g, loops, color) {
  g.fillStyle = color;
  g.beginPath();
  for (const loop of loops) {
    loop.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  }
  g.fill();
}

// ---------- ground ----------

function makeNoise(seed) {
  const rng = seeded(seed), grid = Float32Array.from({ length: 4096 }, rng);
  return (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    let u = x - x0, v = y - y0;
    u *= u * (3 - 2 * u);
    v *= v * (3 - 2 * v);
    const i = x0 & 63, i2 = (x0 + 1) & 63, j = (y0 & 63) << 6, j2 = ((y0 + 1) & 63) << 6;
    const top = grid[i + j] + (grid[i2 + j] - grid[i + j]) * u;
    return top + (grid[i + j2] + (grid[i2 + j2] - grid[i + j2]) * u - top) * v;
  };
}

// A small height map, coloured by how worn the ground is and lit from the upper left.
function drawTerrain(g, area, rng, noise, solid, pits) {
  const R = TERRAIN_PX, w = Math.ceil(area.w * R), h = Math.ceil(area.h * R);
  const wear = new Float32Array(w * h), height = new Float32Array(w * h);
  const stamp = (x, y, reach, visit) => {
    const i1 = Math.max(0, Math.floor((x - reach - area.x) * R)), i2 = Math.min(w, Math.ceil((x + reach - area.x) * R));
    const j1 = Math.max(0, Math.floor((y - reach - area.y) * R)), j2 = Math.min(h, Math.ceil((y + reach - area.y) * R));
    for (let j = j1; j < j2; j++) for (let i = i1; i < i2; i++) visit(j * w + i, i / R + area.x - x, j / R + area.y - y);
  };
  for (const [list, reach, force] of [[solid, 0.55, 0.5], [pits, 0.85, 0.95]]) {
    for (const [c, r] of list) {
      stamp(c + 0.5, r + 0.5, 0.5 + reach, (k, dx, dy) => {
        const d = Math.hypot(Math.max(0, Math.abs(dx) - 0.5), Math.max(0, Math.abs(dy) - 0.5));
        wear[k] = Math.max(wear[k], force * (1 - d / reach));
      });
    }
  }
  for (let n = 0; n < 7; n++) { // old, dry shell scars
    const size = 0.28 + rng() * 0.32;
    stamp(1 + rng() * (W - 2), 1 + rng() * (H - 2), size * 2, (k, dx, dy) => {
      const d = Math.hypot(dx, dy) / size;
      wear[k] = Math.max(wear[k], 1.15 - d * 0.55);
      height[k] += d < 1 ? (d * d - 1) * 0.34 + 0.1 : Math.max(0, 0.1 * (2 - d));
    });
  }

  // One track runs across the arena and one runs down it.
  const curve = (length, base) => {
    const [p, q, k] = [rng() * TAU, rng() * TAU, 0.8 + rng() * 0.8];
    return Float32Array.from({ length }, (_, i) => base + Math.sin(i / R * 0.23 + p) * k + Math.sin(i / R * 0.61 + q) * 0.35);
  };
  const across = curve(w, H * (0.3 + rng() * 0.4)), down = curve(h, W * (0.25 + rng() * 0.5));

  const image = new ImageData(w, h), px = image.data;
  for (let j = 0, k = 0; j < h; j++) {
    const y = area.y + j / R;
    for (let i = 0; i < w; i++, k++) {
      const x = area.x + i / R;
      const broad = noise(x * 0.32, y * 0.32), mid = noise(x * 1.05 + 9, y * 1.05), fine = noise(x * 3.4, y * 3.4 + 5), grain = noise(x * 9, y * 9);
      const d1 = Math.abs(y - across[i]), d2 = Math.abs(x - down[j]);
      const track = Math.max(0, 1 - Math.min(d1, d2) / 1.15);
      const rough = (broad - 0.5) * 1.15 + (mid - 0.5) * 0.7 + (fine - 0.5) * 0.4;
      let dirt = clamp((track * 0.78 + wear[k] + rough - 0.36) * 3.2);
      dirt *= dirt * (3 - 2 * dirt);
      wear[k] = dirt;
      const rut = Math.max(0, 1 - Math.abs(d1 - 0.3) / 0.11, 1 - Math.abs(d2 - 0.3) / 0.11);
      height[k] += (1 - dirt) * 0.16 + mid * 0.22 + fine * 0.16 + grain * 0.09 - rut * (0.05 + broad * 0.12);

      const slope = i && j ? (height[k] - height[k - w - 1]) * 190 : 0;
      const tone = (broad * 0.45 + mid * 0.35 + fine * 0.2 - 0.5) * 2;
      const mud = clamp((0.44 - noise(x * 0.7 + 21, y * 0.7)) * 5) * 0.8 + rut * 0.25;
      const light = slope + (grain - 0.5) * 13;
      const lawn = 1 - dirt; // written out, because an array per sample costs more than the noise
      px[k * 4] = (92 + tone * 25) * lawn + (138 - mud * 40 + tone * 14) * dirt + light;
      px[k * 4 + 1] = (104 + tone * 23) * lawn + (114 - mud * 36 + tone * 12) * dirt + light;
      px[k * 4 + 2] = (58 + tone * 12) * lawn + (82 - mud * 28 + tone * 8) * dirt + light;
      px[k * 4 + 3] = 255;
    }
  }
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  small.getContext('2d').putImageData(image, 0, 0);
  g.imageSmoothingQuality = 'high';
  g.drawImage(small, area.x, area.y, w / R, h / R);
  return (x, y) => wear[clampInt((y - area.y) * R, h) * w + clampInt((x - area.x) * R, w)];
}

const clampInt = (v, size) => Math.max(0, Math.min(size - 1, Math.floor(v)));

function drawPlants(g, area, rng, noise, dirtAt) {
  const spot = () => [area.x + rng() * area.w, area.y + rng() * area.h];
  const count = density => Math.round(area.w * area.h * density);
  // Single blades come from a strip of 12 small patches: stamping those is far faster than stroking thousands of lines.
  const size = 0.6, cell = Math.ceil(g.getTransform().a * size);
  const strip = document.createElement('canvas');
  strip.width = cell * 12;
  strip.height = cell;
  const b = strip.getContext('2d');
  b.scale(cell / size, cell / size);
  b.lineCap = g.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 8; n++) {
      const x = i * size + 0.08 + rng() * 0.44, y = 0.17 + rng() * 0.4;
      stroke(b, [[x, y], [x + (rng() - 0.5) * 0.1, y - 0.06 - rng() * 0.08]], ['rgba(48,58,26,.42)', 'rgba(150,158,92,.36)', 'rgba(116,128,66,.5)'][n % 3], 0.026);
    }
  }
  for (let y = area.y; y < area.y + area.h; y += 0.5) {
    for (let x = area.x; x < area.x + area.w; x += 0.5) {
      const px = x + (rng() - 0.5) * 0.3, py = y + (rng() - 0.5) * 0.3, i = Math.floor(rng() * 12);
      if (dirtAt(px + 0.3, py + 0.35) < 0.35) g.drawImage(strip, i * cell, 0, cell, cell, px, py, size, size);
    }
  }
  for (let i = count(0.9); i > 0; i--) { // tufts, thickest where the grass is lush
    const [x, y] = spot(), size = 0.1 + rng() * 0.1;
    if (dirtAt(x, y) > 0.6 || noise(x * 0.6, y * 0.6 + 30) < 0.42) continue;
    slab(g, x - size * 0.7, y - size * 0.2, size * 1.8, size * 0.6, size * 0.3, 'rgba(32,38,18,.28)');
    for (const [color, lean] of [['#4d5a2d', 0], ['#7e8949', -0.02]]) {
      g.strokeStyle = color;
      g.lineWidth = 0.03;
      g.beginPath();
      for (let n = -2; n <= 2; n++) {
        g.moveTo(x + n * size * 0.16 + lean, y);
        g.lineTo(x + n * size * 0.42 + lean, y - size * (1.3 - Math.abs(n) * 0.25));
      }
      g.stroke();
    }
  }
  for (let i = count(1.6); i > 0; i--) { // pebbles
    const [x, y] = spot(), size = 0.018 + rng() ** 3 * 0.05;
    if (dirtAt(x, y) < 0.5) continue;
    dot(g, x + size * 0.5, y + size * 0.5, size, 'rgba(40,28,16,.4)');
    dot(g, x, y, size, pickFrom(['#a99a80', '#8d806a', '#b8aa90'], rng));
  }
  for (let i = count(0.07); i > 0; i--) { // flowers in small patches
    const [x, y] = spot(), color = pickFrom(['#d9c866', '#b7a3c9', '#d8d2b4'], rng);
    for (let n = 0; n < 6; n++) {
      const fx = x + (rng() - 0.5) * 0.8, fy = y + (rng() - 0.5) * 0.6;
      if (dirtAt(fx, fy) < 0.3) dot(g, fx, fy, 0.026, color);
    }
  }
}

// Flooded shell craters: thrown-up mud, a wet bank, then water.
function drawCraters(g, loops, noise) {
  if (!loops.length) return;
  const ring = (k, wobble = 0.22) => loops.map(loop => organic(inset(loop, k), noise, wobble));
  const shifted = (rings, d) => rings.map(points => points.map(([x, y]) => [x + d, y + d]));
  const rim = ring(-0.14), water = ring(0.1);
  fillLoops(g, shifted(rim, 0.08), 'rgba(35,24,12,.4)');
  fillLoops(g, rim, '#a1865f');
  fillLoops(g, shifted(rim, 0.04), '#826947');
  fillLoops(g, ring(-0.03), '#5a452c');
  fillLoops(g, ring(0.04, 0.3), '#3d2e1c');
  g.save();
  g.beginPath();
  for (const points of water) {
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  }
  g.clip();
  fillLoops(g, water, '#20271f'); // in the shade of the near bank
  fillLoops(g, shifted(water, 0.08), '#5d5b41'); // silt in the shallows, darker where it is deep
  fillLoops(g, shifted(ring(0.17, 0.4), 0.05), '#4d5a4c');
  fillLoops(g, shifted(ring(0.27, 0.5), 0.04), '#3f5454');
  g.lineCap = 'round';
  for (const points of ring(0.36, 0.7)) { // broken glints of sky
    for (let i = 0; i + 5 < points.length; i += 13) stroke(g, points.slice(i, i + 5), 'rgba(190,214,208,.4)', 0.03);
  }
  g.restore();
  g.lineJoin = 'round';
  for (const points of water) stroke(g, [...points, points[0]], 'rgba(196,190,150,.35)', 0.025); // wet edge
  const rng = seeded(77);
  for (const points of rim) { // clods of earth
    for (let i = 0; i < points.length; i += 7) {
      const [x, y] = points[i], size = 0.03 + rng() * 0.05;
      dot(g, x + size * 0.5, y + size * 0.5, size, 'rgba(35,24,12,.45)');
      dot(g, x, y, size, '#8d7350');
    }
  }
}

function drawShadows(g, solid, crates) {
  for (const reach of [1, 0.8]) { // two passes make a soft end
    g.fillStyle = 'rgba(22,24,12,.27)';
    g.beginPath(); // one path, so overlaps do not get darker
    const cast = (x, y, w, h, d) => {
      const dx = d * reach, dy = d * 0.7 * reach;
      g.moveTo(x, y);
      g.lineTo(x + w, y);
      g.lineTo(x + w + dx, y + dy);
      g.lineTo(x + w + dx, y + h + dy);
      g.lineTo(x + dx, y + h + dy);
      g.lineTo(x, y + h);
      g.closePath();
    };
    for (const [c, r] of solid) cast(c, r, 1, 1, 0.42);
    for (const [c, r] of crates) cast(c + 0.06, r + 0.08, 0.88, 0.88, 0.32);
    cast(-1, -1, W + 2, 1, 0.24);
    cast(-1, -1, 1, H + 2, 0.24);
    g.fill();
  }
}

// ---------- outside the arena ----------

function drawSurroundings(g, area) {
  const rng = seeded(8), right = area.x + area.w, bottom = area.y + area.h;
  g.save();
  g.beginPath();
  g.rect(area.x, area.y, area.w, area.h);
  g.rect(0, 0, W, H);
  g.clip('evenodd');
  g.fillStyle = 'rgba(24,32,16,.42)';
  g.fillRect(area.x, area.y, area.w, area.h);

  const trench = []; // zigzags down the right side
  for (let y = area.y - 1, i = 0; y < bottom + 2; y += 1.7, i++) trench.push([W + (i % 2 ? 2.75 : 2.05), y], [W + (i % 2 ? 2.75 : 2.05), y + 1.1]);
  g.lineJoin = 'round';
  stroke(g, trench, '#5d4c33', 1.25);
  stroke(g, trench, '#7a6545', 1.02);
  stroke(g, trench, '#2a2015', 0.72);
  g.setLineDash([0.07, 0.1]);
  g.lineCap = 'butt';
  stroke(g, trench.map(([x, y]) => [x + 0.06, y + 0.06]), '#6a573b', 0.36); // duckboards
  g.setLineDash([]);

  const plants = [];
  for (let y = area.y - 0.5; y < bottom + 1; y += 1.05) {
    for (let x = area.x - 0.5; x < right + 1; x += 1.15) {
      const px = x + (rng() - 0.5) * 0.7, py = y + (rng() - 0.5) * 0.6, size = 0.62 + rng() * 0.4, conifer = rng() < 0.35;
      const gap = Math.max(-px, px - W, -py, py - H) - size;
      if (gap < 0.75 || Math.abs(px - W - 2.4) < 1.35 + size * 0.4) continue;
      plants.push([px, py, size, conifer]);
    }
  }
  for (let i = 0; i < 26; i++) { // bushes in the gap between the fence and the trees
    const side = i % 3, along = rng();
    plants.push([side === 0 ? -0.85 - rng() * 0.4 : side === 1 ? W + 0.9 + rng() * 0.2 : along * W, side === 2 ? H + 0.85 + rng() * 0.3 : along * H, 0.2 + rng() * 0.16, false]);
  }
  for (const plant of plants.sort((a, b) => a[1] - b[1])) drawTree(g, ...plant, rng);

  const fence = (x, y, dx, dy, n) => {
    for (const lift of [0.05, 0.17]) stroke(g, [[x, y - lift], [x + dx * n, y + dy * n - lift]], 'rgba(178,180,164,.5)', 0.022);
    for (let i = 0; i <= n; i++) {
      const px = x + dx * i, py = y + dy * i;
      stroke(g, [[px, py], [px + 0.2, py + 0.14]], 'rgba(12,14,6,.45)', 0.08);
      slab(g, px - 0.045, py - 0.28, 0.09, 0.32, 0.03, '#6f5a3d');
      slab(g, px - 0.045, py - 0.28, 0.045, 0.32, 0.03, '#a18a63');
    }
  };
  fence(-0.68, -0.2, 0, 1.55, 10);
  fence(W + 0.68, -0.2, 0, 1.55, 10);
  fence(-0.68, H + 0.78, 1.946, 0, 12);

  const hud = g.createLinearGradient(0, -1.7, 0, 0); // calm, dark strip behind the score
  hud.addColorStop(0, 'rgba(13,18,10,.86)');
  hud.addColorStop(0.72, 'rgba(13,18,10,.82)');
  hud.addColorStop(1, 'rgba(13,18,10,0)');
  g.fillStyle = hud;
  g.fillRect(area.x, area.y, area.w, -area.y);

  // A low row of sandbags holds everything in.
  slab(g, -0.42, -0.42, W + 0.9, H + 0.92, 0.1, 'rgba(14,14,6,.5)');
  slab(g, -0.37, -0.37, W + 0.74, H + 0.74, 0.12, '#4b3e28');
  layBags(g, trace([[0, 0]]).map(([a, b, c, d]) => [ // the arena itself, pushed out by one bag
    { ...a, x: -0.35, y: -0.35 }, { ...b, x: W + 0.35, y: -0.35 }, { ...c, x: W + 0.35, y: H + 0.35 }, { ...d, x: -0.35, y: H + 0.35 },
  ]), rng, DULL_BAGS);
  g.restore();
}

function drawTree(g, x, y, size, conifer, rng) {
  dot(g, x + size * 0.35, y + size * 0.28, size, 'rgba(8,12,4,.4)');
  if (conifer) {
    const turn = rng() * TAU;
    ['#1f2f1c', '#2b4025', '#3a5230', '#4c653b'].forEach((color, i) => {
      const reach = size * (1 - i * 0.24), shift = i * size * 0.05;
      polygon(g, Array.from({ length: 22 }, (_, n) => {
        const a = turn + i * 0.4 + n / 22 * TAU, d = reach * (n % 2 ? 0.7 : 1);
        return [x - shift + Math.cos(a) * d, y - shift + Math.sin(a) * d];
      }), color);
    });
    return;
  }
  const hue = pickFrom([['#2b3719', '#3c4b23', '#50602e', '#66763b'], ['#2f3a1e', '#435028', '#586634', '#707c44'], ['#263520', '#364a2b', '#496038', '#5c7345']], rng);
  hue.forEach((color, i) => { // each lighter layer is smaller and nearer to the sun
    g.fillStyle = color;
    g.beginPath();
    for (let n = 0; n < 9 - i; n++) {
      const a = rng() * TAU, d = size * (0.62 - i * 0.14) * Math.sqrt(rng() * 0.6 + 0.4), r = size * (0.42 - i * 0.085);
      const cx = x - i * size * 0.09 + Math.cos(a) * d, cy = y - i * size * 0.09 + Math.sin(a) * d;
      g.moveTo(cx + r, cy);
      g.arc(cx, cy, r, 0, TAU);
    }
    g.fill();
  });
}

// ---------- '#' structures ----------

const BAGS = ['#cbb68a', '#bfa97c', '#d3c096', '#b8a47d'];
const DULL_BAGS = ['#8d8260', '#847a5b', '#968a66', '#7c7355'];

function drawBag(g, x, y, length, width, angle, color) {
  for (const [shift, grow, tint] of [[0.018, 0.02, '#4b3c24'], [0, 0, '#8e7b56'], [-0.016, -0.045, color]]) {
    g.save();
    g.translate(x + shift, y + shift);
    g.rotate(angle);
    slab(g, -(length + grow) / 2, -(width + grow) / 2, length + grow, width + grow, (width + grow) * 0.42, tint);
    g.restore();
  }
}

// One course along the inside of every edge. At outer corners each side stops short, so the next one covers the corner.
function layBags(g, loops, rng, colors) {
  const wide = 0.34;
  for (const loop of loops) {
    loop.forEach(({ x, y, b: [dx, dy] }, i) => {
      const next = loop[(i + 1) % loop.length];
      const convex = next.b[0] === -dy && next.b[1] === dx;
      const length = Math.abs(next.x - x) + Math.abs(next.y - y) + (convex ? -wide : wide);
      const n = Math.max(1, Math.round(length / 0.46)), step = length / n;
      for (let k = 0; k < n; k++) {
        const along = (k + 0.5) * step;
        drawBag(g, x + dx * along - dy * wide / 2, y + dy * along + dx * wide / 2, step - 0.02, wide - 0.03,
          Math.atan2(dy, dx) + (rng() - 0.5) * 0.09, pickFrom(colors, rng));
      }
    });
  }
}

function drawFronts(g, { cells, type, seed }, h, at) {
  const rng = seeded(seed + 1);
  for (const [c, r] of cells) {
    if (at(c, r + 1) === '#') continue;
    const top = r + 1 - h;
    if (type === 'sandbags') {
      g.fillStyle = '#4b3c24';
      g.fillRect(c, top, 1, h);
      for (let row = 0; row < 2; row++) {
        for (let x = 0; x < 1; x += 0.5) {
          const from = row ? x : Math.max(0, x - 0.25), to = row ? x + 0.5 : x + 0.25;
          slab(g, c + from + 0.01, top + row * h / 2 + 0.005, to - from - 0.02, h / 2 - 0.015, 0.05, row ? '#8b7850' : '#a08b61');
        }
        if (!row) slab(g, c + 0.76, top + 0.005, 0.23, h / 2 - 0.015, 0.05, '#a08b61');
      }
    } else {
      const face = g.createLinearGradient(0, top, 0, r + 1);
      face.addColorStop(0, type === 'bunker' ? '#7d7a6b' : '#8f8c7e');
      face.addColorStop(1, type === 'bunker' ? '#4f4c40' : '#5f5c50');
      g.fillStyle = face;
      g.fillRect(c, top, 1, h);
      if (type === 'bunker' && (c + seed) % 2) slab(g, c + 0.2, top + 0.06, 0.6, 0.085, 0.02, '#15160f'); // firing slit
      for (let i = 0; i < 3; i++) { // rain streaks
        g.fillStyle = 'rgba(40,38,24,.22)';
        g.fillRect(c + rng() * 0.94, top, 0.03 + rng() * 0.03, h * (0.4 + rng() * 0.6));
      }
    }
    g.fillStyle = 'rgba(18,16,8,.55)';
    g.fillRect(c, r + 0.96, 1, 0.04);
  }
}

function drawTop(g, { cells, type, loops, seed }, at) {
  const rng = seeded(seed), same = (c, r) => at(c, r) === '#';
  g.save();
  g.beginPath();
  for (const [c, r] of cells) g.rect(c, r, 1, 1);
  g.clip();
  if (type === 'sandbags') drawSandbagTop(g, cells, loops, same, rng);
  else drawConcreteTop(g, cells, loops, same, rng, type === 'bunker');
  g.restore();
}

function drawSandbagTop(g, cells, loops, same, rng) {
  g.fillStyle = '#5d4c2f';
  for (const [c, r] of cells) g.fillRect(c, r, 1, 1);
  layBags(g, loops, rng, BAGS);
  for (const [c, r] of cells) { // a raised course down the middle
    const flat = same(c - 1, r) || same(c + 1, r) || !same(c, r - 1) && !same(c, r + 1);
    for (const k of [0.26, 0.74]) {
      drawBag(g, c + (flat ? k : 0.5), r + (flat ? 0.5 : k), 0.49, 0.35, (flat ? 0 : TAU / 4) + (rng() - 0.5) * 0.12, pickFrom(['#ddcba1', '#d5c297', '#cdb98d'], rng));
    }
    if (same(c + 1, r) && same(c, r + 1) && same(c + 1, r + 1)) { // where four tiles meet
      for (const side of [-0.16, 0.16]) drawBag(g, c + 1, r + 1 + side, 0.5, 0.32, 0, '#c9b588');
    }
    if (flat) for (const side of [-1, 1]) if (same(c, r + side)) drawBag(g, c + 0.5, r + 0.5 + side * 0.33, 0.31, 0.32, 0, '#c9b588');
  }
}

// Bevelled edges, mitred at the corners, around a flat top. A bunker has a sunken, broken roof instead.
function drawConcreteTop(g, cells, loops, same, rng, bunker) {
  const depth = bunker ? 0.13 : 0.2;
  g.fillStyle = bunker ? '#8a8878' : '#b9b5a5';
  for (const [c, r] of cells) g.fillRect(c, r, 1, 1);
  for (const [c, r] of cells) {
    for (let i = 0; i < 2; i++) polygon(g, blob(c + rng(), r + rng(), 0.12 + rng() * 0.2, rng), pickFrom(['rgba(84,88,58,.2)', 'rgba(225,220,200,.2)', 'rgba(60,56,44,.15)'], rng));
    for (let i = 0; i < 14; i++) {
      g.fillStyle = rng() < 0.5 ? 'rgba(50,48,36,.28)' : 'rgba(240,236,220,.3)';
      g.fillRect(c + rng(), r + rng(), 0.03, 0.03);
    }
  }
  if (bunker) drawRuin(g, cells, rng);
  for (const loop of loops) {
    const outer = inset(loop, 0), inner = inset(loop, depth);
    if (bunker) { // the parapet throws a shadow on the roof
      g.save();
      g.translate(0.07, 0.07);
      for (let i = 0; i < loop.length; i++) {
        const n = (i + 1) % loop.length, [dx, dy] = loop[i].b;
        if (dx > 0 || dy < 0) polygon(g, [outer[i], outer[n], inner[n], inner[i]], 'rgba(28,28,16,.4)');
      }
      g.restore();
    }
    for (let i = 0; i < loop.length; i++) {
      const n = (i + 1) % loop.length, [dx, dy] = loop[i].b;
      const tone = dx > 0 ? '#e2decf' : dy < 0 ? '#d3cebd' : dx < 0 ? '#9a9686' : '#8c8878';
      polygon(g, [outer[i], outer[n], inner[n], inner[i]], tone);
    }
  }
  g.lineCap = 'butt';
  for (const [c, r] of cells) { // casting joints, not at every tile
    for (const [dc, dr] of [[1, 0], [0, 1]]) {
      if (!same(c + dc, r + dr) || rng() < 0.4) continue;
      const joint = d => (dc ? [[c + 0.94 + d, r], [c + 0.94 + d, r + 1]] : [[c, r + 0.94 + d], [c + 1, r + 0.94 + d]]);
      stroke(g, joint(0), 'rgba(52,50,38,.75)', 0.035);
      stroke(g, joint(0.03), 'rgba(245,240,225,.5)', 0.02);
    }
    if (rng() < 0.45) { // crack
      let x = c + 0.25 + rng() * 0.5, y = r + 0.1;
      const points = [[x, y]];
      for (let i = 0; i < 4; i++) points.push([x += (rng() - 0.5) * 0.24, y += 0.1 + rng() * 0.08]);
      stroke(g, points, 'rgba(56,53,40,.6)', 0.025);
    }
    if (!bunker && rng() < 0.6) { // lifting eye
      dot(g, c + 0.5, r + 0.5, 0.075, '#6f6c5e');
      dot(g, c + 0.51, r + 0.51, 0.045, '#35332a');
    }
  }
}

function drawRuin(g, cells, rng) {
  cells.forEach(([c, r], i) => {
    const x = c + 0.5, y = r + 0.5;
    if (i % 3 === 0) { // shell hole with bent reinforcement and rubble
      const hole = blob(x, y, 0.33, rng, 11);
      polygon(g, hole.map(([a, b]) => [a - 0.03, b - 0.03]), '#5c5a4c');
      polygon(g, hole.map(([a, b]) => [a + 0.025, b + 0.025]), '#c9c5b4');
      polygon(g, hole, '#1b1b14');
      for (let n = 0; n < 5; n++) polygon(g, blob(x + 0.08 + (rng() - 0.5) * 0.28, y + 0.08 + (rng() - 0.5) * 0.28, 0.05 + rng() * 0.04, rng, 5), pickFrom(['#6d6a5b', '#858271', '#4c4a3e'], rng));
      for (let n = -1; n <= 1; n++) stroke(g, [[x + n * 0.13, y - 0.32], [x + n * 0.13 + 0.03, y - 0.1 + rng() * 0.12]], '#8a5a3c', 0.022);
    } else if (rng() < 0.4) { // steel hatch
      slab(g, x - 0.17, y - 0.15, 0.4, 0.38, 0.05, 'rgba(28,28,16,.45)');
      slab(g, x - 0.2, y - 0.19, 0.4, 0.38, 0.05, '#5f6a5a');
      slab(g, x - 0.17, y - 0.16, 0.34, 0.32, 0.04, '#76816e');
      slab(g, x - 0.07, y - 0.02, 0.14, 0.04, 0.02, '#39412f');
    } else if (rng() < 0.6) { // air pipe
      dot(g, x + 0.05, y + 0.05, 0.14, 'rgba(28,28,16,.45)');
      dot(g, x, y, 0.13, '#a5a290');
      dot(g, x, y, 0.08, '#2c2c22');
    }
  });
}

// ---------- 'x' crates ----------

// Loose boards, dark gaps and one split plank: nothing else solid is made of wood.
function drawCrate(g, c, r, h) {
  const rng = seeded(r * 131 + c * 17 + 1), steel = rng() < 0.4;
  const x = c + 0.06, y = r - h + 0.07, size = 0.88;
  slab(g, x, y + size - 0.1, size, h + 0.06, 0.03, '#2f1f10');
  for (let i = 0; i < 4; i++) slab(g, x + 0.01 + i * 0.217, y + size - 0.08, 0.2, h + 0.02, 0.015, i % 2 ? '#7a5029' : '#6c4522');
  slab(g, x, y, size, size, 0.04, '#33210f');
  const broken = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < 5; i++) {
    const py = y + 0.02 + i * 0.17, tone = pickFrom(['#b98347', '#ad7840', '#c48f52'], rng);
    if (i !== broken) {
      slab(g, x + 0.02, py, size - 0.04, 0.15, 0.015, tone);
      g.fillStyle = 'rgba(255,226,170,.35)';
      g.fillRect(x + 0.02, py, size - 0.04, 0.025);
      continue;
    }
    const cut = 0.3 + rng() * 0.2; // split plank
    polygon(g, [[x + 0.02, py], [x + cut, py], [x + cut - 0.08, py + 0.05], [x + cut + 0.03, py + 0.09], [x + cut - 0.05, py + 0.15], [x + 0.02, py + 0.15]], tone);
    polygon(g, [[x + size - 0.02, py], [x + cut + 0.2, py], [x + cut + 0.27, py + 0.06], [x + cut + 0.17, py + 0.11], [x + cut + 0.25, py + 0.15], [x + size - 0.02, py + 0.15]], tone);
  }
  if (steel) { // steel bands and corner plates
    for (const bx of [0.16, 0.62]) {
      slab(g, x + bx + 0.02, y, 0.1, size, 0, 'rgba(30,18,8,.4)');
      slab(g, x + bx, y, 0.1, size, 0, '#87949a');
      slab(g, x + bx, y, 0.03, size, 0, '#c3cdd0');
      slab(g, x + bx, y + size, 0.1, h - 0.05, 0, '#56626a');
    }
  } else { // wooden frame with a brace
    g.lineCap = 'butt';
    stroke(g, [[x + 0.1, y + size - 0.08], [x + size - 0.08, y + 0.1]], 'rgba(40,24,10,.5)', 0.13);
    stroke(g, [[x + 0.08, y + size - 0.1], [x + size - 0.1, y + 0.08]], '#d3a062', 0.1);
    for (const fx of [0, size - 0.12]) {
      slab(g, x + fx, y, 0.12, size, 0.02, '#8d5d2e');
      slab(g, x + fx, y, 0.1, size - 0.02, 0.02, '#d3a062');
    }
  }
  for (const [nx, ny] of [[0.06, 0.06], [size - 0.06, 0.06], [0.06, size - 0.06], [size - 0.06, size - 0.06]]) dot(g, x + nx, y + ny, 0.02, '#3b2a18');
}
