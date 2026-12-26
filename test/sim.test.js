import test from 'node:test';
import assert from 'node:assert/strict';
import { W, H, DT, TANK_R, WIN_SCORE, createGame, step, snapshot, fits, moveShell } from '../src/sim.js';
import { CARS, WEAPONS, DEFAULT_PICK } from '../src/loadout.js';

// Pads a small map with floor to the full arena size.
const level = (...rows) => ({ name: 'T', map: Array.from({ length: H }, (_, y) => (rows[y] ?? '').padEnd(W, '.')) });
const run = (g, n, inputs) => {
  const events = [];
  for (let i = 0; i < n; i++) {
    step(g, inputs);
    events.push(...g.events);
  }
  return events;
};
const play = (...levels) => {
  const g = createGame({ levels, seed: 1 });
  run(g, 150);
  assert.equal(g.phase, 'play');
  return g;
};
const hood = (map, car = 'falkner', weapon = 'pistol') => {
  const pick = { car, weapon }, g = createGame({ levels: [map], seed: 1, mode: 'hood', picks: [pick, pick] });
  run(g, 150);
  return g;
};
const CORE_EVENTS = ['phase', 'fire', 'bounce', 'pop', 'mine', 'death', 'boom', 'break'];
const speedOf = o => Math.hypot(o.vx, o.vy);
const count = (events, type) => events.filter(e => e.type === type).length;
const shoot = aim => [{ mx: 0, my: 0, aim, fire: true, mine: false }];
const shell = (g, x, y, vx, vy) => g.shells.push({ id: g.nextId++, x, y, vx, vy, owner: 0, bounces: 0 });
const kill = (g, i) => shell(g, g.tanks[i].x, g.tanks[i].y, 1, 0);

test('a shell bounces once at the mirrored angle, then breaks', () => {
  const g = play(level('', '1', '', '', '', '', '', '', '2'));
  const events = run(g, 1, shoot(-0.5));
  const { vx, vy } = g.shells[0];
  while (!count(events, 'bounce')) events.push(...run(g, 1));
  assert.ok(Math.abs(g.shells[0].vx - vx) < 1e-9 && Math.abs(g.shells[0].vy + vy) < 1e-9);
  events.push(...run(g, 600));
  assert.equal(count(events, 'bounce'), 1);
  assert.equal(count(events, 'pop'), 1);
  assert.equal(g.shells.length, 0);
});

test('seams between wall tiles never flip the wrong axis', () => {
  const { map } = level('', '', '', '', '', '#'.repeat(W));
  for (let i = 0; i < 400; i++) {
    const p = { x: 1 + i * 0.0137, y: 4.5, vx: 3, vy: 0.3 + i * 0.01 };
    let n = 0;
    while (!n) n = moveShell(map, p, 0.01);
    assert.ok(n === 1 && p.vx === 3 && p.vy < 0, `start ${i}`);
  }
});

test('a tank slides along a wall without catching on seams', () => {
  const g = play(level('', '1', '#'.repeat(W), '2'));
  run(g, 60, [{ mx: 1, my: 1 }]);
  assert.ok(Math.abs(g.tanks[0].y - 1.6) < 1e-6);
  assert.ok(Math.abs(g.tanks[0].x - 0.5 - 3.2 * Math.SQRT1_2) < 1e-6);
});

test('touching shells cancel each other', () => {
  const g = play(level('1', '2'));
  shell(g, 5, 8, 10, 0);
  shell(g, 8, 8, -10, 0);
  assert.equal(count(run(g, 30), 'pop'), 2);
  assert.equal(g.shells.length, 0);
});

test('a shell spares its owner until it has bounced', () => {
  const g = play(level('1', '', '2'));
  assert.equal(count(run(g, 200, shoot(0)), 'death'), 0);
  assert.equal(count(run(g, 300), 'death'), 1);
  assert.equal(g.tanks[0].alive, false);
});

test('at most five live shells, and none through a wall', () => {
  const g = play(level('', '1', '', '', '2'));
  let most = 0;
  for (let i = 0; i < 120; i++) {
    run(g, 1, shoot(0));
    most = Math.max(most, g.shells.length);
  }
  assert.equal(most, 5);

  const blocked = play(level('####', '#1#2', '####'));
  run(blocked, 60, [{ mx: 1, my: 0 }]);
  assert.equal(count(run(blocked, 1, shoot(0)), 'pop'), 1);
  assert.equal(blocked.shells.length, 0);
  assert.ok(blocked.tanks[0].alive);
});

test('a mine spares its driving owner, chains, breaks a pod and kills', () => {
  const g = play(level('', '', '', '', '....x', '...1..2'));
  run(g, 1, [{ mine: true }]);
  run(g, 40, [{ mx: -1, my: 0 }]);
  assert.equal(g.mines.length, 1);
  g.mines.push({ id: 99, x: 5, y: 5.5, fuse: 10, owner: g.tanks[0].id });
  g.mines[0].fuse = 0.001;
  const events = run(g, 1);
  assert.equal(count(events, 'boom'), 2);
  assert.equal(count(events, 'break'), 1);
  assert.equal(g.grid[4][4], '.');
  assert.deepEqual(events.filter(e => e.type === 'death').map(e => e.kind), ['p2']);
});

test('a mine goes off for the opponent but not for its owner', () => {
  const g = play(level('1', '', '', '', '', '2'));
  g.mines.push({ id: 99, x: 0.9, y: 0.5, fuse: 8, owner: g.tanks[0].id });
  assert.equal(count(run(g, 60), 'boom'), 0);
  g.mines[0].owner = g.tanks[1].id;
  assert.equal(count(run(g, 1), 'boom'), 1);
});

test('a round win scores once, after the draw window', () => {
  const g = play(level('1', '', '', '2'));
  kill(g, 1);
  run(g, 60);
  assert.deepEqual([g.phase, g.scores, g.winner], ['play', [0, 0], null]);
  const events = run(g, 1);
  assert.deepEqual([g.phase, g.scores, g.winner], ['roundover', [1, 0], 0]);
  assert.deepEqual(events, [{ type: 'phase', x: 0, y: 0, phase: 'roundover' }]);
  run(g, 149);
  assert.deepEqual([g.phase, g.scores], ['roundover', [1, 0]]);
  run(g, 1);
  assert.deepEqual([g.phase, g.round, g.scores, g.winner], ['intro', 1, [1, 0], null]);
});

test('two deaths within the window are a draw', () => {
  const g = play(level('1', '', '', '2'));
  kill(g, 0);
  run(g, 50);
  kill(g, 1);
  run(g, 11);
  assert.deepEqual([g.phase, g.scores, g.winner], ['roundover', [0, 0], -1]);
});

test('each round swaps sides, takes the next arena and restores the grid', () => {
  const arenas = ['A', 'B', 'C'].map(name => ({ ...level('1..x', '', '', '...2'), name }));
  const g = createGame({ levels: arenas, seed: 5 });
  const names = [];
  for (let r = 0; r < 4; r++) {
    names.push(g.arenaName);
    assert.deepEqual(g.tanks.map(t => [t.kind, t.y]), r % 2 ? [['p1', 3.5], ['p2', 0.5]] : [['p1', 0.5], ['p2', 3.5]]);
    assert.equal(g.grid[0].slice(0, 4), '...x');
    run(g, 150);
    g.mines.push({ id: 99, x: 3, y: 1, fuse: 0, owner: 0 });
    kill(g, r % 2);
    run(g, 61 + 150);
  }
  assert.equal(new Set(names.slice(0, 3)).size, 3);
  assert.equal(names[3], names[0]);
});

test('first to five ends the match for good', () => {
  const g = createGame({ levels: [level('1', '', '', '2')], seed: 1 });
  for (let r = 0; r < WIN_SCORE; r++) {
    assert.equal(g.phase, 'intro');
    run(g, 150);
    kill(g, 0);
    run(g, 61 + 150);
  }
  assert.deepEqual([g.phase, g.scores, g.winner], ['matchover', [0, WIN_SCORE], 1]);
  run(g, 600, shoot(0));
  assert.deepEqual([g.phase, g.scores, g.winner, g.round], ['matchover', [0, WIN_SCORE], 1, WIN_SCORE - 1]);
});

test('bad input is harmless', () => {
  const g = play(level('', '', '....1....2'));
  const { x, y, aim } = g.tanks[0];
  const bad = [undefined, null, 7, [], [null], ['x'], [{ mx: NaN, my: Infinity, aim: NaN, fire: 1, mine: 'yes' }], [{ mx: '1', aim: {} }]];
  for (const inputs of bad) step(g, inputs);
  assert.deepEqual([g.tanks[0].x, g.tanks[0].y, g.tanks[0].aim], [x, y, aim]);
  assert.equal(g.shells.length + g.mines.length, 0);
  step(g, [{ mx: 1e9, my: 0, aim: 1e300 }]);
  assert.ok(Math.abs(g.tanks[0].x - x - 3.2 * DT) < 1e-9);
  assert.ok(Math.abs(g.tanks[0].aim) <= Math.PI);
});

test('snapshot has only the contract fields', () => {
  const g = play(level('1', '', '', '2'));
  run(g, 1, [{ aim: 1.23456, fire: true, mine: true }]);
  const s = snapshot(g);
  assert.deepEqual(Object.keys(s).sort(), ['arenaName', 'chasers', 'drops', 'events', 'grid', 'impacts', 'mines', 'mode', 'phase', 'phaseT', 'round', 'scores', 'shells', 'tanks', 'tick', 'winner']);
  assert.deepEqual(Object.keys(s.tanks[0]), ['id', 'kind', 'x', 'y', 'body', 'aim', 'alive', 'car', 'weapon', 'power', 'stun', 'boost']);
  assert.deepEqual(Object.keys(s.shells[0]), ['id', 'x', 'y', 'vx', 'vy', 'owner']);
  assert.deepEqual(Object.keys(s.mines[0]), ['id', 'x', 'y', 'vx', 'vy', 'fuse', 'owner']);
  assert.deepEqual([s.mode, s.tanks[0].car, s.tanks[0].weapon, s.mines[0].vx, s.events[0].weapon], ['moon', null, null, 0, null]);
  assert.equal(s.tanks[0].aim, 1.235);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
});

test('long random soak: no NaN, nothing inside walls or pits, and repeatable', () => {
  const arena = level(
    '......................',
    '.1....#.........#.....',
    '......#..x......#.....',
    '...##....ooo....x.....',
    '...#.............##...',
    '..........##......#...',
    '..........##..........',
    '.xx......12.......xx..',
    '..........##..........',
    '...#......##..........',
    '...##.............#...',
    '.....x....ooo....##...',
  );
  const soak = seed => {
    let g = createGame({ levels: [arena], seed }), r = seed, matches = 0;
    const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
    const inputs = [{}, {}], seen = new Set();
    for (let i = 0; i < 100000; i++) {
      for (const n of [0, 1]) {
        if (rnd() < 0.05) inputs[n] = { mx: rnd() * 2 - 1, my: rnd() * 2 - 1, aim: rnd() * 7 };
        inputs[n].fire = rnd() < 0.03;
        inputs[n].mine = rnd() < 0.005;
      }
      step(g, inputs);
      for (const e of g.events) seen.add(e.type);
      const [a, b] = g.tanks;
      for (const t of g.tanks) {
        assert.ok(Number.isFinite(t.x + t.y + t.aim + t.body));
        assert.ok(fits(g.grid, t.x, t.y), `${t.kind} at ${t.x},${t.y} on tick ${i}`);
      }
      if (a.alive && b.alive) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 2 * TANK_R - 1e-5);
      for (const s of g.shells) {
        assert.ok(s.x > 0 && s.x < W && s.y > 0 && s.y < H && !'#x'.includes(g.grid[s.y | 0][s.x | 0]));
      }
      if (g.phase === 'matchover') {
        matches++;
        g = createGame({ levels: [arena], seed: i });
      }
    }
    assert.ok(matches > 0);
    assert.ok(CORE_EVENTS.every(type => seen.has(type)), [...seen].join());
    return snapshot(g);
  };
  assert.deepEqual(soak(7), soak(7));
  soak(8);
});

// ---- Palm Heat ----

const open = level('', '', '', '1', '', '', '', '', '', '', '', '2');

test('hood: picks are cleaned and changes wait for the next round', () => {
  const g = createGame({ levels: [open], seed: 1, mode: 'hood', picks: [{ car: 'toString', weapon: 7 }, null] });
  const loadouts = () => snapshot(g).tanks.map(({ car, weapon }) => ({ car, weapon }));
  assert.deepEqual(loadouts(), [DEFAULT_PICK, DEFAULT_PICK]);
  g.picks = [{ car: 'blitz', weapon: 'smg' }];
  run(g, 150);
  assert.deepEqual(loadouts(), [DEFAULT_PICK, DEFAULT_PICK]);
  kill(g, 0);
  run(g, 61 + 150);
  assert.deepEqual(loadouts(), [{ car: 'blitz', weapon: 'smg' }, DEFAULT_PICK]);
});

test('hood: cars reach their speed, and low grip slides further', () => {
  const slide = car => {
    const g = hood(open, car), t = g.tanks[0];
    run(g, 120, [{ mx: 1, my: 0 }]);
    assert.ok(Math.abs(speedOf(t) / DT - CARS[car].speed) < 0.02, car);
    const { x } = t;
    run(g, 120);
    assert.ok(speedOf(t) / DT < 0.01);
    return t.x - x;
  };
  const slides = Object.keys(CARS).sort((a, b) => CARS[b].grip - CARS[a].grip).map(slide);
  assert.deepEqual(slides, [...slides].sort((a, b) => a - b));
  assert.ok(slides[0] > 0.3 && slides.at(-1) > 2 * slides[0]);
});

test('hood: a wall kills only the speed into it', () => {
  const g = hood(level('', '1', '#'.repeat(W), '2'), 'brawler'), t = g.tanks[0];
  run(g, 90, [{ mx: 1, my: 1 }]);
  assert.ok(Math.abs(t.vy) < 1e-9 && t.vx / DT > 4);
  run(g, 1, [{ mx: 0, my: -1 }]);
  assert.ok(t.vy < 0, 'leaves the wall at once');
});

test('hood: every weapon keeps its bounces, max and reload', () => {
  for (const [weapon, gun] of Object.entries(WEAPONS)) {
    const box = level('', '1', '', '', '', '2'), lone = hood(box, 'blitz', weapon);
    const events = run(lone, 1, shoot(-0.7));
    assert.equal(events[0].weapon, weapon);
    assert.ok(Math.abs(speedOf(lone.shells[0]) - gun.speed) < 1e-9);
    lone.tanks[0].burst = 0;
    while (lone.shells.length) events.push(...run(lone, 1));
    assert.equal(count(events, 'bounce'), gun.bounces, weapon);

    const g = hood(level('', '1', '', '', '', '2'), 'blitz', weapon);
    let most = 0, last = -Infinity;
    for (let i = 0; i < 200; i++) {
      const pull = g.tanks[0].reload <= DT && g.shells.length < gun.max;
      if (count(run(g, 1, shoot(0)), 'fire') && pull) {
        assert.ok((i - last) * DT > gun.reload - 1e-6, weapon);
        last = i;
      }
      most = Math.max(most, g.shells.length);
    }
    assert.equal(most, gun.max, weapon);
  }
});

test('hood: an SMG burst follows the aim, spreads a little and is repeatable', () => {
  const burst = () => {
    const g = hood(open, 'blitz', 'smg'), angles = [];
    for (let i = 0; i < 20; i++) {
      const aim = i ? 0.8 : 0;
      if (count(run(g, 1, [{ aim, fire: i === 0 }]), 'fire')) {
        const s = g.shells.at(-1);
        angles.push(Math.atan2(s.vy, s.vx));
        assert.ok(Math.abs(angles.at(-1) - aim) <= WEAPONS.smg.spread);
      }
    }
    return angles;
  };
  const angles = burst();
  assert.equal(angles.length, 3);
  assert.notEqual(angles[1], angles[2]);
  assert.deepEqual(burst(), angles);
});

test('hood: a burst ends with its shooter, at the bullet limit and with the round', () => {
  const dead = hood(open, 'blitz', 'smg');
  run(dead, 1, shoot(0));
  kill(dead, 0);
  assert.equal(count(run(dead, 30), 'fire'), 0);

  const full = hood(open, 'blitz', 'smg');
  for (let i = 0; i < 5; i++) shell(full, 2 + i, 8, 0.01, 0);
  for (const s of full.shells) s.owner = full.tanks[0].id;
  assert.equal(count(run(full, 1, shoot(0)), 'fire'), 1);
  full.shells.length = 0;
  full.tanks[0].reload = 9;
  full.tanks[0].burst = 2;
  for (let i = 0; i < 6; i++) shell(full, 2 + i, 8, 0.01, 0);
  for (const s of full.shells) s.owner = full.tanks[0].id;
  run(full, 1);
  full.shells.length = 0;
  assert.equal(count(run(full, 30), 'fire'), 0);

  const next = hood(open, 'blitz', 'smg');
  kill(next, 1);
  run(next, 60);
  run(next, 1, shoot(0));
  assert.equal(next.phase, 'roundover');
  assert.equal(count(run(next, 150 + 150 + 30), 'fire'), 0);
});

test('hood: rifle bullets never tunnel through each other, cars or walls', () => {
  for (let i = 0; i < 60; i++) {
    const g = hood(open), off = i / 300;
    shell(g, 5 + off, 7, 12, 0);
    shell(g, 9, 7.02, -12, 0);
    assert.equal(count(run(g, 15), 'pop'), 2, `bullets ${i}`);
    shell(g, g.tanks[1].x + 2 + off, g.tanks[1].y + 0.4, -12, 0);
    assert.equal(count(run(g, 15), 'death'), 1, `car ${i}`);
    const p = { x: 1.5 + off, y: 1.5, vx: 12, vy: 0.5 };
    let n = 0;
    for (let k = 0; !n && k < 200; k++) n = moveShell(level('....#', '....#', '....#').map, p, DT / 4);
    assert.ok(n === 1 && p.x < 3.9 + 1e-9, `wall ${i}`);
  }
});

test('hood: a blocked barrel fizzles, and own bullets are safe until they bounce', () => {
  const blocked = hood(level('####', '#1#2', '####'), 'blitz', 'rifle');
  run(blocked, 60, [{ mx: 1, my: 0 }]);
  const events = run(blocked, 1, shoot(0));
  assert.deepEqual([count(events, 'fire'), count(events, 'pop'), blocked.shells.length], [1, 1, 0]);

  const g = hood(open, 'brawler', 'rifle'), out = run(g, 1, shoot(0));
  while (!count(out, 'bounce')) out.push(...run(g, 1, [{ mx: 1, my: 0 }]));
  assert.equal(count(out, 'death'), 0);
  assert.equal(count(run(g, 120, [{ mx: 0, my: 0 }]), 'death'), 1);
});

test('hood: a grenade rolls, slows down and goes off after 1.6 s, not by proximity', () => {
  const g = hood(open), other = g.tanks[1];
  assert.equal(count(run(g, 1, [{ aim: 0, mine: true }]), 'mine'), 1);
  const m = g.mines[0], start = m.x;
  assert.ok(m.vx > 6.8 && m.vx < 7);
  run(g, 60);
  other.x = m.x + 0.3;
  other.y = m.y;
  assert.equal(count(run(g, 30), 'boom'), 0);
  assert.ok(m.vx < 2 && m.x - start > 4);
  const events = run(g, 6);
  assert.deepEqual([count(events, 'boom'), count(events, 'death')], [1, 1]);
  assert.ok(g.tanks[0].alive);
});

test('hood: a bullet sets a grenade off, and at most two are live', () => {
  const g = hood(open);
  for (let i = 0; i < 4; i++) run(g, 10, [{ aim: 1, mine: true }]);
  assert.equal(g.mines.length, 2);
  const m = g.mines[0];
  shell(g, m.x, m.y, 1, 0);
  assert.ok(count(run(g, 1), 'boom') >= 1);
});

test('hood: your own bullets pass through your grenade, the opponent\'s set it off', () => {
  for (const weapon of Object.keys(WEAPONS)) {
    const g = hood(open, 'falkner', weapon);
    run(g, 1, [{ aim: 0, mine: true }]);
    run(g, 6);
    const events = run(g, 30, [{ aim: 0, fire: true }]);
    assert.ok(count(events, 'fire') > 0);
    assert.equal(count(events, 'boom'), 0);
    const m = g.mines[0];
    g.shells = []; // or the new bullet may hit one of these first
    g.shells.push({ id: g.nextId++, x: m.x, y: m.y, vx: 1, vy: 0, owner: g.tanks[1].id, bounces: 0 });
    assert.equal(count(run(g, 1), 'boom'), 1);
  }
});

test('hood: a grenade thrown at a wall comes back and can kill the thrower, over a pool it flies on', () => {
  for (const c of 'x#') {
    const row = `#1${c}...`, g = hood(level(c.repeat(6), row, c.repeat(6), '', '', '', '2'));
    run(g, 30, [{ mx: 1, my: 0 }]);
    run(g, 1, [{ aim: 0.3, mine: true }]);
    for (let i = 0; i < 90; i++) {
      const [m] = g.mines;
      assert.equal(g.grid[Math.floor(m.y)][Math.floor(m.x)], '.');
      run(g, 1);
    }
    assert.deepEqual(run(g, 6).filter(e => e.type === 'death').map(e => e.kind), ['p1']);
  }
  const pool = hood(level('', '1oo', '', '', '', '2'));
  run(pool, 1, [{ aim: 0, mine: true }]);
  run(pool, 60);
  assert.ok(pool.mines[0].x > 3.5);
});

test('hood: soak over every car and weapon pair', () => {
  const street = level(
    '......................',
    '.1....#.........#.....',
    '......#..x......#.....',
    '...##....ooo....x.....',
    '...#.............##...',
    '..........##......#...',
    '..........##..........',
    '.xx...............xx..',
    '..........##..........',
    '...#......##..........',
    '...##.............#...',
    '.....x....ooo....##...',
    '......................',
    '....................2.',
  );
  const pairs = Object.keys(CARS).flatMap(car => Object.keys(WEAPONS).map(weapon => ({ car, weapon })));
  const seen = new Set();
  const soak = (first, second, seed) => {
    const create = s => createGame({ levels: [street], seed: s, mode: 'hood', picks: [first, second] });
    let g = create(seed), r = seed;
    const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
    const inputs = [{}, {}];
    for (let i = 0; i < 10000; i++) {
      for (const n of [0, 1]) {
        if (rnd() < 0.04) inputs[n] = { mx: rnd() * 3 - 1.5, my: rnd() * 3 - 1.5, aim: rnd() * 7 };
        if (rnd() < 0.002) inputs[n] = { mx: NaN, my: -Infinity, aim: 'x' };
        inputs[n].fire = rnd() < 0.08;
        inputs[n].mine = rnd() < 0.01;
      }
      step(g, inputs);
      for (const e of g.events) seen.add(e.type);
      const [a, b] = g.tanks;
      for (const t of g.tanks) {
        assert.ok(Number.isFinite(t.x + t.y + t.vx + t.vy + t.aim + t.body));
        assert.ok(fits(g.grid, t.x, t.y), `${t.car} at ${t.x},${t.y} on tick ${i}`);
        assert.ok(speedOf(t) < CARS[t.car].speed * DT * 1.2, `${t.car} at ${speedOf(t) / DT}`);
        assert.ok(g.shells.filter(s => s.owner === t.id).length <= WEAPONS[t.weapon].max);
        assert.ok(g.mines.filter(m => m.owner === t.id).length <= 2);
      }
      if (a.alive && b.alive) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 2 * TANK_R - 1e-5);
      for (const s of [...g.shells, ...g.mines]) {
        assert.ok(s.x > 0 && s.x < W && s.y > 0 && s.y < H && !'#x'.includes(g.grid[s.y | 0][s.x | 0]));
      }
      if (g.phase === 'matchover') g = create(i);
    }
    return snapshot(g);
  };
  pairs.forEach((pair, i) => soak(pair, pairs[(i * 5 + 7) % pairs.length], i + 1));
  assert.ok(CORE_EVENTS.every(type => seen.has(type)), [...seen].join());
  assert.deepEqual(soak(pairs[1], pairs[8], 3), soak(pairs[1], pairs[8], 3));
});
