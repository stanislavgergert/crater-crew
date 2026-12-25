import test from 'node:test';
import assert from 'node:assert/strict';
import { W, H, DT, POWERS, createGame, fits, snapshot, step, strikePoints } from '../src/sim.js';
import { LEVELS } from '../src/levels.js';
import { HOOD_LEVELS } from '../src/levels-hood.js';
import { americanVoices } from '../src/voice.js';

const level = (...rows) => ({ name: 'T', map: Array.from({ length: H }, (_, y) => (rows[y] ?? '').padEnd(W, '.')) });
const open = level('', '', '1', '', '', '', '', '', '', '', '', '', '2');
const run = (g, seconds, inputs) => {
  const events = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    step(g, inputs);
    events.push(...g.events);
  }
  return events;
};
const play = (map = open, mode = 'moon') => {
  const g = createGame({ levels: [map], seed: 1, mode });
  while (g.phase !== 'play') step(g, []);
  g.dropT = Infinity; // no surprise crates
  return g;
};
const count = (events, type) => events.filter((e) => e.type === type).length;
const use = (x, y, aim = 0) => [{ mx: 0, my: 0, aim, tx: x, ty: y, use: true }];
const give = (g, power) => { g.tanks[0].power = power; };

test('crates drop on free floor, at most two, and one is picked up at a time', () => {
  const g = play();
  g.dropT = 0;
  const events = run(g, 60);
  assert.equal(count(events, 'drop'), 2);
  assert.equal(g.drops.length, 2);
  const [t] = g.tanks;
  for (const d of g.drops) Object.assign(d, { x: t.x, y: t.y });
  const { power } = g.drops[0];
  assert.equal(count(run(g, 0.1), 'pickup'), 1);
  assert.equal(t.power, power);
  assert.equal(g.drops.length, 1);
});

test('crates never land where nobody can drive', () => {
  const g = play(level('....x.', 'xxxxx.', '1', '', '', '2'));
  for (let i = 0; i < 300; i++) {
    g.drops = [];
    g.dropT = 0;
    step(g, []);
    assert.ok(g.drops[0].y > 1 || g.drops[0].x > 5);
  }
});

test('Space calls in a held power-up, otherwise it drops a mine', () => {
  const g = play();
  assert.equal(count(run(g, DT, use(10, 7)), 'mine'), 1);
  give(g, 'artillery');
  const events = run(g, DT, use(10, 7));
  assert.deepEqual([count(events, 'strike'), count(events, 'mine')], [1, 0]);
  assert.equal(g.tanks[0].power, null);
});

test('strike shapes: three in a row, one line across the map, single circles', () => {
  const target = { x: 10, y: 7 };
  const three = strikePoints('airstrike', 0, target);
  assert.deepEqual(three.map((p) => p.y), [7, 7, 7]);
  assert.ok(three[0].x < 10 && three[1].x === 10 && three[2].x > 10);
  const line = strikePoints('gunship', 0, target);
  assert.ok(Math.min(...line.map((p) => p.x)) < 1 && Math.max(...line.map((p) => p.x)) > W - 1);
  assert.ok(line.every((p) => p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H));
  for (const power of ['artillery', 'emp']) assert.deepEqual(strikePoints(power, 1, target), [target]);
  assert.equal(POWERS.emp.radius, POWERS.artillery.radius);
});

test('airstrike, gunship and artillery warn first, then kill, also behind a wall', () => {
  for (const power of ['airstrike', 'gunship', 'artillery']) {
    const g = play(level('', '', '1', '', '', '', '', '', '', '', '', '######', '2#####'));
    const { x, y } = g.tanks[1];
    give(g, power);
    const early = run(g, 0.7, use(x, y));
    assert.equal(count(early, 'boom') + count(early, 'death'), 0, power);
    g.tanks[0].power = null;
    assert.deepEqual(run(g, 2.5).filter((e) => e.type === 'death').map((e) => e.kind), ['p2'], power);
  }
});

test('the caller is not safe from an own strike, and artillery opens crates', () => {
  const g = play(level('', '', '1x', '', '', '', '', '', '', '', '', '', '2'));
  give(g, 'artillery');
  const events = run(g, DT, use(g.tanks[0].x, g.tanks[0].y)).concat(run(g, 1.3));
  assert.equal(count(events, 'break'), 1);
  assert.equal(g.tanks[0].alive, false);
});

test('EMP stops only the opponent, for two seconds, and they can still shoot', () => {
  for (const mode of ['moon', 'hood']) {
    const g = play(open, mode), [me, other] = g.tanks;
    Object.assign(me, { x: 8.5, y: 7.5 });
    Object.assign(other, { x: 9.5, y: 7.5 });
    give(g, 'emp');
    run(g, DT, use(9, 7.5));
    while (!other.stun) step(g, []);
    assert.equal(me.stun, 0);
    assert.ok(other.stun <= 2);
    const { x, y } = other, stuck = { mx: 1, my: 0, aim: 0 };
    assert.equal(count(run(g, 1.9, [{}, { ...stuck, fire: true }]), 'death'), 0);
    assert.deepEqual([other.x, other.y], [x, y]);
    assert.ok(g.shells.length > 0);
    run(g, 0.5, [{}, stuck]);
    assert.ok(other.x > x);
  }
});

test('bad targets are harmless', () => {
  for (const [tx, ty] of [[NaN, 1], [Infinity, -Infinity], ['x', null], [1e9, -1e9], [undefined, undefined]]) {
    const g = play();
    give(g, 'gunship');
    run(g, DT, use(tx, ty));
    assert.ok(g.impacts.length > 0);
    assert.ok(g.impacts.every((i) => i.x >= 0 && i.x <= W && i.y >= 0 && i.y <= H));
  }
});

test('a new round starts without crates, strikes, stun or held power-ups', () => {
  const g = play();
  g.dropT = 0;
  give(g, 'artillery');
  run(g, DT, use(g.tanks[1].x, g.tanks[1].y));
  give(g, 'gunship');
  while (g.round === 0) step(g, []);
  assert.deepEqual([g.drops, g.impacts, g.tanks.map((t) => t.power), g.tanks.map((t) => t.stun)], [[], [], [null, null], [0, 0]]);
});

test('soak with power-ups on every real arena', () => {
  let r = 7;
  const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
  const used = new Set();
  for (const [mode, levels] of [['moon', LEVELS], ['hood', HOOD_LEVELS]]) {
    for (let match = 0; match < 4; match++) {
      const g = createGame({ levels, seed: match, mode });
      const inputs = [{}, {}];
      for (let i = 0; i < 9000; i++) {
        inputs.forEach((_, n) => {
          if (rnd() < 0.04) inputs[n] = { mx: rnd() * 2 - 1, my: rnd() * 2 - 1, aim: rnd() * 6, tx: rnd() * W, ty: rnd() * H };
          inputs[n].use = rnd() < 0.01;
        });
        if (g.phase === 'play' && rnd() < 0.003) g.tanks[0].power = Object.keys(POWERS)[Math.floor(rnd() * 4)];
        step(g, inputs);
        for (const e of g.events) if (e.type === 'strike') used.add(e.power);
        assert.ok(g.drops.length <= 2);
        for (const d of g.drops) assert.equal(g.grid[Math.floor(d.y)][Math.floor(d.x)], '.');
        for (const t of g.tanks) assert.ok(fits(g.grid, t.x, t.y) && t.stun >= 0 && t.stun <= 2);
      }
      assert.ok(JSON.stringify(snapshot(g)).length < 12000);
    }
  }
  assert.equal(used.size, 4);
});

test('voice lines use American voices only, the natural ones first', () => {
  const voice = (name, lang) => ({ name, lang });
  const german = voice('Microsoft Hedda', 'de-DE'), british = voice('Google UK English Male', 'en-GB');
  const zira = voice('Microsoft Zira', 'en-US'), google = voice('Google US English', 'en-US'), guy = voice('Microsoft Guy Online (Natural)', 'en-US');
  assert.deepEqual(americanVoices([german, british]), []);
  assert.deepEqual(americanVoices([german, zira]), [zira]);
  assert.deepEqual(americanVoices([german, zira, british, google]), [google]);
  assert.deepEqual(americanVoices([zira, google, guy]), [guy]);
});
