import test from 'node:test';
import assert from 'node:assert/strict';
import { W, H, DT, TANK_R, WIN_SCORE, createGame, step, snapshot, fits, moveShell } from '../src/sim.js';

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
  assert.deepEqual(Object.keys(s).sort(), ['arenaName', 'events', 'grid', 'mines', 'phase', 'phaseT', 'round', 'scores', 'shells', 'tanks', 'tick', 'winner']);
  assert.deepEqual(Object.keys(s.tanks[0]), ['id', 'kind', 'x', 'y', 'body', 'aim', 'alive']);
  assert.deepEqual(Object.keys(s.shells[0]), ['id', 'x', 'y', 'vx', 'vy', 'owner']);
  assert.deepEqual(Object.keys(s.mines[0]), ['id', 'x', 'y', 'fuse', 'owner']);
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
    assert.equal(seen.size, 8, [...seen].join());
    return snapshot(g);
  };
  assert.deepEqual(soak(7), soak(7));
  soak(8);
});
