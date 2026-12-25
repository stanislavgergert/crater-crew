import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanCode, parseInput, parsePick, parseSnapshot } from '../src/net.js';
import { LEVELS } from '../src/levels.js';
import { DEFAULT_PICK } from '../src/loadout.js';
import { createGame, snapshot } from '../src/sim.js';

const JUNK = [undefined, null, 0, 'x', true, [], {}, [[]], { length: 2 }];

const moon = () => ({
  mode: 'moon', tick: 4, phase: 'play', phaseT: 0.1, round: 0, arenaName: 'Test', winner: null, scores: [0, 0],
  grid: Array(15).fill('.'.repeat(22)),
  tanks: ['p1', 'p2'].map((kind, i) => ({ id: i, kind, x: 1, y: 1, body: 0, aim: 0, alive: true, car: null, weapon: null })),
  shells: [{ id: 3, x: 1, y: 1, vx: 1, vy: 0, owner: 0 }],
  mines: [{ id: 4, x: 1, y: 1, vx: 0, vy: 0, fuse: 2, owner: 0 }],
  events: [{ type: 'fire', x: 1, y: 1, weapon: null }, { type: 'phase', x: 0, y: 0, phase: 'play' }],
});
const hood = () => {
  const snap = moon();
  snap.mode = 'hood';
  for (const tank of snap.tanks) Object.assign(tank, { car: 'blitz', weapon: 'smg' });
  snap.events[0].weapon = 'smg';
  return snap;
};

test('cleanCode keeps only capital letters and digits', () => {
  assert.equal(cleanCode(' ab-c 2x\n3 '), 'ABC2X3');
  assert.equal(cleanCode('<b>'), 'B');
});

test('parseInput clamps the stick and drops extra fields', () => {
  const input = { mx: 9, my: -9, aim: 1, fire: true, mine: false };
  assert.deepEqual(parseInput({ ...input, extra: 1 }), { ...input, mx: 1, my: -1 });
});

test('parseInput rejects hostile values', () => {
  const good = { mx: 0, my: 0, aim: 0, fire: false, mine: false };
  for (const bad of JUNK) assert.equal(parseInput(bad), null);
  for (const change of [{ mx: '1' }, { my: null }, { aim: NaN }, { aim: Infinity }, { fire: 1 }, { mine: 'true' }]) {
    assert.equal(parseInput({ ...good, ...change }), null);
  }
});

test('parsePick keeps known names and replaces unknown ones', () => {
  assert.deepEqual(parsePick({ pick: { car: 'brawler', weapon: 'rifle', speed: 99 } }), { car: 'brawler', weapon: 'rifle' });
  assert.deepEqual(parsePick({ pick: { car: '__proto__', weapon: 'constructor' } }), DEFAULT_PICK);
});

test('parsePick rejects what is not a pick', () => {
  for (const bad of JUNK) {
    assert.equal(parsePick(bad), null);
    assert.equal(parsePick({ pick: bad }), null);
  }
  assert.equal(parsePick({ pick: { car: ['blitz'], weapon: 'smg' } }), null);
});

test('parseSnapshot accepts both modes', () => {
  for (const snap of [moon(), hood()]) assert.equal(parseSnapshot(snap), snap);
});

test('parseSnapshot accepts what the simulation really sends', () => {
  for (const mode of ['moon', 'hood']) {
    const game = createGame({ levels: LEVELS, seed: 1, mode, picks: [DEFAULT_PICK, DEFAULT_PICK] });
    assert.ok(parseSnapshot(JSON.parse(JSON.stringify(snapshot(game)))), mode);
  }
});

test('parseSnapshot rejects hostile values', () => {
  for (const bad of JUNK) assert.equal(parseSnapshot(bad), null);
  const breakages = {
    mode: (s) => { s.mode = 'space'; },
    'no mode, as in version 2': (s) => { delete s.mode; },
    tick: (s) => { s.tick = '4'; },
    phase: (s) => { s.phase = 'constructor'; },
    winner: (s) => { s.winner = 2; },
    scores: (s) => { s.scores = [0]; },
    'grid height': (s) => { s.grid.pop(); },
    'grid letters': (s) => { s.grid[3] = '?'.repeat(22); },
    'third tank': (s) => { s.tanks.push(s.tanks[0]); },
    'tank position': (s) => { s.tanks[0].x = null; },
    'unknown car': (s) => { s.tanks[1].car = 'toString'; },
    'car as a list': (s) => { s.tanks[1].car = ['blitz']; },
    'unknown weapon': (s) => { s.tanks[1].weapon = 'laser'; },
    'shell speed': (s) => { s.shells[0].vx = 'fast'; },
    'grenade speed': (s) => { delete s.mines[0].vx; },
    'too many shells': (s) => { s.shells = Array(501).fill(s.shells[0]); },
    'event weapon': (s) => { s.events[0].weapon = '__proto__'; },
    'event type': (s) => { s.events[0].type = 7; },
  };
  for (const [name, damage] of Object.entries(breakages)) {
    const snap = hood();
    damage(snap);
    assert.equal(parseSnapshot(snap), null, name);
  }
  const mixed = moon();
  mixed.tanks[0].car = 'blitz';
  assert.equal(parseSnapshot(mixed), null, 'a car on the moon');
});
