// Power-up crates, strike warnings, aircraft shadows, the EMP effect and the final blast. Units are tiles.
import { H, W } from './sim.js';

const TAU = Math.PI * 2;
export const POWER_COLORS = { airstrike: '#ff6a3d', gunship: '#ffc53d', artillery: '#ff4545', emp: '#6fe0ff', biker: '#ff6a3d', nitro: '#5fe6ff', police: '#86a0ff', helicopter: '#ffc53d' };

function disc(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function outline(ctx, points, width) {
  ctx.lineWidth = width;
  ctx.strokeStyle = ctx.fillStyle;
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.stroke();
}

// Each power has its own shape, so colour is not the only hint.
function drawIcon(ctx, power) {
  if (power === 'airstrike') for (const x of [-0.17, 0, 0.17]) disc(ctx, x, 0, 0.075);
  else if (power === 'gunship') ctx.fillRect(-0.24, -0.05, 0.48, 0.1);
  else if (power === 'artillery') disc(ctx, 0, 0, 0.18);
  else if (power === 'biker') { // two wheels and a frame
    disc(ctx, -0.17, 0.08, 0.1);
    disc(ctx, 0.17, 0.08, 0.1);
    outline(ctx, [[-0.17, 0.08], [-0.02, -0.08], [0.1, -0.08], [0.17, 0.08]], 0.06);
    outline(ctx, [[0.1, -0.08], [0.05, -0.19]], 0.06);
  } else if (power === 'nitro') for (const x of [-0.17, 0, 0.17]) outline(ctx, [[x - 0.06, -0.17], [x + 0.06, 0], [x - 0.06, 0.17]], 0.07);
  else if (power === 'police') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) ctx.lineTo(Math.sin(i * TAU / 10) * (i % 2 ? 0.1 : 0.25), -Math.cos(i * TAU / 10) * (i % 2 ? 0.1 : 0.25));
    ctx.fill();
  } else if (power === 'helicopter') {
    outline(ctx, [[-0.2, -0.2], [0.2, 0.2]], 0.05);
    outline(ctx, [[-0.2, 0.2], [0.2, -0.2]], 0.05);
    disc(ctx, 0, 0, 0.11);
  } else {
    ctx.beginPath();
    for (const [x, y] of [[0.05, -0.24], [-0.15, 0.04], [-0.01, 0.04], [-0.05, 0.24], [0.15, -0.05], [0.01, -0.05]]) ctx.lineTo(x, y);
    ctx.fill();
  }
}

export function drawDrop(ctx, { x, y, power }, time) {
  const color = POWER_COLORS[power], pulse = 0.5 + 0.5 * Math.sin(time * 4);
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.06;
  ctx.globalAlpha = 0.45 + 0.4 * pulse;
  ctx.beginPath();
  ctx.arc(0, 0, 0.56 + 0.08 * pulse, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 1;
  const plate = (fill, dx, dy, size) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(dx - size / 2, dy - size / 2, size, size, 0.1);
    ctx.fill();
  };
  plate('rgba(0,0,0,.4)', 0.07, 0.1, 0.78);
  plate(color, 0, 0, 0.76);
  plate('#1b1f1c', 0, 0, 0.64);
  ctx.fillStyle = color;
  drawIcon(ctx, power);
  ctx.restore();
}

// Where a strike will land. `progress` runs from 0 to 1, when it hits.
export function drawTarget(ctx, { x, y, radius }, color, progress) {
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.globalAlpha = 0.16 + 0.22 * progress;
  disc(ctx, x, y, radius);
  if (radius > 1) { // the gunship's many small circles read better without outlines
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 0.07;
    for (const r of [radius, radius * (1 - progress)]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawPlane(ctx, x, y, angle, big) {
  const k = big ? 1.7 : 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(k, k);
  ctx.globalAlpha = 0.38;
  ctx.fillStyle = '#05070a';
  const half = big // straight wings for the gunship, swept ones for the jet
    ? [[1.5, 0], [1.3, 0.16], [0.35, 0.18], [0.3, 1.7], [-0.1, 1.7], [-0.2, 0.18], [-1.1, 0.12], [-1.15, 0.6], [-1.4, 0.6], [-1.4, 0]]
    : [[1.5, 0], [0.7, 0.16], [0.2, 0.2], [-0.7, 1.05], [-0.95, 1.05], [-0.65, 0.2], [-1.05, 0.5], [-1.25, 0.5], [-1.15, 0]];
  ctx.beginPath();
  for (const [px, py] of half) ctx.lineTo(px, py);
  for (const [px, py] of half.slice().reverse()) ctx.lineTo(px, -py);
  ctx.fill();
  ctx.restore();
}

export function drawStun(ctx, { x, y }, time) {
  ctx.save();
  ctx.strokeStyle = POWER_COLORS.emp;
  ctx.lineWidth = 0.05;
  for (let arc = 0; arc < 3; arc++) {
    ctx.beginPath();
    for (let i = 0; i <= 5; i++) {
      const a = arc / 3 * TAU + i * 0.3 + Math.floor(time * 12) * 0.9;
      const r = 0.6 + (i % 2 ? 0.12 : -0.08);
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// Runs draw() with the origin at (x, y), turned by angle.
function place(ctx, x, y, angle, draw) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  draw();
  ctx.restore();
}
function box(ctx, x, y, w, h, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

// color: the player who sent them.
export function drawBiker(ctx, { x, y, body }, color, time) {
  place(ctx, x + 0.09, y + 0.09, body, () => box(ctx, -0.42, -0.13, 0.84, 0.26, 0.12, 'rgba(28,10,40,.45)'));
  place(ctx, x, y, body, () => {
    for (const wx of [-0.43, 0.2]) box(ctx, wx, -0.055, 0.23, 0.11, 0.05, '#15131a');
    box(ctx, -0.3, -0.08, 0.55, 0.16, 0.07, color);
    box(ctx, 0.15, -0.21, 0.05, 0.42, 0.02, '#d8d3dc'); // handlebar
    box(ctx, -0.2, -0.15, 0.22, 0.3, 0.09, '#2b2733'); // rider
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#2b2733';
      outline(ctx, [[-0.06, side * 0.12], [0.16, side * 0.17]], 0.07);
    }
    for (const dy of [-0.09, -0.03, 0.03]) box(ctx, -0.27, dy, 0.14, 0.05, 0.02, '#d9352b'); // dynamite on his back
    ctx.fillStyle = '#f4f0e6';
    disc(ctx, 0.0, 0, 0.1);
    box(ctx, 0.03, -0.06, 0.05, 0.12, 0.02, '#15131a');
    ctx.fillStyle = Math.sin(time * 30) > 0 ? '#fff3b0' : '#ff8a2a'; // burning fuse
    disc(ctx, -0.32, 0, 0.055);
  });
}

export function drawPolice(ctx, { x, y, body }, color, time) {
  const blink = Math.sin(time * 16) > 0;
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = blink ? '#ff3040' : '#3f6bff';
  disc(ctx, x, y, 0.95);
  ctx.restore();
  place(ctx, x + 0.12, y + 0.1, body, () => box(ctx, -0.55, -0.28, 1.1, 0.56, 0.14, 'rgba(28,10,40,.45)'));
  place(ctx, x, y, body, () => {
    for (const wx of [-0.45, 0.24]) box(ctx, wx, -0.32, 0.21, 0.64, 0.03, '#15131a');
    box(ctx, -0.56, -0.28, 1.12, 0.56, 0.12, '#17181f');
    box(ctx, -0.26, -0.28, 0.46, 0.56, 0.03, '#f2f2f4'); // white doors
    box(ctx, -0.36, -0.21, 0.62, 0.42, 0.08, '#28304a'); // glass
    box(ctx, -0.22, -0.19, 0.32, 0.38, 0.05, '#f2f2f4'); // roof
    box(ctx, -0.09, -0.19, 0.1, 0.19, 0.02, blink ? '#ff3040' : '#5a1420');
    box(ctx, -0.09, 0, 0.1, 0.19, 0.02, blink ? '#1a2660' : '#4f7bff');
    for (const side of [-1, 1]) box(ctx, 0.5, side * 0.19 - 0.04, 0.05, 0.08, 0.02, '#fff6cf');
    box(ctx, -0.55, -0.12, 0.05, 0.24, 0.01, color); // number plate in the colour of the caller
  });
}

// aim: where it shoots, or null. fade: 0 to 1.
export function drawHelicopter(ctx, x, y, aim, angle, fade, time) {
  const hull = (color, glass) => {
    box(ctx, -1.5, -0.07, 1.2, 0.14, 0.05, color); // tail
    box(ctx, -1.58, -0.26, 0.16, 0.52, 0.04, color);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.66, 0.36, 0, 0, TAU);
    ctx.fill();
    if (glass) box(ctx, 0.24, -0.2, 0.3, 0.4, 0.14, glass);
  };
  ctx.save();
  ctx.globalAlpha = fade * 0.35;
  place(ctx, x + 0.7, y + 0.8, angle, () => hull('#05070a'));
  ctx.globalAlpha = fade;
  if (aim) {
    ctx.fillStyle = '#ffe9a0';
    outline(ctx, [[x + Math.cos(angle) * 0.6, y + Math.sin(angle) * 0.6], [aim.x, aim.y]], 0.06);
  }
  place(ctx, x, y, angle, () => {
    hull('#1d2a4d', '#9fd0ff');
    box(ctx, -0.42, -0.36, 0.3, 0.72, 0.04, '#f2f2f4');
    ctx.fillStyle = Math.sin(time * 16) > 0 ? '#ff3040' : '#4f7bff';
    disc(ctx, -0.62, 0, 0.09);
  });
  ctx.globalAlpha = fade * 0.18;
  ctx.fillStyle = '#e8eefc';
  disc(ctx, x, y, 1.25);
  ctx.globalAlpha = fade * 0.8;
  for (let i = 0; i < 2; i++) place(ctx, x, y, time * 23 + i * TAU / 4, () => box(ctx, -1.25, -0.035, 2.5, 0.07, 0.03, '#15131a'));
  ctx.restore();
}

export function drawNitro(ctx, { x, y, body }, time) {
  place(ctx, x, y, body, () => {
    for (const side of [-0.13, 0.13]) for (const [color, size] of [['#3f8cff', 1], ['#c9f6ff', 0.55]]) {
      const length = (0.75 + 0.2 * Math.sin(time * 40 + side * 30)) * size;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const [px, py] of [[-0.5, side - 0.09 * size], [-0.5 - length, side], [-0.5, side + 0.09 * size]]) ctx.lineTo(px, py);
      ctx.fill();
    }
  });
}

export function drawCuffs(ctx, { x, y }) {
  for (const [color, width] of [['#15131a', 0.15], ['#e6ebf5', 0.075]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(x + side * 0.27, y - 0.72, 0.16, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = color;
    outline(ctx, [[x - 0.11, y - 0.72], [x + 0.11, y - 0.72]], width);
  }
}

// Soft round puffs, drawn once per colour: gradients are too slow to build for every puff in every frame.
const puffs = new Map();
function puff(color) {
  if (!puffs.has(color)) {
    const image = document.createElement('canvas');
    image.width = image.height = 128;
    const c = image.getContext('2d'), soft = c.createRadialGradient(52, 48, 4, 64, 64, 64);
    [[0, 'ff'], [0.45, 'd8'], [0.75, '60'], [1, '00']].forEach(([stop, alpha]) => soft.addColorStop(stop, color + alpha));
    c.fillStyle = soft;
    c.fillRect(0, 0, 128, 128);
    puffs.set(color, image);
  }
  return puffs.get(color);
}
const HOT = ['#fff6c8', '#ffd45e', '#ff9a2e', '#e8541c'], SMOKE = ['#a33a1c', '#6e2c1e', '#46261f', '#2c1f1d'];

// The match is over: one blast that swallows the whole map and leaves it burnt. t is seconds since it went off.
export function drawNuke(ctx, t, { x, y }, calm) {
  const cover = (color, alpha) => {
    if (alpha <= 0) return;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fillStyle = color;
    ctx.fillRect(-60, -60, W + 120, H + 120);
  };
  const reach = 0.01 + 30 * (1 - Math.exp(-t * 1.5));
  const fade = Math.max(0, Math.min(1, (9 - t) / 5)); // the smoke clears from 4 to 9 seconds
  ctx.save();
  cover('#120b08', Math.min(0.72, t * 2));

  const glow = ctx.createRadialGradient(x, y, 0, x, y, reach);
  [[0, '#ffdf80'], [0.35, '#ff7a22'], [0.75, '#a02812'], [1, 'rgba(60,14,8,0)']].forEach(([stop, color]) => glow.addColorStop(stop, color));
  ctx.globalAlpha = 0.22 + 0.7 * fade;
  ctx.fillStyle = glow;
  disc(ctx, x, y, reach);

  // The cloud from above, outside in: dark smoke at the rim, fire in the middle that cools with time.
  const count = 260;
  for (let i = count; i > 0 && fade; i--) {
    const share = Math.sqrt(i / count), a = i * 2.39996 + t * 0.25 * (1.2 - share);
    const d = share * reach * 0.8 + 0.4 * Math.sin(i * 5 + t * 1.6);
    const size = (0.5 + reach * 0.1) * (0.75 + 0.45 * Math.abs(Math.sin(i * 12.9)));
    const heat = share + t * 0.13 + 0.16 * Math.sin(i * 3.7);
    const color = heat < 0.8 ? HOT[Math.max(0, Math.floor(heat * 5))] : SMOKE[Math.min(3, Math.floor((heat - 0.8) * 6))];
    ctx.globalAlpha = fade * 0.85;
    ctx.drawImage(puff(color), x + Math.cos(a) * d - size, y + Math.sin(a) * d - size, size * 2, size * 2);
  }

  for (let i = 0; i < 70; i++) { // embers drift over the burnt map
    const drift = calm ? 0 : t;
    const ex = (i * 7.31 + drift * (0.3 + (i % 5) * 0.12)) % (W + 2) - 1, ey = H + 1 - (i * 3.77 + drift * (0.5 + (i % 7) * 0.1)) % (H + 2);
    ctx.globalAlpha = Math.min(1, t / 3) * (0.55 + 0.45 * Math.sin(i * 2 + drift * 3));
    ctx.fillStyle = i % 3 ? '#ff8a2a' : '#ffd27a';
    disc(ctx, ex, ey, 0.03 + (i % 4) * 0.012);
  }

  if (!calm) {
    if (t < 1.4) {
      ctx.globalAlpha = 0.8 * (1 - t / 1.4);
      ctx.strokeStyle = '#fff4d0';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.arc(x, y, t * 26, 0, TAU);
      ctx.stroke();
    }
    cover('#ffffff', 1.1 - t / 0.6);
  }
  ctx.restore();
}
