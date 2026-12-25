// Battlefield tanks, treads, shells and mines, seen from above. Units are tiles, the front points to +x at angle 0.
const TAU = Math.PI * 2;
const LIGHT = Math.atan2(-0.75, -0.65); // where the light comes from on screen: upper left
const METAL = '#3a3f40', EDGE = '#15181a', STEEL = '#596062';

const PAINT = [
  { base: '#ff8b3d', dark: '#8f3f10', light: '#ffc08a', stripe: '#fff1dc' },
  { base: '#4fe3ac', dark: '#17664f', light: '#b4fbe0', stripe: '#0d4a3a' },
];

// deck and turret are [outer, top] outlines: one side only, front to rear, as [x, half width].
// skirts: [front x, rear x, front cut, rear cut] of each plate. stripes: [x, y, length, width] on the turret. hatch and sight: [x, y].
const SHAPES = [
  { // arrowhead turret, long slanted skirts, slim muzzle
    deck: [[[0.475, 0.13], [0.36, 0.215], [-0.44, 0.215], [-0.475, 0.17]], [[0.29, 0.1], [0.24, 0.175], [-0.42, 0.175], [-0.44, 0.14]]],
    skirts: [[0.42, 0.1, 0.07, 0], [0.085, -0.16, 0, 0], [-0.175, -0.43, 0, 0.06]],
    turret: [[[0.31, 0.05], [0.05, 0.235], [-0.17, 0.2], [-0.29, 0.1]], [[0.2, 0.045], [0.02, 0.17], [-0.15, 0.145], [-0.23, 0.08]]],
    stripes: [[-0.3, -0.035, 0.6, 0.07]], hatch: [-0.06, 0.098], sight: [0.03, -0.1], antenna: [-0.19, -0.1],
    muzzle: [[0.535, 0.065, 0.11]],
  },
  { // broad turret with a square bustle, stepped skirts, double muzzle brake
    deck: [[[0.475, 0.19], [0.4, 0.215], [-0.475, 0.215]], [[0.33, 0.15], [0.29, 0.175], [-0.44, 0.175]]],
    skirts: [[0.45, 0.26, 0.03, 0.03], [0.235, 0.045, 0.03, 0.03], [0.02, -0.17, 0.03, 0.03], [-0.195, -0.385, 0.03, 0.03]],
    turret: [[[0.21, 0.13], [0.13, 0.225], [-0.08, 0.235], [-0.14, 0.18], [-0.33, 0.18]], [[0.13, 0.1], [0.08, 0.165], [-0.07, 0.175], [-0.12, 0.135], [-0.29, 0.135]]],
    stripes: [[-0.265, -0.2, 0.05, 0.4], [-0.175, -0.2, 0.05, 0.4]], hatch: [-0.02, 0.085], sight: [0.035, -0.095], antenna: [-0.26, 0.1],
    muzzle: [[0.475, 0.04, 0.15], [0.545, 0.055, 0.15]],
  },
];

const mirror = half => [...half, ...half.map(([x, y]) => [x, -y]).reverse()];

function pen(ctx) {
  const path = (pts) => {
    ctx.beginPath();
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.closePath();
  };
  const fill = (color) => { ctx.fillStyle = color; ctx.fill(); };
  const stroke = (color, width) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
  const poly = (pts, color) => { path(pts); fill(color); };
  const rect = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const box = (x, y, w, h, r, color) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); fill(color); };
  const dot = (x, y, r, color) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); fill(color); };
  const line = (x1, y1, x2, y2, color, width) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); stroke(color, width); };
  const at = (x, y, angle, draw) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    draw();
    ctx.restore();
  };
  // Armour block: every sloped side is lit by the direction it faces on screen.
  const block = ([outer, top], angle, color, topColor = color) => {
    const o = mirror(outer), t = mirror(top);
    path(o);
    stroke(EDGE, 0.035);
    fill(color);
    o.forEach(([x, y], i) => {
      const j = (i + 1) % o.length;
      const lit = Math.cos(Math.atan2(x - o[j][0], o[j][1] - y) + angle - LIGHT);
      poly([o[i], o[j], t[j], t[i]], lit > 0 ? `rgba(255,250,225,${lit * 0.5})` : `rgba(10,18,28,${-lit * 0.55})`);
    });
    poly(t, topColor);
  };
  return { path, fill, stroke, poly, rect, box, dot, line, at, block };
}

function drawRunningGear(p, roll) {
  const pitch = 0.1;
  for (const side of [-1, 1]) {
    p.box(-0.475, side * 0.26 - 0.08, 0.95, 0.16, 0.045, EDGE);
    for (let x = -0.46 + roll % pitch; x < 0.44; x += pitch) p.rect(x, side * 0.26 - 0.07, 0.058, 0.14, STEEL);
  }
}

export function drawFieldTank(ctx, { x, y, body, aim }, player, time, moving) {
  const p = pen(ctx), s = SHAPES[player], col = PAINT[player];
  const gun = (color, grow = 0) => {
    p.rect(0.1, -0.034 - grow, 0.47, 0.068 + grow * 2, color);
    p.box(0.27, -0.047 - grow, 0.17, 0.094 + grow * 2, 0.015, color);
    for (const [mx, len, w] of s.muzzle) p.box(mx - grow, -w / 2 - grow, len + grow, w + grow * 2, 0.012, color);
  };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';

  const shade = 'rgba(12,16,8,.36)';
  p.at(x + 0.065, y + 0.085, body, () => p.box(-0.48, -0.345, 0.96, 0.69, 0.05, shade));
  p.at(x + 0.12, y + 0.15, aim, () => {
    gun(shade);
    p.poly(mirror(s.turret[0]), shade);
  });

  p.at(x, y, body, () => {
    const lx = Math.cos(LIGHT - body), ly = Math.sin(LIGHT - body);
    drawRunningGear(p, moving ? time * 1.7 : 0);
    p.block(s.deck, body, col.base, METAL);

    // Painted nose plate and flanks; the engine deck stays bare metal.
    const [[tipX, tipY], [noseX, noseY]] = s.deck[1];
    p.poly(mirror([[tipX, tipY], [noseX, noseY], [-0.19, 0.175]]), col.base);
    p.rect(-0.42, -0.15, 0.2, 0.3, '#2b3031');
    for (const gy of [-0.135, 0.015]) {
      p.rect(-0.405, gy, 0.17, 0.12, EDGE);
      for (let i = 0; i < 4; i++) p.rect(-0.395 + i * 0.042, gy, 0.02, 0.12, '#697173');
    }

    for (const side of [-1, 1]) {
      const lit = side * ly > 0;
      for (const [front, rear, cutF, cutR] of s.skirts) {
        const plate = [[front - cutF, side * 0.285], [front, side * 0.2], [rear, side * 0.2], [rear + cutR, side * 0.285]];
        p.path(plate);
        p.stroke(EDGE, 0.022);
        p.fill(col.base);
        p.poly([plate[0], plate[3], [rear + cutR * 0.65, side * 0.255], [front - cutF * 0.65, side * 0.255]], lit ? col.light : col.dark);
      }
      p.rect(0.42, side * 0.165 - 0.025, 0.035, 0.05, '#fff3c4'); // headlight
      p.rect(-0.475, side * 0.165 - 0.02, 0.02, 0.04, '#d8342c');
    }
    // Scuffs where the paint is worn to the metal, and soil thrown up on the rear skirts.
    for (const [a, b, c, d] of [[0.21, -0.23, 0.15, -0.25], [-0.03, 0.24, -0.1, 0.225], [0.23, 0.12, 0.19, 0.15]]) p.line(a, b, c, d, 'rgba(50,45,40,.6)', 0.013);
    for (const [a, b, r] of [[-0.36, 0.27, 0.035], [-0.28, -0.28, 0.03], [0.36, 0.28, 0.022]]) p.dot(a, b, r, 'rgba(92,66,38,.45)');
    const glow = ctx.createLinearGradient(lx * 0.45, ly * 0.45, -lx * 0.45, -ly * 0.45);
    glow.addColorStop(0, 'rgba(255,250,220,.16)');
    glow.addColorStop(0.5, 'rgba(255,250,220,0)');
    glow.addColorStop(1, 'rgba(8,16,26,.3)');
    p.rect(-0.47, -0.31, 0.94, 0.62, glow);
  });

  p.at(x + 0.035, y + 0.045, aim, () => p.poly(mirror(s.turret[0]), 'rgba(10,14,16,.45)'));
  p.at(x, y, aim, () => {
    const upper = Math.sin(LIGHT - aim) > 0 ? 1 : -1; // the side of the gun that faces the light
    gun(EDGE, 0.015);
    gun('#7b8485');
    p.box(0.27, -0.047, 0.17, 0.094, 0.015, '#596163'); // thermal sleeve
    for (const sx of [0.3, 0.355, 0.41]) p.rect(sx, -0.047, 0.012, 0.094, EDGE);
    p.rect(0.2, upper * 0.018 - 0.009, 0.37, 0.018, 'rgba(255,255,240,.5)');
    p.rect(0.585, -0.025, 0.015, 0.05, EDGE);

    p.block(s.turret, aim, col.base);
    ctx.save();
    p.path(mirror(s.turret[1]));
    ctx.clip();
    for (const stripe of s.stripes) p.rect(...stripe, col.stripe);
    ctx.restore();
    p.path(mirror(s.turret[1]));
    p.stroke(col.light, 0.01);

    const [hx, hy] = s.hatch, [ox, oy] = s.sight, [ax, ay] = s.antenna;
    p.dot(hx, hy, 0.062, EDGE);
    p.dot(hx, hy, 0.05, STEEL);
    p.dot(hx + Math.cos(LIGHT - aim) * 0.012, hy + Math.sin(LIGHT - aim) * 0.012, 0.03, '#879092');
    p.box(ox - 0.045, oy - 0.034, 0.09, 0.068, 0.012, EDGE);
    p.box(ox - 0.035, oy - 0.024, 0.045, 0.048, 0.008, STEEL);
    p.rect(ox + 0.018, oy - 0.022, 0.018, 0.044, '#8fe6ff');
    p.line(ax, ay, ax - 0.2, ay * 1.5, EDGE, 0.014);
    p.dot(ax, ay, 0.022, EDGE);
  });
  ctx.restore();
}

export function drawFieldWreck(ctx, { x, y, body, aim }, player, time) {
  const p = pen(ctx), s = SHAPES[player], col = PAINT[player];
  const star = (n, inner, outer, color) => p.poly(Array.from({ length: n }, (_, i) => {
    const a = body + i / n * TAU, r = i % 2 ? inner : outer - (i * 7 % 5) * 0.035;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  }), color);
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  const soot = ctx.createRadialGradient(x, y, 0.3, x, y, 0.82);
  soot.addColorStop(0, 'rgba(20,15,11,.7)');
  soot.addColorStop(1, 'rgba(30,22,14,0)');
  p.dot(x, y, 0.82, soot);
  star(34, 0.56, 0.7, 'rgba(18,14,11,.4)');

  p.at(x, y, body, () => {
    drawRunningGear(p, 0);
    p.rect(-0.48, -0.345, 0.96, 0.69, 'rgba(16,13,12,.6)');
    p.block(s.deck, body, '#2c2927', '#38332f');
    s.skirts.forEach(([front, rear, cutF, cutR], i) => {
      for (const side of [-1, 1]) {
        if ((i + (side > 0 ? 1 : 0)) % 3 === 0) continue; // blown off
        p.poly([[front - cutF, side * 0.285], [front, side * 0.2], [rear, side * 0.2], [rear + cutR, side * 0.285]], i === 1 ? col.dark : '#403a36');
      }
    });
    p.dot(-0.3, 0.02, 0.13, '#0d0b0a');
    for (const [a, b, c, d] of [[-0.42, -0.1, -0.2, 0.04], [-0.38, 0.12, -0.25, -0.09]]) p.line(a, b, c, d, '#6b6058', 0.018);
  });

  const tilt = aim + (player ? -0.5 : 0.5), tx = x + 0.07, ty = y - 0.05;
  p.at(tx + 0.06, ty + 0.08, tilt, () => p.poly(mirror(s.turret[0]), 'rgba(0,0,0,.5)'));
  p.at(tx, ty, tilt, () => {
    ctx.save();
    ctx.translate(0.2, 0);
    ctx.rotate(0.12); // the gun hangs loose in its mount
    p.rect(-0.05, -0.05, 0.4, 0.1, EDGE);
    p.rect(-0.05, -0.034, 0.39, 0.068, '#4b4541');
    p.rect(0.07, -0.047, 0.12, 0.094, '#35302d');
    ctx.restore();
    p.block(s.turret, tilt, '#3a3431', '#47403b');
    ctx.save();
    p.path(mirror(s.turret[1]));
    ctx.clip();
    ctx.globalAlpha = 0.6; // some paint survives, so it is still clear whose tank it was
    p.poly([[-0.4, -0.3], [0.02, -0.3], [-0.05, -0.08], [-0.12, -0.1], [-0.17, 0.02], [-0.4, 0.05]], col.base);
    ctx.restore();
    p.dot(...s.hatch, 0.065, '#0b0908');
    p.dot(...s.hatch, 0.035, `rgba(255,110,30,${0.55 + 0.3 * Math.sin(time * 5)})`);
  });

  for (let i = 0; i < 7; i++) {
    const a = body + i * 2.4, r = 0.3 + (i % 3) * 0.13;
    p.dot(x + Math.cos(a) * r, y + Math.sin(a) * r, 0.02, `rgba(255,130,45,${0.6 + 0.4 * Math.sin(time * 3 + i * 2)})`);
  }
  for (let i = 0; i < 5; i++) { // smoke drifts to the upper right and thins out
    const t = (time * 0.3 + i / 5) % 1;
    p.dot(x + t * 0.4 + Math.sin(i * 2.6 + t * 4) * 0.05, y - 0.05 - t * 0.75, 0.07 + t * 0.16, `rgba(52,48,46,${0.5 * Math.sin(t * Math.PI)})`);
  }
  ctx.restore();
}

export function drawTreads(ctx, tracks, maxLife) {
  const LEVELS = 8; // one path per fade level: cheap, and overlaps inside a path do not darken
  const bands = Array.from({ length: LEVELS }, () => [new Path2D(), new Path2D()]);
  tracks.forEach((t, i) => {
    // The previous print of the same tank is one of the last few; the other tank can never be this close.
    let prev;
    for (let j = i - 1; j >= Math.max(0, i - 4) && !prev; j--) {
      const o = tracks[j];
      if (Math.hypot(o.x - t.x, o.y - t.y) < 0.6 && Math.cos(o.body - t.body) > 0.3) prev = o;
    }
    const c = Math.cos(t.body), n = Math.sin(t.body);
    prev ??= { x: t.x - c * 0.16, y: t.y - n * 0.16, body: t.body };
    const pc = Math.cos(prev.body), pn = Math.sin(prev.body);
    const [band, links] = bands[Math.max(0, Math.min(LEVELS - 1, Math.floor(t.life / maxLife * LEVELS)))];
    for (const side of [-0.26, 0.26]) {
      const x1 = prev.x - pn * side, y1 = prev.y + pc * side, x2 = t.x - n * side, y2 = t.y + c * side;
      band.moveTo(x1, y1);
      band.lineTo(x2, y2);
      for (const k of [0.25, 0.75]) {
        const x = x1 + (x2 - x1) * k, y = y1 + (y2 - y1) * k;
        links.moveTo(x + n * 0.062, y - c * 0.062);
        links.lineTo(x - n * 0.062, y + c * 0.062);
      }
    }
  });
  ctx.save();
  bands.forEach(([band, links], i) => {
    const fade = Math.min(1, (i + 0.5) / LEVELS * 1.5);
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.14;
    ctx.strokeStyle = `rgba(62,43,24,${0.42 * fade})`;
    ctx.stroke(band);
    ctx.lineCap = 'butt';
    ctx.lineWidth = 0.038;
    ctx.strokeStyle = `rgba(28,19,10,${0.5 * fade})`;
    ctx.stroke(links);
  });
  ctx.restore();
}

export function drawFieldShell(ctx, { x, y, vx, vy }, color) {
  const p = pen(ctx);
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  p.at(x + 0.07, y + 0.12, Math.atan2(vy, vx), () => p.line(-0.09, 0, 0.07, 0, 'rgba(10,14,6,.4)', 0.13));
  p.at(x, y, Math.atan2(vy, vx), () => {
    const trail = ctx.createLinearGradient(-0.62, 0, 0, 0);
    trail.addColorStop(0, 'rgba(255,240,200,0)');
    trail.addColorStop(1, 'rgba(255,240,200,.85)');
    p.poly([[-0.62, 0], [-0.05, -0.075], [-0.05, 0.075]], trail);
    ctx.beginPath();
    ctx.moveTo(-0.17, -0.085);
    ctx.lineTo(0, -0.085);
    ctx.quadraticCurveTo(0.12, -0.075, 0.18, 0);
    ctx.quadraticCurveTo(0.12, 0.075, 0, 0.085);
    ctx.lineTo(-0.17, 0.085);
    ctx.closePath();
    p.stroke('#1d1a14', 0.05);
    p.fill('#fff6cc');
    p.rect(-0.17, -0.085, 0.16, 0.17, color);
    p.rect(-0.17, -0.05, 0.28, 0.04, 'rgba(255,255,255,.75)');
  });
  ctx.restore();
}

export function drawFieldMine(ctx, { x, y }, lit, color) {
  const p = pen(ctx);
  const ring = (r, wobble, n = 16) => Array.from({ length: n }, (_, i) => {
    const a = i / n * TAU + 0.2, d = r + (i * 5 % 7 / 7 - 0.4) * wobble;
    return [x + Math.cos(a) * d, y + Math.sin(a) * d];
  });
  ctx.save();
  ctx.lineJoin = 'round';
  p.poly(ring(0.35, 0.08), '#4a3420'); // dug-up soil
  p.poly(ring(0.32, 0.08).map(([a, b]) => [a - 0.015, b - 0.02]), '#775533');
  if (lit) {
    const glow = ctx.createRadialGradient(x, y, 0.2, x, y, 0.5);
    glow.addColorStop(0, 'rgba(255,60,40,.85)');
    glow.addColorStop(1, 'rgba(255,60,40,0)');
    p.dot(x, y, 0.5, glow);
  }
  p.dot(x + 0.015, y + 0.02, 0.265, '#20170e');
  p.path(ring(0.235, 0, 8));
  p.stroke(EDGE, 0.03);
  p.fill(color);
  p.poly(ring(0.16, 0, 8), EDGE);
  p.poly(ring(0.14, 0, 8), '#454b4b');
  ctx.beginPath();
  ctx.arc(x, y, 0.21, Math.PI * 0.95, Math.PI * 1.55);
  p.stroke('rgba(255,255,235,.55)', 0.022);
  // Soil that has slid back over the lower rim.
  p.poly([[0.29, 0.04], [0.2, 0.08], [0.17, 0.15], [0.08, 0.17], [0.03, 0.23], [-0.06, 0.21], [-0.1, 0.27], [0.06, 0.32], [0.22, 0.25]].map(([a, b]) => [x + a, y + b]), '#6b4b2c');
  for (const [a, b, r] of [[0.2, 0.14, 0.03], [0.05, 0.25, 0.026], [-0.27, -0.12, 0.03], [-0.2, 0.22, 0.024]]) p.dot(x + a, y + b, r, '#94704a');
  p.dot(x, y, 0.09, EDGE);
  if (lit) p.dot(x, y, 0.13, 'rgba(255,60,40,.6)');
  p.dot(x, y, 0.07, lit ? '#ff4a38' : '#5e1f1c');
  if (lit) p.dot(x - 0.015, y - 0.015, 0.035, '#fff0dc');
  ctx.restore();
}
