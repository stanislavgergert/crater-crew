// Palm Heat cars and gunners, seen from above. Units are tiles, the front points to +x at body = 0.
const TAU = Math.PI * 2;
const SUN = Math.atan2(-0.6, -0.8); // where the light comes from on screen: upper left

const PAINT = [
  { base: '#ff8b3d', dark: '#7a3410', light: '#ffc48f', stripe: '#fff0d6', stripes: [0], stripeW: 0.1 },
  { base: '#4fe3ac', dark: '#17614c', light: '#c3fbe3', stripe: '#0f5747', stripes: [-0.055, 0.055], stripeW: 0.05 },
];

// Outlines list one side only, front to rear, as [x, half width]; symmetric() mirrors them.
// wheels: [front x, rear x, half track, length]. gunX: where the gunner stands. creases: [x1, y1, x2, y2], mirrored.
const SHAPES = {
  blitz: {
    round: 0.05, wheels: [0.36, -0.36, 0.285, 0.2], gunX: -0.08,
    hull: [[0.56, 0.22], [0.53, 0.28], [0.3, 0.295], [-0.36, 0.295], [-0.54, 0.28], [-0.565, 0.22]],
    glass: [[0.23, 0.2], [0.17, 0.245], [-0.33, 0.245], [-0.41, 0.2]],
    roof: [[0.1, 0.165], [0.08, 0.195], [-0.26, 0.195], [-0.29, 0.165]],
    pillars: [-0.08], creases: [[0.27, 0.19, 0.52, 0.17], [-0.43, 0.2, -0.43, 0]],
    head: [0.525, 0.215, 0.045, 0.085], tail: [-0.545, 0.2, 0.03, 0.12], spoiler: [-0.52, 0.2, 0.04],
  },
  falkner: {
    round: 0.1, wheels: [0.33, -0.31, 0.265, 0.19], gunX: -0.1,
    hull: [[0.55, 0.15], [0.44, 0.25], [0.2, 0.265], [-0.05, 0.255], [-0.3, 0.285], [-0.45, 0.25], [-0.5, 0.15]],
    glass: [[0.12, 0.13], [0.04, 0.205], [-0.22, 0.21], [-0.43, 0.13]],
    roof: [[0.0, 0.12], [-0.03, 0.155], [-0.2, 0.155], [-0.27, 0.12]],
    pillars: [-0.17], creases: [[0.16, 0.12, 0.47, 0.07], [0.36, 0.2, 0.12, 0.215]],
    head: [0.455, 0.185, 0.08, 0.05], tail: [-0.462, 0.165, 0.03, 0.08],
  },
  sunspear: {
    round: 0.04, wheels: [0.33, -0.34, 0.275, 0.21], gunX: 0.04,
    hull: [[0.575, 0.07], [0.46, 0.2], [0.3, 0.265], [0.14, 0.235], [-0.06, 0.245], [-0.22, 0.3], [-0.48, 0.3], [-0.54, 0.24]],
    glass: [[0.32, 0.09], [0.2, 0.18], [-0.08, 0.19], [-0.2, 0.1]],
    roof: [[0.14, 0.11], [0.11, 0.135], [-0.06, 0.135], [-0.1, 0.1]],
    pillars: [], creases: [[0.53, 0.05, 0.36, 0.13], [-0.22, 0.17, -0.44, 0.2]],
    head: [0.4, 0.195, 0.1, 0.03], tail: [-0.52, 0.2, 0.025, 0.1],
    vents: [-0.26, -0.32, -0.38], intakes: true, spoiler: [-0.53, 0.31, 0.085],
  },
  brawler: {
    round: 0.045, wheels: [0.35, -0.36, 0.29, 0.22], gunX: -0.13,
    hull: [[0.575, 0.25], [0.55, 0.29], [0.3, 0.3], [0.04, 0.262], [-0.14, 0.27], [-0.28, 0.325], [-0.48, 0.315], [-0.575, 0.24]],
    glass: [[0.05, 0.19], [-0.01, 0.215], [-0.28, 0.215], [-0.38, 0.17]],
    roof: [[-0.04, 0.15], [-0.06, 0.17], [-0.23, 0.17], [-0.26, 0.15]],
    pillars: [], creases: [[0.13, 0.2, 0.53, 0.2], [-0.4, 0.2, -0.4, 0]],
    head: [0.545, 0.2, 0.03, 0.07], tail: [-0.55, 0.16, 0.03, 0.14], scoop: true,
  },
};

// All parts are [x, y, length, width, colour] in the aim frame; every muzzle ends at x = 0.6.
const STEEL = '#4b4f5e', BLACK = '#23242d', WOOD = '#a5633a';
const GUNS = {
  pistol: { hands: [0.46, 0.45], parts: [[0.43, 0, 0.05, 0.085, BLACK], [0.42, -0.028, 0.18, 0.056, STEEL]] },
  smg: { hands: [0.37, 0.5], parts: [[0.52, -0.018, 0.08, 0.036, BLACK], [0.425, 0, 0.042, 0.17, BLACK], [0.33, -0.045, 0.21, 0.09, STEEL]] },
  rifle: {
    hands: [0.29, 0.45], mag: true,
    parts: [[0.12, -0.034, 0.12, 0.068, WOOD], [0.46, -0.013, 0.14, 0.026, BLACK], [0.565, -0.024, 0.02, 0.048, BLACK],
      [0.38, -0.031, 0.12, 0.062, WOOD], [0.22, -0.036, 0.17, 0.072, STEEL]],
  },
};

export function drawCar(ctx, { car, weapon, player, body, aim, alive, time, moving }) {
  const s = SHAPES[car], paint = PAINT[player];
  const t = moving && alive ? time : 0;

  const fill = (color) => { ctx.fillStyle = color; ctx.fill(); };
  const stroke = (color, width) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
  const rect = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const box = (x, y, w, h, r, color) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); fill(color); };
  const dot = (x, y, r, color) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); fill(color); };
  const lines = (list) => { ctx.beginPath(); for (const [a, b, c, d] of list) { ctx.moveTo(a, b); ctx.lineTo(c, d); } };
  const bothSides = (list) => list.flatMap(([a, b, c, d]) => [[a, b, c, d], [a, -b, c, -d]]);
  const symmetric = (half, r, dent = 0) => {
    const pts = [...half, ...half.map(([x, y]) => [x, -y]).reverse()]
      .map(([x, y], i) => [x * (1 - dent * (i * 7 % 5) / 4), y * (1 - dent * (i * 3 % 4) / 2)]);
    ctx.beginPath();
    ctx.moveTo((pts[0][0] + pts.at(-1)[0]) / 2, (pts[0][1] + pts.at(-1)[1]) / 2);
    pts.forEach(([x, y], i) => ctx.arcTo(x, y, ...pts[(i + 1) % pts.length], r));
    ctx.closePath();
  };

  const [frontX, rearX, track, wheelL] = s.wheels;
  const wheels = () => {
    for (const x of [frontX, rearX]) for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(x, side * track);
      if (!alive) ctx.rotate(side * x);
      box(-wheelL / 2, -0.045, wheelL, 0.09, 0.025, '#17151c');
      rect(-wheelL * 0.3, side * 0.025 - 0.006, wheelL * 0.6, 0.012, '#5c5963');
      ctx.restore();
    }
  };

  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.save();
  ctx.rotate(body);
  if (alive) drawBody(); else drawWreck();
  ctx.restore();
  if (alive) drawGunner();
  ctx.restore();

  function drawBody() {
    ctx.translate(0, Math.sin(t * 24) * 0.006);
    const lx = Math.cos(SUN - body), ly = Math.sin(SUN - body); // sun direction seen from the car
    wheels();
    symmetric(s.hull, s.round);
    fill(paint.dark);
    stroke('#2a1620', 0.022);

    ctx.save();
    ctx.clip();
    ctx.save();
    ctx.scale(0.965, 0.93);
    symmetric(s.hull, s.round);
    fill(paint.base);
    ctx.restore();
    for (const y of paint.stripes) rect(-0.6, y - paint.stripeW / 2, 1.2, paint.stripeW, paint.stripe);
    const glow = ctx.createLinearGradient(lx * 0.36, ly * 0.36, -lx * 0.36, -ly * 0.36);
    glow.addColorStop(0, 'rgba(255,226,150,.5)');
    glow.addColorStop(0.45, 'rgba(255,200,120,0)');
    glow.addColorStop(1, 'rgba(70,20,70,.42)');
    rect(-0.6, -0.35, 1.2, 0.7, glow);

    lines(bothSides(s.creases));
    stroke('rgba(50,15,35,.4)', 0.012);
    for (const x of s.vents ?? []) box(x, -0.12, 0.03, 0.24, 0.01, '#2a2230');
    if (s.intakes) for (const y of [-0.235, 0.205]) box(-0.2, y, 0.11, 0.03, 0.015, '#2a2230');

    ctx.save(); // shadow that the cabin throws on the bodywork
    ctx.translate(-lx * 0.045, -ly * 0.045);
    symmetric(s.glass, 0.04);
    fill('rgba(50,12,45,.35)');
    ctx.restore();
    ctx.restore();

    for (const side of [-1, 1]) {
      const [hx, hy, hl, hw] = s.head, [rx, ry, rl, rw] = s.tail;
      box(hx - hl / 2, side * hy - hw / 2, hl, hw, 0.014, '#fff6cf');
      box(rx - rl / 2, side * ry - rw / 2, rl, rw, 0.01, '#e0202f');
    }

    symmetric(s.glass, 0.04);
    fill('#28304a');
    stroke('#1c1524', 0.012);
    ctx.save();
    ctx.clip();
    const sky = ctx.createLinearGradient(lx * 0.32, ly * 0.32, 0, 0); // sunset reflected in the glass
    sky.addColorStop(0, 'rgba(255,170,120,.75)');
    sky.addColorStop(1, 'rgba(150,120,190,.1)');
    rect(-0.6, -0.35, 1.2, 0.7, sky);
    lines(bothSides(s.pillars.map((x) => [x, 0.15, x, 0.3])));
    stroke(paint.dark, 0.022);
    ctx.restore();
    symmetric(s.roof, 0.03);
    fill(paint.base);
    ctx.save();
    ctx.clip();
    for (const y of paint.stripes) rect(-0.6, y - paint.stripeW / 2, 1.2, paint.stripeW, paint.stripe);
    ctx.restore();
    symmetric(s.roof, 0.03);
    stroke(paint.light, 0.01);
    box(s.gunX - 0.075, -0.07, 0.15, 0.14, 0.035, '#1d1826'); // roof opening

    if (s.scoop) {
      box(0.14, -0.1, 0.28, 0.2, 0.035, paint.dark);
      box(0.14, -0.085, 0.25, 0.17, 0.03, paint.base);
      box(0.375, -0.078, 0.036, 0.156, 0.01, '#1d1826');
    }
    if (s.spoiler) {
      const [x, half, w] = s.spoiler;
      box(x - w / 2 - lx * 0.03, -half - ly * 0.03, w, half * 2, 0.012, 'rgba(50,12,45,.4)');
      box(x - w / 2, -half, w, half * 2, 0.012, paint.dark);
      box(x - w / 2, -half + 0.012, w * 0.6, half * 2 - 0.024, 0.01, paint.base);
    }
  }

  function drawWreck() {
    wheels();
    symmetric(s.hull, 0.02, 0.12);
    fill('#2b2629');
    stroke('#0f0c0f', 0.024);
    ctx.save();
    ctx.clip();
    ctx.globalAlpha = 0.35; // a little paint survives, so it is still clear whose car it was
    rect(-0.6, 0.1, 0.42, 0.3, paint.base);
    rect(0.24, -0.4, 0.2, 0.26, paint.base);
    ctx.globalAlpha = 1;
    for (const [x, y, r] of [[0.32, 0.02, 0.17], [-0.42, 0.06, 0.15], [-0.2, 0.22, 0.12], [0.2, -0.2, 0.1]]) dot(x, y, r, 'rgba(12,9,12,.6)');
    ctx.restore();
    symmetric(s.glass, 0.02, 0.1);
    fill('#0c0a0d');
    symmetric(s.roof, 0.02, 0.22);
    fill('#3d3638');
    lines([[0.5, -0.12, 0.34, 0.03], [0.34, 0.03, 0.42, 0.16], [0.34, 0.03, 0.24, -0.06], [-0.48, 0.1, -0.4, -0.08], [-0.16, -0.1, -0.06, 0.09]]);
    stroke('#655a58', 0.014);
    for (const [x, y] of [[0.3, 0.1], [0.38, -0.06], [-0.44, -0.12], [-0.3, 0.17]]) dot(x, y, 0.014, '#ff7a2e');
  }

  function drawGunner() {
    const gun = GUNS[weapon], rel = aim - body, side = Math.sin(rel);
    // Slides from one window over the roof opening to the other as the aim crosses the car's axis.
    const px = s.gunX + 0.05 * Math.cos(rel), py = 0.27 * side * (1.5 - 0.5 * side * side);
    const sway = Math.sin(t * 9) * 0.01;

    ctx.save(); // waist, coming out of the window
    ctx.rotate(body);
    lines([[s.gunX, py * 0.75, px, py]]);
    stroke('#1c1822', 0.17);
    stroke('#3b3546', 0.145);
    ctx.restore();

    ctx.rotate(aim);
    // The same point in the aim frame, where the weapon lies on y = 0.
    const gx = px * Math.cos(rel) + py * side, gy = py * Math.cos(rel) - px * side + sway;
    const torso = () => { ctx.beginPath(); ctx.ellipse(gx, gy, 0.075, 0.13, 0, 0, TAU); };
    const arms = () => {
      ctx.beginPath();
      for (const [i, end] of [[1, gun.hands[0]], [-1, gun.hands[1]]]) {
        const sy = gy + i * 0.1;
        ctx.moveTo(gx + 0.01, sy);
        ctx.quadraticCurveTo((gx + end) / 2 - 0.02, sy + i * 0.035, end, i * 0.02);
      }
    };
    torso();
    stroke('#1c1822', 0.03);
    arms();
    stroke('#1c1822', 0.085);
    torso();
    fill('#5a526c');
    arms();
    stroke('#6f6684', 0.058);

    ctx.save();
    ctx.scale(1, 1.2); // a little chunky, so the weapons still read at 48 pixels per tile
    const mag = () => { ctx.beginPath(); ctx.moveTo(0.36, 0.02); ctx.quadraticCurveTo(0.365, 0.09, 0.42, 0.125); };
    if (gun.mag) { mag(); stroke('#0f0e14', 0.066); }
    for (const [x, y, w, h] of gun.parts) box(x - 0.011, y - 0.011, w + 0.011, h + 0.022, 0.014, '#0f0e14');
    if (gun.mag) { mag(); stroke(BLACK, 0.044); }
    for (const [x, y, w, h, color] of gun.parts) {
      box(x, y, w, h, 0.008, color);
      rect(x + 0.006, y + h * 0.18, w - 0.012, h * 0.16, 'rgba(255,225,180,.4)');
    }
    ctx.restore();
    for (const [i, x] of gun.hands.entries()) dot(x, i ? -0.022 : 0.022, 0.03, '#d8cfc4'); // work gloves

    // Player 0 wears a cap with the brim forward, player 1 a bandana with its knot at the back.
    const hx = gx + 0.015;
    dot(hx - 0.045, gy, 0.082, '#332d3e'); // hood lying on the back
    if (player) {
      lines([[hx - 0.07, gy, hx - 0.15, gy - 0.045], [hx - 0.07, gy, hx - 0.145, gy + 0.05]]);
      stroke('#1c1822', 0.05);
      stroke(paint.base, 0.028);
    } else {
      ctx.beginPath();
      ctx.ellipse(hx + 0.055, gy, 0.075, 0.066, 0, 0, TAU);
      fill(paint.dark);
      stroke('#1c1822', 0.014);
    }
    dot(hx, gy, 0.094, '#1c1822');
    dot(hx, gy, 0.08, paint.base);
    dot(hx + Math.cos(SUN - aim) * 0.022, gy + Math.sin(SUN - aim) * 0.022, 0.05, paint.light);
    if (player) for (const [x, y] of [[0.04, 0.03], [0.045, -0.025], [-0.01, 0.052], [-0.015, -0.05], [-0.045, 0.01]]) dot(hx + x, gy + y, 0.009, paint.dark);
    else dot(hx, gy, 0.014, paint.dark);
  }
}
