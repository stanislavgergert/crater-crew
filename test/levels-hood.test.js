import test from 'node:test';
import assert from 'node:assert/strict';
import { HOOD_LEVELS } from '../src/levels-hood.js';

const SWAP = { 1: '2', 2: '1' };
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function find(map, c) {
  const y = map.findIndex((row) => row.includes(c));
  return { x: map[y].indexOf(c), y };
}

// True when a size x size tile footprint with its top left corner at x,y touches nothing solid.
function fits(map, x, y, size, solid) {
  for (let j = y; j < y + size; j++) {
    for (let i = x; i < x + size; i++) if (solid.includes(map[j]?.[i] ?? '#')) return false;
  }
  return true;
}

// Every tile a footprint can cover when it starts somewhere on the given spawn.
function covered(map, from, size, solid) {
  const queue = [], seen = new Set(), tiles = new Set();
  const visit = (x, y) => {
    if (seen.has(`${x},${y}`) || !fits(map, x, y, size, solid)) return;
    seen.add(`${x},${y}`);
    queue.push([x, y]);
  };
  for (let y = from.y - size + 1; y <= from.y; y++) {
    for (let x = from.x - size + 1; x <= from.x; x++) visit(x, y);
  }
  for (const [x, y] of queue) {
    for (let j = y; j < y + size; j++) for (let i = x; i < x + size; i++) tiles.add(`${i},${j}`);
    for (const [dx, dy] of STEPS) visit(x + dx, y + dy);
  }
  return tiles;
}

const tilesOf = (map, chars) => map.flatMap((row, y) =>
  [...row].flatMap((c, x) => (chars.includes(c) ? [`${x},${y}`] : [])));

// True when any straight ray from one spawn centre reaches the other car's body.
function clearLine(map, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  return [-0.4, -0.2, 0, 0.2, 0.4].some((off) => {
    const ex = dx - (dy / len) * off, ey = dy + (dx / len) * off;
    for (let t = 0; t <= 1; t += 0.001) {
      if ('#x'.includes(map[Math.floor(a.y + 0.5 + ey * t)][Math.floor(a.x + 0.5 + ex * t)])) return false;
    }
    return true;
  });
}

test('there are 6 street arenas with different names', () => {
  assert.equal(HOOD_LEVELS.length, 6);
  assert.equal(new Set(HOOD_LEVELS.map((l) => l.name)).size, 6);
});

for (const { name, map } of HOOD_LEVELS) {
  test(`street arena ${name}`, () => {
    assert.equal(map.length, 15);
    for (const row of map) assert.match(row, /^[.#xo12]{22}$/);
    assert.equal(tilesOf(map, '1').length, 1);
    assert.equal(tilesOf(map, '2').length, 1);

    const rotated = [...map.join('')].reverse().map((c) => SWAP[c] ?? c).join('');
    assert.equal(rotated, map.join(''), 'not symmetric');

    const one = find(map, '1'), two = find(map, '2');
    assert.ok(Math.hypot(one.x - two.x, one.y - two.y) >= 10, 'spawns are too close');
    assert.ok(!clearLine(map, one, two), 'clear line between the spawns');
    for (const s of [one, two]) {
      const open = STEPS.filter(([dx, dy]) => fits(map, s.x + dx, s.y + dy, 1, '#xo'));
      assert.ok(open.length >= 2, 'spawn is boxed in');
    }

    assert.ok(covered(map, one, 1, '#xo').has(`${two.x},${two.y}`), 'players cannot reach each other');
    const noCrates = covered(map, one, 1, '#o');
    assert.deepEqual(tilesOf(map, '.x12').filter((t) => !noCrates.has(t)), [], 'unreachable floor');

    // Covers the drive from spawn to spawn too, since both spawns are floor.
    const streets = covered(map, one, 2, '#xo');
    assert.deepEqual(tilesOf(map, '.12').filter((t) => !streets.has(t)), [], 'street narrower than 2 tiles');

    for (let y = 0; y < 14; y++) {
      for (let x = 0; x < 21; x++) {
        if (!fits(map, x, y, 2, '#xo')) continue;
        const exits = STEPS.filter(([dx, dy]) => fits(map, x + dx, y + dy, 2, '#xo'));
        assert.ok(exits.length >= 2, `dead end at ${x},${y}`);
      }
    }
  });
}
