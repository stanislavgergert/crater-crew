import test from 'node:test';
import assert from 'node:assert/strict';
import { W, H, DT, POWERS, createGame, fits, powersOf, snapshot, step, strikePoints } from '../src/sim.js';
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
  {
    const g = play(), [me, other] = g.tanks;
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
        if (g.phase === 'play' && rnd() < 0.003) g.tanks[0].power = powersOf(mode)[Math.floor(rnd() * 4)];
        step(g, inputs);
        for (const e of g.events) if (e.type === 'strike') used.add(e.power);
        for (const c of g.chasers) assert.equal(g.grid[Math.floor(c.y)][Math.floor(c.x)], '.', 'a chaser in a wall');
        assert.ok(g.drops.length <= 2);
        for (const d of g.drops) assert.equal(g.grid[Math.floor(d.y)][Math.floor(d.x)], '.');
        for (const t of g.tanks) assert.ok(fits(g.grid, t.x, t.y) && t.stun >= 0 && t.stun <= 2);
      }
      assert.ok(JSON.stringify(snapshot(g)).length < 12000);
    }
  }
  assert.equal(used.size, 8);
});

test('each mode drops only its own four power-ups', () => {
  for (const [mode, own] of [['moon', ['airstrike', 'gunship', 'artillery', 'emp']], ['hood', ['biker', 'nitro', 'police', 'helicopter']]]) {
    const g = play(open, mode), seen = new Set();
    for (let i = 0; i < 200; i++) {
      Object.assign(g, { drops: [], dropT: 0 });
      step(g, []);
      seen.add(g.drops[0].power);
    }
    assert.deepEqual([...seen].sort(), own.sort());
  }
});

const block = level('', '', '1', '', '', '......##########', '......##########', '......##########', '', '', '', '', '2'); // buildings in the way
const hoodUse = (power, map = block) => {
  const g = play(map, 'hood');
  give(g, power);
  return { g, events: run(g, DT, use(10, 7)) };
};

test('the biker finds the way, blows up at the opponent and can be shot', () => {
  const { g } = hoodUse('biker');
  assert.deepEqual(run(g, 7).filter((e) => e.type === 'death').map((e) => e.kind), ['p2']);

  const early = hoodUse('biker', level('', '', '1..................2')).g;
  const aim = Math.PI;
  const events = run(early, 1.6, [{}, { aim, fire: true }]);
  assert.equal(count(events, 'boom'), 1);
  assert.ok(early.tanks[1].alive);
});

test('police handcuffs last two seconds: no driving, no shooting, no grenades', () => {
  const { g } = hoodUse('police'), [, other] = g.tanks;
  let ticks = 0;
  while (!other.stun && ticks++ < 480) step(g, []);
  assert.equal(other.stun, 2);
  const { x, y } = other;
  const events = run(g, 1.9, [{}, { mx: 1, my: 0, aim: 0, fire: true, mine: true, use: true }]);
  assert.deepEqual([other.x, other.y, count(events, 'fire'), count(events, 'mine')], [x, y, 0, 0]);
  assert.equal(g.chasers.length, 1);
  assert.ok(count(run(g, 0.3, [{}, { mx: 1, fire: true }]), 'fire') > 0);
  assert.ok(other.x > x && other.alive);
  assert.equal(g.chasers.length, 0);
});

test('two bullets destroy the police car, without hurting anyone', () => {
  const { g } = hoodUse('police', level('', '', '1..................2'));
  const shoot = [{}, { aim: Math.PI, fire: true }];
  while (!g.chasers[0].hits) step(g, shoot);
  run(g, 0.1);
  assert.equal(g.chasers.length, 1);
  const events = run(g, 0.8, shoot);
  assert.deepEqual([g.chasers.length, count(events, 'boom'), count(events, 'cuff'), count(events, 'death')], [0, 1, 0, 0]);
});

test('chasers give up after eight seconds when there is no way through', () => {
  const cut = level('', '', '1', '', '', '######################', '', '', '', '', '', '', '2');
  for (const power of ['biker', 'police']) {
    const { g } = hoodUse(power, cut);
    g.tanks[0].x = 20.5;
    const events = run(g, 8.1);
    assert.deepEqual([g.chasers.length, count(events, 'death'), count(events, 'cuff')], [0, 0, 0], power);
  }
});

test('nitro is faster for three seconds only', () => {
  const g = play(open, 'hood'), [t] = g.tanks, right = [{ mx: 1 }];
  const travel = (s) => { const { x } = t; run(g, s, right); return t.x - x; };
  travel(0.5);
  const normal = travel(0.4);
  Object.assign(t, { x: 1.5, power: 'nitro' });
  run(g, DT, [{ mx: 1, use: true }]);
  travel(0.6);
  assert.ok(travel(0.4) > normal * 1.5);
  t.x = 1.5;
  run(g, 2.5);
  travel(0.5);
  assert.ok(Math.abs(travel(0.4) - normal) < 0.05);
});

test('the helicopter covers its whole circle and nothing beyond', () => {
  const target = { x: 11, y: 7 }, hits = strikePoints('helicopter', 0, target);
  assert.deepEqual(hits.at(-1), target);
  for (let a = 0; a < 6.3; a += 0.1) for (let r = 0; r < 2.3; r += 0.1) {
    const p = { x: 11 + Math.cos(a) * r, y: 7 + Math.sin(a) * r };
    assert.ok(hits.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < POWERS.helicopter.radius + 0.1), `gap at ${r}`);
  }
  assert.ok(hits.every((h) => Math.hypot(h.x - 11, h.y - 7) + POWERS.helicopter.radius <= 2.7 + 1e-9));
  const g = play(open, 'hood');
  give(g, 'helicopter');
  assert.equal(count(run(g, 1.1, use(g.tanks[1].x, g.tanks[1].y)), 'death'), 0);
  g.tanks[0].power = null;
  assert.equal(count(run(g, 3), 'death'), 1);
});

test('voice lines use American voices only: men first, then the natural ones', () => {
  const voice = (name, lang) => ({ name, lang });
  const german = voice('Microsoft Hedda', 'de-DE'), british = voice('Google UK English Male', 'en-GB');
  const zira = voice('Microsoft Zira', 'en-US'), google = voice('Google US English', 'en-US'), guy = voice('Microsoft Guy Online (Natural)', 'en-US');
  assert.deepEqual(americanVoices([german, british]), []);
  assert.deepEqual(americanVoices([german, zira]), [zira]);
  assert.deepEqual(americanVoices([german, zira, british, google]), [google]);
  const david = voice('Microsoft David', 'en-US'), jenny = voice('Microsoft Jenny Online (Natural)', 'en-US');
  assert.deepEqual(americanVoices([zira, google, guy]), [guy]);
  assert.deepEqual(americanVoices([jenny, google, david]), [david]);
  assert.deepEqual(americanVoices([jenny, david, guy]), [guy]);
  const deep = voice('Microsoft Christopher Online (Natural)', 'en-US');
  assert.deepEqual(americanVoices([jenny, guy, deep]), [deep, guy]);
});
