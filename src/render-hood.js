// Palm Heat look: a made-up neighbourhood at golden hour. render.js owns the camera, effects and HUD.
// The sun is low in the upper left, so every shadow falls to the lower right.
import { W, H } from './sim.js';
import { drawCar } from './cars.js';
import { cleanPick } from './loadout.js';

const TAU = Math.PI * 2;

export const HOOD_SKIN = {
  pip: '#6b4258', intro: '#ffd08a', won: '#ffe07a', lost: '#ff9a86', draw: '#ffe9c9', band: 'rgba(52,18,44,.8)',
  glint: '#ffe9a8', spark: '#ffd98a', puff: '#c9b3a8', debris: '#e3b53c', dust: '#b39a90', smoke: '#5a4652',
};

// Seeded, so a rebuild after something breaks gives the same details.
export function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

function line(g, x1, y1, x2, y2) {
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
}

// ---------- static arena ----------

// `ground` and `walls` are already scaled to tiles; `area` is the visible rectangle in tiles, `h` the wall height.
export function buildHood({ ground, walls, at, round, area, h }) {
  const cells = ch => {
    const found = [];
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (at(c, r) === ch) found.push([c, r]);
    return found;
  };
  const blocks = findBlocks(cells('#'), at);

  drawSurroundings(ground, area);
  ground.save();
  ground.beginPath();
  ground.rect(0, 0, W, H);
  ground.clip();
  drawStreet(ground, seeded(round * 977 + 29), at);
  drawYards(ground, blocks);
  drawPools(ground, cells('o'), at);
  drawLongShadows(ground, cells('#'), cells('x'));
  ground.restore();

  // Fronts, then crates, then roofs: each may cover the one before it.
  for (const block of blocks) drawFronts(walls, block, h, at);
  for (const [c, r] of cells('x')) drawCrates(walls, c, r, h);
  walls.save();
  walls.translate(0, -h);
  for (const block of blocks) drawRoof(walls, block, at);
  walls.restore();
}

// '#' tiles that touch are one building.
function findBlocks(cells, at) {
  const seen = new Set();
  const blocks = [];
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
    const pick = seeded(start[0] * 71 + start[1] * 389 + 3);
    const type = ['bungalow', 'shop', 'garage'][Math.floor(pick() * 3)];
    blocks.push({ cells: block, type, tone: Math.floor(pick() * 3), seed: Math.floor(pick() * 1e6) });
  }
  return blocks;
}

function drawSurroundings(g, area) {
  const rng = seeded(8);
  g.fillStyle = '#4b3342';
  g.fillRect(area.x, area.y, area.w, area.h);
  for (let y = Math.floor(area.y / 3) * 3; y < area.y + area.h; y += 3) {
    for (let x = Math.floor(area.x / 4) * 4; x < area.x + area.w; x += 4) {
      slab(g, x + 0.5, y + 0.4, 3, 2.1, 0.1, '#5c6a42');
      slab(g, x + 0.9 + rng() * 0.4, y + 0.6, 1.6 + rng() * 0.6, 1.4, 0.05, ['#a8523f', '#c9ab88', '#8b94a5'][Math.floor(rng() * 3)]);
    }
  }
  const dusk = g.createLinearGradient(0, area.y, 0, area.y + area.h);
  dusk.addColorStop(0, 'rgba(40,16,44,.86)');
  dusk.addColorStop(1, 'rgba(78,30,48,.66)');
  g.fillStyle = dusk;
  g.fillRect(area.x, area.y, area.w, area.h);

  // Boundary wall with a coping of pale tiles.
  slab(g, -0.38, H - 1, W + 0.76, 1.62, 0.1, '#6e3f3c');
  slab(g, -0.38, -0.38, W + 0.76, H + 0.76, 0.12, '#f0cfa0');
  slab(g, -0.3, -0.3, W + 0.6, H + 0.6, 0.06, '#cf9f77');
  g.strokeStyle = 'rgba(95,48,48,.45)';
  g.lineWidth = 0.03;
  for (let x = 1; x < W; x++) { line(g, x, -0.38, x, 0); line(g, x, H, x, H + 0.38); }
  for (let y = 1; y < H; y++) { line(g, -0.38, y, 0, y); line(g, W, y, W + 0.38, y); }
  slab(g, -0.07, -0.07, W + 0.14, H + 0.14, 0, '#5b3338');

  // Palms and a power line stand outside; crowns end before the arena begins and stay clear of the HUD row.
  for (const [x, y] of [[-1.25, 2.5], [-1.2, 8.2], [-1.3, 13], [W + 1.25, 4.4], [W + 1.2, 10.4], [4.2, H + 1.2], [W - 5, H + 1.25]]) {
    drawPalm(g, x, y, 0.85, rng);
  }
  g.strokeStyle = '#1d0f1f';
  g.lineWidth = 0.035;
  for (let x = -11; x <= W + 11; x += 11) {
    slab(g, x - 0.05, H + 0.66, 0.1, 0.5, 0.02, '#1d0f1f');
    for (const lift of [0.74, 0.88]) {
      g.beginPath();
      g.moveTo(x, H + lift);
      g.quadraticCurveTo(x + 5.5, H + lift + 0.14, x + 11, H + lift);
      g.stroke();
    }
  }
}

function drawPalm(g, x, y, size, rng) {
  const turn = rng() * TAU;
  const fronds = (offset, colors, reach) => {
    const cx = x + offset, cy = y + offset;
    for (let i = 0; i < 9; i++) {
      const a = turn + i / 9 * TAU;
      const tip = (angle, d) => [cx + Math.cos(angle) * d, cy + Math.sin(angle) * d];
      polygon(g, [[cx, cy], tip(a - 0.3, reach * 0.6), tip(a, reach), tip(a + 0.3, reach * 0.6)], colors[i % 2]);
    }
  };
  fronds(0, ['#38582f', '#2f4a2c'], size);
  fronds(-size * 0.05, ['#8ea646', '#6f8d3a'], size * 0.8);
  dot(g, x, y, size * 0.13, '#c08a4a');
}

function drawStreet(g, rng, at) {
  const base = g.createRadialGradient(2, 1, 1, W / 2, H / 2, W * 0.72);
  base.addColorStop(0, '#9c786a');
  base.addColorStop(0.45, '#755f63');
  base.addColorStop(1, '#584a5a');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255,215,180,.09)' : 'rgba(30,14,36,.16)';
    g.fillRect(rng() * W, rng() * H, 0.03 + rng() * 0.05, 0.03 + rng() * 0.04);
  }
  for (let i = 0; i < 9; i++) { // patched tar
    slab(g, rng() * W, rng() * H, 0.6 + rng() * 1.6, 0.4 + rng() * 0.8, 0.08, 'rgba(44,28,50,.16)');
  }
  g.strokeStyle = 'rgba(35,18,40,.4)';
  g.lineWidth = 0.035;
  for (let i = 0; i < 14; i++) {
    let x = rng() * W, y = rng() * H;
    g.beginPath();
    g.moveTo(x, y);
    for (let n = 0; n < 5; n++) g.lineTo(x += (rng() - 0.4) * 0.6, y += (rng() - 0.5) * 0.6);
    g.stroke();
  }

  // Crates count as street here, so the paint does not move when they break.
  const open = (c, r) => at(c, r) === '.' || at(c, r) === 'x';
  const across = findLanes(H, W, (y, c) => open(c, y - 1) && open(c, y), 7);
  const down = findLanes(W, H, (x, r) => open(x - 1, r) && open(x, r), 6);
  g.lineWidth = 0.08;
  g.setLineDash([0.55, 0.45]);
  g.strokeStyle = 'rgba(255,205,96,.6)';
  for (const l of across) line(g, l.from + 1.2, l.at, l.to - 0.8, l.at);
  g.strokeStyle = 'rgba(255,240,220,.38)';
  for (const l of down) line(g, l.at, l.from + 0.6, l.at, l.to - 0.6);
  g.setLineDash([]);
  g.fillStyle = 'rgba(255,240,220,.32)'; // crossings
  for (const l of across.slice(0, 2)) for (let i = 0; i < 5; i++) g.fillRect(l.from + 0.35, l.at - 0.94 + i * 0.4, 0.65, 0.2);

  for (let i = 0; i < 3; i++) { // manholes
    const x = 1 + rng() * (W - 2), y = 1 + rng() * (H - 2);
    dot(g, x, y, 0.23, 'rgba(38,24,44,.45)');
    dot(g, x, y, 0.18, 'rgba(150,125,125,.4)');
  }
}

// Longest free double-width runs, kept a few tiles apart.
function findLanes(lines, length, free, min) {
  const runs = [];
  for (let at = 1; at < lines; at++) {
    for (let i = 0, from = 0; i <= length; i++) {
      if (i < length && free(at, i)) continue;
      if (i - from >= min) runs.push({ at, from, to: i });
      from = i + 1;
    }
  }
  runs.sort((a, b) => (b.to - b.from) - (a.to - a.from));
  return runs.reduce((kept, run) => (
    kept.some(k => Math.abs(k.at - run.at) < 4 && k.from < run.to && run.from < k.to) ? kept : [...kept, run]), []);
}

// Sidewalk around every building, with a lawn inside it for bungalows.
function drawYards(g, blocks) {
  const apron = (cells, grow, color) => {
    g.fillStyle = color;
    g.beginPath();
    for (const [c, r] of cells) g.roundRect(c - grow, r - grow, 1 + grow * 2, 1 + grow * 2, grow * 0.6);
    g.fill();
  };
  g.lineWidth = 0.64;
  g.strokeStyle = '#a08a88';
  g.strokeRect(0, 0, W, H);
  for (const { cells } of blocks) apron(cells, 0.44, '#6d5a62');
  for (const { cells } of blocks) apron(cells, 0.4, '#a89390');
  for (const { cells, type } of blocks) if (type === 'bungalow') apron(cells, 0.29, '#76853f');
  g.lineWidth = 0.025;
  g.strokeStyle = 'rgba(70,45,62,.35)';
  for (let x = 0.5; x < W; x += 0.5) { line(g, x, 0, x, 0.32); line(g, x, H - 0.32, x, H); }
  for (let y = 0.5; y < H; y += 0.5) { line(g, 0, y, 0.32, y); line(g, W - 0.32, y, W, y); }
}

function drawPools(g, cells, at) {
  const shape = (inset, radius, color) => {
    for (const [c, r] of cells) {
      const [n, e, so, w] = [at(c, r - 1), at(c + 1, r), at(c, r + 1), at(c - 1, r)].map(v => v === 'o');
      const x1 = c + (w ? 0 : inset), y1 = r + (n ? 0 : inset);
      const x2 = c + 1 - (e ? 0 : inset), y2 = r + 1 - (so ? 0 : inset);
      const radii = [n || w, n || e, so || e, so || w].map(joined => (joined ? 0 : radius));
      slab(g, x1, y1, x2 - x1, y2 - y1, radii, color);
    }
  };
  shape(-0.06, 0.3, '#6d4a55');
  shape(0, 0.26, '#fff0d8');
  g.strokeStyle = '#3c9fb5';
  g.lineWidth = 0.08;
  g.setLineDash([0.1, 0.1]);
  for (const [c, r] of cells) {
    if (at(c, r - 1) !== 'o') line(g, c + 0.25, r + 0.08, c + 0.8, r + 0.08);
    if (at(c, r + 1) !== 'o') line(g, c + 0.25, r + 0.92, c + 0.8, r + 0.92);
    if (at(c - 1, r) !== 'o') line(g, c + 0.08, r + 0.25, c + 0.08, r + 0.8);
    if (at(c + 1, r) !== 'o') line(g, c + 0.92, r + 0.25, c + 0.92, r + 0.8);
  }
  g.setLineDash([]);
  shape(0.15, 0.16, '#0c8fa6');
  shape(0.2, 0.13, '#1fc4d0');
  g.strokeStyle = 'rgba(215,255,250,.6)';
  g.lineWidth = 0.035;
  g.lineCap = 'round';
  for (const [c, r] of cells) {
    const rng = seeded(r * 57 + c * 311);
    for (let i = 0; i < 3; i++) {
      const x = c + 0.3 + rng() * 0.2, y = r + 0.34 + i * 0.17;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 0.1, y - 0.07, x + 0.18, y);
      g.quadraticCurveTo(x + 0.26, y + 0.06, x + 0.32, y);
      g.stroke();
    }
  }
}

function drawLongShadows(g, buildings, crates) {
  g.fillStyle = 'rgba(38,16,52,.42)';
  g.beginPath(); // one path, so overlaps do not get darker
  const cast = (x, y, w, h, dx, dy) => {
    g.moveTo(x, y);
    g.lineTo(x + w, y);
    g.lineTo(x + w + dx, y + dy);
    g.lineTo(x + w + dx, y + h + dy);
    g.lineTo(x + dx, y + h + dy);
    g.lineTo(x, y + h);
    g.closePath();
  };
  for (const [c, r] of buildings) cast(c, r, 1, 1, 0.62, 0.36);
  for (const [c, r] of crates) cast(c + 0.08, r + 0.08, 0.84, 0.86, 0.34, 0.2);
  cast(-1, -1, W + 2, 1, 0.4, 0.2);
  cast(-1, -1, 1, H + 2, 0.36, 0.2);
  g.fill();
}

const WALL_TONES = {
  bungalow: ['#e8b98c', '#d99a86', '#e6cfa6'],
  shop: ['#d9927a', '#cfa36c', '#b98399'],
  garage: ['#8a8798', '#9b8a86', '#7f8a9a'],
};

function drawFronts(g, { cells, type, tone, seed }, h, at) {
  for (const [c, r] of cells) {
    if (at(c, r + 1) === '#') continue;
    const top = r + 1 - h;
    g.fillStyle = WALL_TONES[type][tone];
    g.fillRect(c, top, 1, h);
    if (type === 'bungalow') { // a door now and then, lit windows otherwise
      const door = (c + seed) % 3 === 0;
      g.fillStyle = door ? '#6b2f38' : '#ffdf8f';
      g.fillRect(c + 0.36, top + 0.07, 0.28, door ? h - 0.07 : h * 0.45);
    } else if (type === 'shop') { // striped awning
      for (let i = 0; i < 6; i++) {
        g.fillStyle = i % 2 ? '#fff0d8' : ['#8c3f6d', '#3f5f9c', '#a83c4a'][tone];
        g.fillRect(c + i / 6, top, 1 / 6 + 0.01, h * 0.6);
      }
    } else { // roller door
      g.fillStyle = '#57566a';
      g.fillRect(c + 0.14, top + 0.05, 0.72, h - 0.05);
      g.fillStyle = '#b9b4bd';
      for (let y = 0.08; y < h - 0.02; y += 0.06) g.fillRect(c + 0.14, top + y, 0.72, 0.025);
    }
    g.fillStyle = 'rgba(38,16,52,.45)';
    g.fillRect(c, r + 0.965, 1, 0.035);
  }
}

// Plastic crates in two layers. Nothing else solid is yellow and blue, so they read as breakable.
function drawCrates(g, c, r, h) {
  const rng = seeded(r * 131 + c * 17 + 1);
  const yellow = ['#f0c33f', '#96671c', '#a8741d'], blue = ['#4d7fd6', '#253f7d', '#27488f'];
  const crate = (dx, dy, [face, side, rib]) => {
    const x = c + dx, y = r - h + dy, size = 0.42;
    slab(g, x, y + size - 0.06, size, h * 0.85 + 0.06, 0.04, side);
    slab(g, x, y, size, size, 0.05, face);
    g.strokeStyle = rib;
    g.lineWidth = 0.035;
    g.strokeRect(x + 0.05, y + 0.05, size - 0.1, size - 0.1);
    line(g, x + size / 2, y + 0.06, x + size / 2, y + size - 0.06);
    line(g, x + 0.06, y + size / 2, x + size - 0.06, y + size / 2);
  };
  const [a, b] = rng() < 0.5 ? [blue, yellow] : [yellow, blue];
  slab(g, c + 0.04, r + 0.7, 0.92, 0.29, 0.05, '#4a2b3c');
  crate(0.06, 0.07, a);
  crate(0.52, 0.07, b);
  crate(0.06, 0.5, b);
  crate(0.52, 0.5, a);
  crate(0.26 + rng() * 0.08, 0.17, b);
}

// ---------- roofs ----------

const SIDES = [ // outward normal, tangent, start corner of the side inside the tile
  { n: [0, -1], t: [1, 0], from: [0, 0] },
  { n: [1, 0], t: [0, 1], from: [1, 0] },
  { n: [0, 1], t: [1, 0], from: [0, 1] },
  { n: [-1, 0], t: [0, 1], from: [0, 0] },
];

function drawRoof(g, { cells, type, tone, seed }, at) {
  const solid = (c, r) => at(c, r) === '#';
  const rng = seeded(seed);
  g.save();
  g.beginPath();
  for (const [c, r] of cells) g.rect(c, r, 1, 1);
  g.clip();
  if (type === 'bungalow') drawHipRoof(g, cells, solid, tone);
  else if (type === 'shop') drawFlatRoof(g, cells, tone, rng);
  else drawMetalRoof(g, cells, tone);

  const outline = (color, width) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    for (const [c, r] of cells) {
      for (const { n, t, from } of SIDES) {
        if (solid(c + n[0], r + n[1])) continue;
        g.moveTo(c + from[0], r + from[1]);
        g.lineTo(c + from[0] + t[0], r + from[1] + t[1]);
      }
    }
    g.stroke();
  };
  g.lineCap = 'square';
  if (type === 'shop') { // parapet
    outline('rgba(60,28,56,.5)', 0.32);
    outline(['#e9cfae', '#dcb596', '#d8c4bb'][tone], 0.24);
  }
  outline('#fff1cf', 0.1); // the same sunlit rim on every solid building
  g.restore();
  drawRoofDetails(g, cells, type, solid, rng);
}

// Slopes rise half a tile from every edge, so narrow wings meet in a ridge and wide ones get a flat top.
function drawHipRoof(g, cells, solid, tone) {
  const [lit, mid, shade, dark, top] = [
    ['#c4604a', '#b04f3f', '#8a3a37', '#743033', '#a34a3d'],
    ['#b8806a', '#a56c5a', '#84524c', '#6e4344', '#9c6555'],
    ['#a4635f', '#91524f', '#713e45', '#5f343e', '#874c4b'],
  ][tone];
  const tones = [mid, dark, shade, lit]; // in the order of SIDES
  g.fillStyle = top;
  for (const [c, r] of cells) g.fillRect(c, r, 1, 1);
  g.lineWidth = 0.025;
  for (const [c, r] of cells) {
    SIDES.forEach(({ n, t, from }, i) => {
      const edge = k => solid(c + t[0] * k, r + t[1] * k) && !solid(c + t[0] * k + n[0], r + t[1] * k + n[1]);
      if (!edge(0) || edge(-1)) return; // the first tile of a run draws all of it
      let length = 1;
      while (edge(length)) length++;
      // Outer corners cut the slope back by 45 degrees, inner corners extend it.
      const startCut = solid(c - t[0], r - t[1]) ? -1 : 1;
      const endCut = solid(c + t[0] * length, r + t[1] * length) ? -1 : 1;
      const level = depth => [depth * startCut, length - depth * endCut].map(along => [
        c + from[0] + t[0] * along - n[0] * depth,
        r + from[1] + t[1] * along - n[1] * depth,
      ]);
      polygon(g, [...level(0), ...level(0.5).reverse()], tones[i]);
      g.strokeStyle = 'rgba(50,16,36,.22)';
      for (const depth of [0.17, 0.29, 0.41]) line(g, ...level(depth).flat());
    });
  }
}

function drawFlatRoof(g, cells, tone, rng) {
  g.fillStyle = ['#b99c8c', '#a98a86', '#b5a08a'][tone];
  for (const [c, r] of cells) g.fillRect(c, r, 1, 1);
  if (cells.length < 3 || rng() < 0.45) return;
  const [c, r] = cells[Math.floor(rng() * cells.length)]; // abstract mural of discs
  const colors = ['#8c3f6d', '#3f5f9c', '#e3b04b', '#d9707a'];
  const first = Math.floor(rng() * 4);
  [1.25, 0.95, 0.65, 0.35].forEach((size, i) => dot(g, c + 0.5, r + 0.5, size, colors[(first + i) % 4]));
}

function drawMetalRoof(g, cells, tone) {
  const [base, ridge] = [['#8f95a8', '#b4b7c4'], ['#a08f8e', '#c4b2aa'], ['#7d8ca0', '#a5b1be']][tone];
  for (const [c, r] of cells) {
    g.fillStyle = base;
    g.fillRect(c, r, 1, 1);
    for (let i = 0; i < 5; i++) {
      g.fillStyle = ridge;
      g.fillRect(c + i / 5 + 0.03, r, 0.07, 1);
      g.fillStyle = 'rgba(40,20,55,.25)';
      g.fillRect(c + i / 5 + 0.1, r, 0.04, 1);
    }
  }
}

// Everything here stays inside its own tile, so it can never cover the street.
function drawRoofDetails(g, cells, type, solid, rng) {
  const shade = 'rgba(45,16,40,.42)';
  cells.forEach(([c, r], i) => {
    const roll = rng(), x = c + 0.4 + rng() * 0.2, y = r + 0.4 + rng() * 0.2;
    const inner = SIDES.filter(({ n }) => solid(c + n[0], r + n[1])).length > 1;
    if (type !== 'garage' && inner && roll < 0.13) { // planted courtyard
      slab(g, c + 0.16, r + 0.16, 0.68, 0.68, 0.08, '#4a3038');
      slab(g, c + 0.2, r + 0.2, 0.6, 0.6, 0.06, '#65753a');
      drawPalm(g, c + 0.5, r + 0.5, 0.42, rng);
    } else if (type === 'bungalow') { // chimney
      if (i % 5 !== 1) return;
      slab(g, x - 0.06, y - 0.1, 0.24, 0.24, 0.02, shade);
      slab(g, x - 0.12, y - 0.16, 0.22, 0.22, 0.02, '#d9a98a');
      slab(g, x - 0.07, y - 0.11, 0.12, 0.12, 0.01, '#4a2630');
    } else if (roll < 0.36) { // air conditioner
      slab(g, x - 0.16, y - 0.14, 0.46, 0.42, 0.04, shade);
      slab(g, x - 0.23, y - 0.21, 0.44, 0.4, 0.04, '#e4dcd4');
      dot(g, x - 0.01, y - 0.01, 0.15, '#7b7480');
      g.strokeStyle = '#d2c9c6';
      g.lineWidth = 0.03;
      line(g, x - 0.12, y - 0.01, x + 0.1, y - 0.01);
      line(g, x - 0.01, y - 0.12, x - 0.01, y + 0.1);
    } else if (roll < 0.48) { // skylight
      slab(g, x - 0.24, y - 0.17, 0.48, 0.34, 0.03, '#6b5560');
      slab(g, x - 0.2, y - 0.13, 0.4, 0.26, 0.02, '#ffe3a0');
    } else if (roll < 0.62) { // vent pipe
      dot(g, x + 0.06, y + 0.05, 0.12, shade);
      dot(g, x, y, 0.11, '#d8ccc6');
      dot(g, x, y, 0.06, '#4a3a48');
    }
  });
}

// ---------- moving things ----------

export function drawHoodCar(ctx, tank, player, time, moving) {
  for (let i = 1; i <= 5; i++) { // stacked copies make a long shadow with a soft end
    ctx.save();
    ctx.translate(tank.x + i * 0.065, tank.y + 0.03 + i * 0.038);
    ctx.rotate(tank.body);
    slab(ctx, -0.55, -0.28, 1.1, 0.56, 0.16, 'rgba(28,10,40,.13)');
    ctx.restore();
  }
  ctx.save();
  ctx.translate(tank.x, tank.y);
  drawCar(ctx, { ...tank, ...cleanPick(tank), player, time, moving });
  ctx.restore();
}

// Drawn on the ground, because cars can drive over it. Pale ash and embers keep the dark hull readable.
export function drawWreck(ctx, tank, player, time) {
  const star = (points, inner, outer, color) => polygon(ctx, Array.from({ length: points }, (_, i) => {
    const a = tank.id + i / points * TAU, r = i % 2 ? inner : outer - (i % 3) * 0.08;
    return [tank.x + Math.cos(a) * r, tank.y + Math.sin(a) * r];
  }), color);
  star(26, 0.76, 1.02, 'rgba(236,205,176,.5)');
  star(22, 0.6, 0.8, 'rgba(40,18,32,.55)');
  ctx.save();
  ctx.translate(tank.x, tank.y);
  drawCar(ctx, { ...tank, ...cleanPick(tank), player, time, moving: false });
  ctx.restore();
  for (let i = 0; i < 8; i++) {
    const a = tank.id * 3 + i * 2.4, r = 0.5 + (i % 3) * 0.14;
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(time * 3 + i * 2);
    dot(ctx, tank.x + Math.cos(a) * r, tank.y + Math.sin(a) * r, 0.04, '#ff8a3a');
  }
  ctx.globalAlpha = 1;
}

export function drawSkids(ctx, skids, maxLife) {
  const wheel = (p, along, side) => [
    p.x + Math.cos(p.body) * along - Math.sin(p.body) * side,
    p.y + Math.sin(p.body) * along + Math.cos(p.body) * side,
  ];
  ctx.strokeStyle = '#1f121f';
  ctx.lineWidth = 0.09;
  ctx.lineCap = 'butt';
  for (const { from, to, life } of skids) {
    ctx.globalAlpha = 0.5 * Math.min(1, life / maxLife * 1.5);
    for (const along of [-0.34, 0.34]) for (const side of [-0.25, 0.25]) line(ctx, ...wheel(from, along, side), ...wheel(to, along, side));
  }
  ctx.globalAlpha = 1;
}

export function drawTracer(ctx, b, color) {
  const streak = (seconds, width, tint) => {
    ctx.strokeStyle = tint;
    ctx.lineWidth = width;
    line(ctx, b.x, b.y, b.x - b.vx * seconds, b.y - b.vy * seconds);
  };
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.6;
  streak(0.07, 0.17, color);
  ctx.globalAlpha = 1;
  streak(0.045, 0.1, '#ffe9a0');
  dot(ctx, b.x, b.y, 0.085, '#ffffff');
}

// `roll` is the distance travelled and `dir` the last direction, so the bands turn over the ball as it moves.
export function drawGrenade(ctx, m, { roll, dir }, lit, color) {
  const R = 0.18;
  dot(ctx, m.x + 0.12, m.y + 0.1, R, 'rgba(28,10,40,.5)');
  if (lit) dot(ctx, m.x, m.y, 0.38, 'rgba(255,60,50,.45)');
  dot(ctx, m.x, m.y, R + 0.045, '#fff1cf');
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.rotate(dir);
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, TAU);
  ctx.fillStyle = '#3f4a2c';
  ctx.fill();
  ctx.clip();
  for (let i = 0; i < 4; i++) {
    const a = roll / R + i * TAU / 4;
    if (Math.cos(a) <= 0) continue; // on the far side
    const wide = 0.09 * Math.cos(a) + 0.02;
    ctx.fillStyle = i % 2 ? '#7d8a4c' : color;
    ctx.fillRect(Math.sin(a) * R - wide / 2, -R, wide, R * 2);
  }
  ctx.restore();
  dot(ctx, m.x, m.y, 0.07, lit ? '#ff4a3c' : '#4a1c22');
}
